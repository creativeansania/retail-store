import { NextResponse } from 'next/server';
import { authenticateRequest, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { generateDocNumber, round3 } from '@/lib/fabricMath';
import { computeWeightedAverageCost, getActiveVariantStockQty } from '@/lib/avgCost';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const pageSize = Math.min(200, Math.max(1, Number(searchParams.get('page_size') || 20)));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data, count, error } = await supabaseServer
    .from('stock_transfers')
    .select(
      '*, from_outlet:outlets!stock_transfers_from_outlet_id_fkey(id,code,name), to_outlet:outlets!stock_transfers_to_outlet_id_fkey(id,code,name), lines:stock_transfer_lines(*)',
      { count: 'exact' }
    )
    .or(`from_outlet_id.eq.${outletId},to_outlet_id.eq.${outletId}`)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const total = count ?? (data || []).length;
  return NextResponse.json({
    transfers: data || [],
    page,
    page_size: pageSize,
    total,
    total_pages: Math.max(1, Math.ceil(total / pageSize))
  });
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
            // Compute weighted average HPP at destination BEFORE moving roll into destination active stock
            const prevDestQty = await getActiveVariantStockQty(tr.to_outlet_id, line.variant_id, {
              trackingType: 'roll',
              baseUom: roll.uom
            });
            const { data: dstPrice } = await supabaseServer
              .from('outlet_variant_prices')
              .select('*')
              .eq('outlet_id', tr.to_outlet_id)
              .eq('variant_id', line.variant_id)
              .maybeSingle();
            const { data: srcPrice } = await supabaseServer
              .from('outlet_variant_prices')
              .select('*')
              .eq('outlet_id', tr.from_outlet_id)
              .eq('variant_id', line.variant_id)
              .maybeSingle();
            const incomingUnitCost = Number(line.cost_per_unit || srcPrice?.avg_cost || roll.cost_per_unit || 0);
            const nextAvg = computeWeightedAverageCost(
              prevDestQty,
              Number(dstPrice?.avg_cost || 0),
              Number(roll.remaining_qty || 0),
              incomingUnitCost
            );

            const nextStatus = Number(roll.remaining_qty) >= Number(roll.initial_qty) ? 'sealed' : 'opened';
            await supabaseServer
              .from('fabric_rolls')
              .update({
                outlet_id: tr.to_outlet_id,
                status: nextStatus,
                updated_at: new Date().toISOString()
              })
              .eq('id', roll.id);

            // Preserve destination outlet's custom selling prices if already set; update avg_cost via weighted average
            if (!dstPrice) {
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
                avg_cost: nextAvg
              });
            } else {
              await supabaseServer
                .from('outlet_variant_prices')
                .update({ avg_cost: nextAvg, updated_at: new Date().toISOString() })
                .eq('id', dstPrice.id);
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

    if (b.action === 'cancel') {
      const { data: tr } = await supabaseServer
        .from('stock_transfers')
        .select('*, lines:stock_transfer_lines(*)')
        .eq('id', Number(b.transfer_id))
        .single();
      if (!tr) return NextResponse.json({ error: 'Dokumen transfer tidak ditemukan.' }, { status: 404 });
      if (tr.from_outlet_id !== outletId && auth.user.role !== 'super_admin') {
        return NextResponse.json({ error: 'Hanya toko pengirim atau Super Admin yang dapat membatalkan transfer.' }, { status: 403 });
      }
      if (tr.status !== 'in_transit') {
        return NextResponse.json({ error: 'Hanya transfer berstatus in_transit yang dapat dibatalkan.' }, { status: 400 });
      }

      const rollIds = (tr.lines || []).map((l) => l.roll_id).filter(Boolean);
      const { data: inTransitRolls } = rollIds.length
        ? await supabaseServer.from('fabric_rolls').select('*').in('id', rollIds)
        : { data: [] };

      const movPayloads = [];
      for (const roll of inTransitRolls || []) {
        const restoredStatus = Number(roll.remaining_qty) >= Number(roll.initial_qty)
          ? 'sealed'
          : Number(roll.remaining_qty) <= 3
          ? 'remnant'
          : 'opened';
        await supabaseServer
          .from('fabric_rolls')
          .update({ outlet_id: tr.from_outlet_id, status: restoredStatus, updated_at: new Date().toISOString() })
          .eq('id', roll.id);

        movPayloads.push({
          outlet_id: tr.from_outlet_id,
          variant_id: roll.variant_id,
          roll_id: roll.id,
          roll_code: roll.roll_code,
          movement_type: 'transfer_in',
          qty_change: round3(roll.remaining_qty),
          qty_after: round3(roll.remaining_qty),
          uom: roll.uom,
          reference: tr.transfer_number,
          notes: 'Batal Transfer — Roll kembali ke toko asal',
          created_by_name: auth.user.name
        });
      }

      if (movPayloads.length > 0) {
        await supabaseServer.from('stock_movements').insert(movPayloads);
      }

      await supabaseServer
        .from('stock_transfers')
        .update({ status: 'cancelled' })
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

    const varIds = [...new Set(rolls.map((r) => r.variant_id))];
    const { data: srcPrices } = await supabaseServer
      .from('outlet_variant_prices')
      .select('variant_id, avg_cost')
      .eq('outlet_id', outletId)
      .in('variant_id', varIds);
    const srcAvgMap = new Map((srcPrices || []).map((p) => [p.variant_id, Number(p.avg_cost || 0)]));

    // Batch insert transfer lines, update roll statuses, and log stock movements (3 queries total!)
    const transferLinePayloads = rolls.map((r) => ({
      transfer_id: created.id,
      variant_id: r.variant_id,
      variant_name: r.variant?.full_name || r.roll_code,
      roll_id: r.id,
      roll_code: r.roll_code,
      qty: r.remaining_qty,
      uom: r.uom,
      cost_per_unit: srcAvgMap.get(r.variant_id) || Number(r.cost_per_unit || 0)
    }));

    const movementPayloads = rolls.map((r) => ({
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
    }));

    await Promise.all([
      supabaseServer.from('stock_transfer_lines').insert(transferLinePayloads),
      supabaseServer
        .from('fabric_rolls')
        .update({ status: 'in_transit', updated_at: new Date().toISOString() })
        .in('id', rolls.map((r) => r.id)),
      supabaseServer.from('stock_movements').insert(movementPayloads)
    ]);

    return NextResponse.json({ success: true, transfer: created });
  } catch (err) {
    console.error('[Transfers POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
