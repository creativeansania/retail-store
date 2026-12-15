import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { generateDocNumber, round2, round3 } from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const status = searchParams.get('status') || 'active';
  const search = String(searchParams.get('search') || '').trim();
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const pageSize = Math.min(500, Math.max(1, Number(searchParams.get('page_size') || 25)));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const showCost = canViewCost(auth.user);

  let query = supabaseServer
    .from('fabric_rolls')
    .select(
      '*, variant:fabric_variants(id, sku, color_name, full_name, base_uom, article:fabric_articles(id, name, category))',
      { count: 'exact' }
    )
    .eq('outlet_id', outletId)
    .order('created_at', { ascending: false });

  if (status === 'active') {
    query = query.in('status', ['sealed', 'opened', 'remnant']);
  } else if (status !== 'all') {
    query = query.eq('status', status);
  }

  if (search) {
    // Filter matching roll_code, dye_lot, or variant name
    const { data: matchedVars } = await supabaseServer
      .from('fabric_variants')
      .select('id')
      .ilike('full_name', `%${search}%`);
    const vIds = (matchedVars || []).map((v) => v.id);
    if (vIds.length > 0) {
      query = query.or(`roll_code.ilike.%${search}%,dye_lot.ilike.%${search}%,variant_id.in.(${vIds.join(',')})`);
    } else {
      query = query.or(`roll_code.ilike.%${search}%,dye_lot.ilike.%${search}%`);
    }
  }

  const { data, count, error } = await query.range(from, to);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const total = count ?? (data || []).length;
  const rolls = (data || []).map((r) => (showCost ? r : { ...r, cost_per_unit: undefined }));
  return NextResponse.json({
    rolls,
    can_view_cost: showCost,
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
    if (!outletId) return NextResponse.json({ error: 'Outlet belum dipilih.' }, { status: 400 });

    const { data: outlet } = await supabaseServer.from('outlets').select('code').eq('id', outletId).single();
    const outletCode = outlet?.code || 'RSBT';

    // 1. WRITE-OFF / TUTUP ROLL (Susut Potong)
    if (b.action === 'writeoff') {
      const { data: roll } = await supabaseServer
        .from('fabric_rolls')
        .select('*')
        .eq('id', Number(b.roll_id))
        .eq('outlet_id', outletId)
        .single();
      if (!roll) return NextResponse.json({ error: 'Roll tidak ditemukan.' }, { status: 404 });

      const { data: pr } = await supabaseServer
        .from('outlet_variant_prices')
        .select('avg_cost')
        .eq('outlet_id', outletId)
        .eq('variant_id', roll.variant_id)
        .maybeSingle();
      const unitAvg = Number(pr?.avg_cost || roll.cost_per_unit || 0);
      const lostQty = Number(roll.remaining_qty || 0);
      const costImpact = round2(lostQty * unitAvg);

      await supabaseServer
        .from('fabric_rolls')
        .update({
          remaining_qty: 0,
          status: 'empty',
          notes: `${roll.notes ? roll.notes + ' | ' : ''}Tutup Roll / Susut Potong (${lostQty} ${roll.uom}): ${b.notes || ''}`,
          updated_at: new Date().toISOString()
        })
        .eq('id', roll.id);

      await supabaseServer.from('stock_movements').insert({
        outlet_id: outletId,
        variant_id: roll.variant_id,
        roll_id: roll.id,
        roll_code: roll.roll_code,
        movement_type: 'roll_writeoff',
        qty_change: -lostQty,
        qty_after: 0,
        uom: roll.uom,
        cost_impact: -costImpact,
        reference: roll.roll_code,
        notes: b.notes || 'Tutup Roll — Susut Potong',
        created_by_name: auth.user.name
      });

      return NextResponse.json({ success: true, lost_qty: lostQty });
    }

    // 2. DOWNGRADE ROLL -> BS KILOAN (Kg)
    if (b.action === 'downgrade_bs') {
      const bsKg = Number(b.bs_kg || 0);
      if (bsKg <= 0) return NextResponse.json({ error: 'Berat BS (Kg) harus lebih dari 0.' }, { status: 400 });

      const { data: roll } = await supabaseServer
        .from('fabric_rolls')
        .select('*')
        .eq('id', Number(b.roll_id))
        .eq('outlet_id', outletId)
        .single();
      if (!roll) return NextResponse.json({ error: 'Roll tidak ditemukan.' }, { status: 404 });

      // Find target BS variant (passed or default BS-CAMPUR-KG)
      let bsVariantId = b.bs_variant_id ? Number(b.bs_variant_id) : null;
      if (!bsVariantId) {
        const { data: defBs } = await supabaseServer
          .from('fabric_variants')
          .select('id')
          .eq('tracking_type', 'bulk')
          .limit(1)
          .maybeSingle();
        bsVariantId = defBs?.id;
      }
      if (!bsVariantId) return NextResponse.json({ error: 'Produk Kain BS (Kg) belum tersedia.' }, { status: 400 });

      const { data: srcPr } = await supabaseServer
        .from('outlet_variant_prices')
        .select('avg_cost')
        .eq('outlet_id', outletId)
        .eq('variant_id', roll.variant_id)
        .maybeSingle();
      const oldQty = Number(roll.remaining_qty || 0);
      const unitAvg = Number(srcPr?.avg_cost || roll.cost_per_unit || 0);
      const rollCostTotal = round2(oldQty * unitAvg);

      await supabaseServer
        .from('fabric_rolls')
        .update({
          remaining_qty: 0,
          status: 'downgraded_bs',
          notes: `${roll.notes ? roll.notes + ' | ' : ''}Downgrade ke BS (${bsKg} kg)`,
          updated_at: new Date().toISOString()
        })
        .eq('id', roll.id);

      const { data: bsPrice } = await supabaseServer
        .from('outlet_variant_prices')
        .select('*')
        .eq('outlet_id', outletId)
        .eq('variant_id', bsVariantId)
        .maybeSingle();

      const prevKg = Number(bsPrice?.qty_bulk || 0);
      const prevAvg = Number(bsPrice?.avg_cost || 0);
      const nextKg = round3(prevKg + bsKg);
      const nextAvg = nextKg > 0 ? round2((prevKg * prevAvg + rollCostTotal) / nextKg) : prevAvg;

      await supabaseServer.from('outlet_variant_prices').upsert(
        {
          outlet_id: outletId,
          variant_id: bsVariantId,
          bulk_price_kg: Number(bsPrice?.bulk_price_kg || 45000),
          qty_bulk: nextKg,
          avg_cost: nextAvg,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'outlet_id,variant_id' }
      );

      await supabaseServer.from('stock_movements').insert([
        {
          outlet_id: outletId,
          variant_id: roll.variant_id,
          roll_id: roll.id,
          roll_code: roll.roll_code,
          movement_type: 'downgrade_bs',
          qty_change: -oldQty,
          qty_after: 0,
          uom: roll.uom,
          cost_impact: 0,
          reference: roll.roll_code,
          notes: `Downgrade ke BS (${bsKg} kg): ${b.notes || ''}`,
          created_by_name: auth.user.name
        },
        {
          outlet_id: outletId,
          variant_id: bsVariantId,
          movement_type: 'downgrade_bs',
          qty_change: bsKg,
          qty_after: nextKg,
          uom: 'kg',
          cost_impact: 0,
          reference: roll.roll_code,
          notes: `Dari Roll ${roll.roll_code} (${oldQty} ${roll.uom})`,
          created_by_name: auth.user.name
        }
      ]);

      return NextResponse.json({ success: true, bs_kg: bsKg, next_kg: nextKg });
    }

    // 3. STOCK OPNAME (Roll or BS Bulk)
    if (b.action === 'opname') {
      const countedQty = Math.max(0, round3(Number(b.counted_qty ?? 0)));

      if (b.roll_id) {
        const { data: roll } = await supabaseServer
          .from('fabric_rolls')
          .select('*')
          .eq('id', Number(b.roll_id))
          .eq('outlet_id', outletId)
          .single();
        if (!roll) return NextResponse.json({ error: 'Roll tidak ditemukan.' }, { status: 404 });

        const diff = round3(countedQty - Number(roll.remaining_qty || 0));
        const nextStatus =
          countedQty <= 0
            ? 'empty'
            : countedQty < Number(roll.initial_qty || 0)
            ? countedQty <= 3
              ? 'remnant'
              : 'opened'
            : 'sealed';

        await supabaseServer
          .from('fabric_rolls')
          .update({ remaining_qty: countedQty, status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', roll.id);

        const { data: rollPr } = await supabaseServer
          .from('outlet_variant_prices')
          .select('avg_cost')
          .eq('outlet_id', outletId)
          .eq('variant_id', roll.variant_id)
          .maybeSingle();
        const unitAvg = Number(rollPr?.avg_cost || roll.cost_per_unit || 0);

        await supabaseServer.from('stock_movements').insert({
          outlet_id: outletId,
          variant_id: roll.variant_id,
          roll_id: roll.id,
          roll_code: roll.roll_code,
          movement_type: 'opname',
          qty_change: diff,
          qty_after: countedQty,
          uom: roll.uom,
          cost_impact: round2(diff * unitAvg),
          reference: `OPNAME-${roll.roll_code}`,
          notes: b.notes || 'Stock Opname Fisik',
          created_by_name: auth.user.name
        });

        return NextResponse.json({ success: true, diff, counted_qty: countedQty });
      }

      if (b.variant_id) {
        const { data: pr } = await supabaseServer
          .from('outlet_variant_prices')
          .select('*')
          .eq('outlet_id', outletId)
          .eq('variant_id', Number(b.variant_id))
          .single();
        if (!pr) return NextResponse.json({ error: 'Data stok produk tidak ditemukan.' }, { status: 404 });

        const diff = round3(countedQty - Number(pr.qty_bulk || 0));
        await supabaseServer
          .from('outlet_variant_prices')
          .update({ qty_bulk: countedQty, updated_at: new Date().toISOString() })
          .eq('id', pr.id);

        await supabaseServer.from('stock_movements').insert({
          outlet_id: outletId,
          variant_id: Number(b.variant_id),
          movement_type: 'opname',
          qty_change: diff,
          qty_after: countedQty,
          uom: 'kg',
          cost_impact: round2(diff * Number(pr.avg_cost || 0)),
          reference: 'OPNAME-BS',
          notes: b.notes || 'Stock Opname Kain BS',
          created_by_name: auth.user.name
        });

        return NextResponse.json({ success: true, diff, counted_qty: countedQty });
      }
    }

    // 4. RETUR ROLL KE SUPPLIER (otomatis potong hutang AP jika PO masih tempo)
    if (b.action === 'return_supplier') {
      const { data: roll } = await supabaseServer
        .from('fabric_rolls')
        .select('*')
        .eq('id', Number(b.roll_id))
        .eq('outlet_id', outletId)
        .single();
      if (!roll) return NextResponse.json({ error: 'Roll tidak ditemukan.' }, { status: 404 });

      const retQty = Number(roll.remaining_qty || 0);
      const creditAmount = round2(b.credit_amount !== undefined ? Number(b.credit_amount) : retQty * Number(roll.cost_per_unit || 0));
      const retNumber = generateDocNumber('RET-PO', outletCode);

      let supplierId = null;
      let supplierName = 'Supplier';

      if (roll.purchase_id) {
        const { data: po } = await supabaseServer.from('purchases').select('*').eq('id', roll.purchase_id).single();
        if (po) {
          supplierId = po.supplier_id;
          supplierName = po.supplier_name;
          const nextTotal = Math.max(0, round2(Number(po.total_amount || 0) - creditAmount));
          const nextDue = Math.max(0, round2(nextTotal - Number(po.paid_amount || 0)));
          const nextStatus = nextDue <= 0 ? 'paid' : Number(po.paid_amount || 0) > 0 ? 'partial' : 'unpaid';
          await supabaseServer
            .from('purchases')
            .update({
              total_amount: nextTotal,
              due_amount: nextDue,
              payment_status: nextStatus,
              updated_at: new Date().toISOString()
            })
            .eq('id', po.id);
        }
      }

      await supabaseServer
        .from('fabric_rolls')
        .update({
          remaining_qty: 0,
          status: 'returned_supplier',
          notes: `${roll.notes ? roll.notes + ' | ' : ''}Retur Supplier ${retNumber}: ${b.reason || ''}`,
          updated_at: new Date().toISOString()
        })
        .eq('id', roll.id);

      await supabaseServer.from('purchase_returns').insert({
        return_number: retNumber,
        purchase_id: roll.purchase_id || null,
        outlet_id: outletId,
        supplier_id: supplierId,
        supplier_name: supplierName,
        roll_id: roll.id,
        roll_code: roll.roll_code,
        returned_qty: retQty,
        uom: roll.uom,
        credit_amount: creditAmount,
        reason: String(b.reason || '').trim(),
        created_by: auth.user.id,
        created_by_name: auth.user.name
      });

      await supabaseServer.from('stock_movements').insert({
        outlet_id: outletId,
        variant_id: roll.variant_id,
        roll_id: roll.id,
        roll_code: roll.roll_code,
        movement_type: 'purchase_return',
        qty_change: -retQty,
        qty_after: 0,
        uom: roll.uom,
        cost_impact: 0,
        reference: retNumber,
        notes: b.reason || 'Retur ke Supplier',
        created_by_name: auth.user.name
      });

      return NextResponse.json({ success: true, return_number: retNumber, credit_amount: creditAmount });
    }

    return NextResponse.json({ error: 'Action tidak valid.' }, { status: 400 });
  } catch (err) {
    console.error('[Rolls POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
