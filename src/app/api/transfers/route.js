import { NextResponse } from 'next/server';
import { authenticateRequest, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { generateDocNumber, round3 } from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));

  const { data, error } = await supabaseServer
    .from('stock_transfers')
    .select(
      '*, from_outlet:outlets!stock_transfers_from_outlet_id_fkey(id,code,name), to_outlet:outlets!stock_transfers_to_outlet_id_fkey(id,code,name), lines:stock_transfer_lines(*)'
    )
    .or(`from_outlet_id.eq.${outletId},to_outlet_id.eq.${outletId}`)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ transfers: data || [] });
}

export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);

    if (b.action === 'receive') {
      const { data: tr } = await supabaseServer
        .from('stock_transfers')
        .select('*, lines:stock_transfer_lines(*)')
        .eq('id', Number(b.transfer_id))
        .single();
      if (!tr) return NextResponse.json({ error: 'Dokumen transfer tidak ditemukan.' }, { status: 404 });
      if (tr.to_outlet_id !== outletId && auth.user.role !== 'super_admin') {
        return NextResponse.json({ error: 'Transfer ini bukan untuk toko Anda.' }, { status: 403 });
      }
      if (tr.status !== 'in_transit') {
        return NextResponse.json({ error: 'Transfer sudah diproses sebelumnya.' }, { status: 400 });
      }

      for (const line of tr.lines || []) {
        if (line.roll_id) {
          const { data: roll } = await supabaseServer.from('fabric_rolls').select('*').eq('id', line.roll_id).single();
          if (roll) {
            const nextStatus = Number(roll.remaining_qty) >= Number(roll.initial_qty) ? 'sealed' : 'opened';
            await supabaseServer
              .from('fabric_rolls')
              .update({
                outlet_id: tr.to_outlet_id,
                status: nextStatus,
                updated_at: new Date().toISOString()
              })
              .eq('id', roll.id);

            // Ensure outlet_variant_prices exists at destination
            const { data: dstPrice } = await supabaseServer
              .from('outlet_variant_prices')
              .select('id')
              .eq('outlet_id', tr.to_outlet_id)
              .eq('variant_id', line.variant_id)
              .maybeSingle();
            if (!dstPrice) {
              const { data: srcPrice } = await supabaseServer
                .from('outlet_variant_prices')
                .select('*')
                .eq('outlet_id', tr.from_outlet_id)
                .eq('variant_id', line.variant_id)
                .maybeSingle();
              await supabaseServer.from('outlet_variant_prices').insert({
                outlet_id: tr.to_outlet_id,
                variant_id: line.variant_id,
                retail_price_yard: srcPrice?.retail_price_yard || 0,
                retail_price_meter: srcPrice?.retail_price_meter || 0,
                wholesale_min_qty: srcPrice?.wholesale_min_qty || 10,
                wholesale_price_yard: srcPrice?.wholesale_price_yard || 0,
                wholesale_price_meter: srcPrice?.wholesale_price_meter || 0,
                roll_price_yard: srcPrice?.roll_price_yard || 0,
                roll_price_meter: srcPrice?.roll_price_meter || 0,
                avg_cost: line.cost_per_unit || srcPrice?.avg_cost || 0
              });
            }

            await supabaseServer.from('stock_movements').insert({
              outlet_id: tr.to_outlet_id,
              variant_id: line.variant_id,
              roll_id: roll.id,
              roll_code: roll.roll_code,
              movement_type: 'transfer_in',
              qty_change: line.qty,
              qty_after: roll.remaining_qty,
              uom: line.uom,
              reference: tr.transfer_number,
              created_by_name: auth.user.name
            });
          }
        }
      }

      await supabaseServer
        .from('stock_transfers')
        .update({
          status: 'received',
          received_by: auth.user.id,
          received_by_name: auth.user.name,
          received_at: new Date().toISOString()
        })
        .eq('id', tr.id);

      return NextResponse.json({ success: true });
    }

    // Default: SEND transfer to another outlet
    const toOutletId = Number(b.to_outlet_id);
    const rollIds = Array.isArray(b.roll_ids) ? b.roll_ids.map(Number).filter(Boolean) : [];
    if (!toOutletId || toOutletId === outletId || rollIds.length === 0) {
      return NextResponse.json({ error: 'Pilih toko tujuan berbeda dan minimal 1 roll untuk dikirim.' }, { status: 400 });
    }

    const { data: srcOutlet } = await supabaseServer.from('outlets').select('code').eq('id', outletId).single();
    const trNumber = generateDocNumber('TRF', srcOutlet?.code || 'RSBT');

    const { data: rolls } = await supabaseServer
      .from('fabric_rolls')
      .select('*, variant:fabric_variants(full_name)')
      .eq('outlet_id', outletId)
      .in('id', rollIds)
      .in('status', ['sealed', 'opened', 'remnant']);

    if (!rolls || rolls.length === 0) {
      return NextResponse.json({ error: 'Roll aktif tidak ditemukan di toko asal.' }, { status: 400 });
    }

    const { data: created, error: trErr } = await supabaseServer
      .from('stock_transfers')
      .insert({
        transfer_number: trNumber,
        from_outlet_id: outletId,
        to_outlet_id: toOutletId,
        status: 'in_transit',
        notes: String(b.notes || '').trim(),
        created_by: auth.user.id,
        created_by_name: auth.user.name
      })
      .select()
      .single();
    if (trErr) throw new Error(trErr.message);

    for (const r of rolls) {
      await supabaseServer.from('stock_transfer_lines').insert({
        transfer_id: created.id,
        variant_id: r.variant_id,
        variant_name: r.variant?.full_name || r.roll_code,
        roll_id: r.id,
        roll_code: r.roll_code,
        qty: r.remaining_qty,
        uom: r.uom,
        cost_per_unit: r.cost_per_unit
      });

      await supabaseServer
        .from('fabric_rolls')
        .update({ status: 'in_transit', updated_at: new Date().toISOString() })
        .eq('id', r.id);

      await supabaseServer.from('stock_movements').insert({
        outlet_id: outletId,
        variant_id: r.variant_id,
        roll_id: r.id,
        roll_code: r.roll_code,
        movement_type: 'transfer_out',
        qty_change: -round3(r.remaining_qty),
        qty_after: 0,
        uom: r.uom,
        reference: trNumber,
        created_by_name: auth.user.name
      });
    }

    return NextResponse.json({ success: true, transfer: created });
  } catch (err) {
    console.error('[Transfers POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
