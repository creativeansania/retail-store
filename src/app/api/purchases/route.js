import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { generateDocNumber, round2, round3 } from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const receiveStatus = searchParams.get('receive_status'); // 'pending' | 'partial' | 'received' | 'all'
  const search = String(searchParams.get('search') || '').trim();
  const fromDate = String(searchParams.get('from') || '').trim();
  const toDate = String(searchParams.get('to') || '').trim();
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const pageSize = Math.min(200, Math.max(1, Number(searchParams.get('page_size') || 20)));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const showCost = canViewCost(auth.user);

  let query = supabaseServer
    .from('purchases')
    .select('*, lines:purchase_lines(*), payments:purchase_payments(*)', { count: 'exact' })
    .eq('outlet_id', outletId)
    .order('created_at', { ascending: false });

  if (receiveStatus && receiveStatus !== 'all') {
    if (receiveStatus === 'pending') {
      // Pending receipt tab shows both fully pending AND partially received POs
      query = query.in('receive_status', ['pending', 'partial']);
    } else {
      query = query.eq('receive_status', receiveStatus);
    }
  }
  if (search) {
    query = query.or(`purchase_number.ilike.%${search}%,supplier_name.ilike.%${search}%,invoice_ref.ilike.%${search}%`);
  }
  if (fromDate) {
    query = query.gte('created_at', `${fromDate}T00:00:00+07:00`);
  }
  if (toDate) {
    query = query.lte('created_at', `${toDate}T23:59:59+07:00`);
  }

  const [listRes, pendingRes] = await Promise.all([
    query.range(from, to),
    supabaseServer
      .from('purchases')
      .select('id', { count: 'exact', head: true })
      .eq('outlet_id', outletId)
      .in('receive_status', ['pending', 'partial'])
  ]);

  if (listRes.error) return NextResponse.json({ error: listRes.error.message }, { status: 500 });

  const total = listRes.count ?? (listRes.data || []).length;
  // Hide HPP & purchase rupiah values from store_manager (super_admin only)
  const purchases = (listRes.data || []).map((p) => {
    if (showCost) return p;
    return {
      ...p,
      total_amount: undefined,
      paid_amount: undefined,
      due_amount: undefined,
      lines: (p.lines || []).map((l) => ({ ...l, cost_per_unit: undefined, subtotal: undefined })),
      payments: []
    };
  });

  return NextResponse.json({
    purchases,
    can_view_cost: showCost,
    pending_count: pendingRes.count || 0,
    page,
    page_size: pageSize,
    total,
    total_pages: Math.max(1, Math.ceil(total / pageSize))
  });
}

/**
 * POST /api/purchases
 * Stage 1: Creates Purchase Order (PO) with receive_status = 'pending'.
 * Stock (fabric_rolls / qty_bulk), stock_movements, and Weighted Average HPP
 * are ONLY updated in Stage 2 via POST /api/purchases/[id]/receive (Penerimaan Barang).
 */
export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    const items = Array.isArray(b.items) ? b.items : [];
    if (!outletId || items.length === 0) {
      return NextResponse.json({ error: 'Outlet dan minimal 1 item pembelian wajib diisi.' }, { status: 400 });
    }

    const { data: outlet } = await supabaseServer.from('outlets').select('code').eq('id', outletId).single();
    const outletCode = outlet?.code || 'RSBT';
    const poNumber = generateDocNumber('PO', outletCode);
    const allowCost = canViewCost(auth.user);

    const varIds = [...new Set(items.map((i) => Number(i.variant_id)))];
    const { data: variants } = await supabaseServer
      .from('fabric_variants')
      .select('*, article:fabric_articles(name, category)')
      .in('id', varIds);
    const varMap = new Map((variants || []).map((v) => [v.id, v]));

    let totalAmount = 0;
    const preparedLines = [];

    for (const item of items) {
      const v = varMap.get(Number(item.variant_id));
      if (!v) continue;

      const costPerUnit = allowCost ? Number(item.cost_per_unit || 0) : 0;
      const dyeLot = String(item.dye_lot || '').trim();

      if (v.tracking_type === 'bulk') {
        const qty = round3(Number(item.qty || 0));
        if (qty <= 0) continue;
        const sub = round2(qty * costPerUnit);
        totalAmount += sub;
        preparedLines.push({
          variant: v,
          uom: 'kg',
          roll_lengths: [],
          roll_count: 0,
          total_qty: qty,
          cost_per_unit: costPerUnit,
          subtotal: sub,
          dye_lot: dyeLot
        });
      } else {
        const lengths = Array.isArray(item.roll_lengths)
          ? item.roll_lengths.map(Number).filter((n) => n > 0)
          : String(item.roll_lengths || '')
              .split(/[,;\s]+/)
              .map((s) => Number(s.trim()))
              .filter((n) => n > 0);
        if (lengths.length === 0) continue;

        const totalQty = round3(lengths.reduce((s, n) => s + n, 0));
        const sub = round2(totalQty * costPerUnit);
        totalAmount += sub;
        preparedLines.push({
          variant: v,
          uom: v.base_uom === 'meter' ? 'meter' : 'yard',
          roll_lengths: lengths,
          roll_count: lengths.length,
          total_qty: totalQty,
          cost_per_unit: costPerUnit,
          subtotal: sub,
          dye_lot: dyeLot
        });
      }
    }

    if (preparedLines.length === 0) {
      return NextResponse.json({ error: 'Tidak ada panjang roll atau qty valid untuk diproses.' }, { status: 400 });
    }

    const paidAmount = allowCost
      ? Math.min(totalAmount, Math.max(0, round2(Number(b.paid_amount ?? totalAmount))))
      : 0;
    const dueAmount = Math.max(0, round2(totalAmount - paidAmount));
    const paymentStatus = !allowCost
      ? 'paid'
      : dueAmount <= 0
      ? 'paid'
      : paidAmount > 0
      ? 'partial'
      : 'unpaid';

    let supplierName = String(b.supplier_name || 'Supplier Umum').trim();
    if (b.supplier_id) {
      const { data: sup } = await supabaseServer.from('suppliers').select('name').eq('id', Number(b.supplier_id)).single();
      if (sup?.name) supplierName = sup.name;
    }

    const { data: createdPo, error: poErr } = await supabaseServer
      .from('purchases')
      .insert({
        purchase_number: poNumber,
        outlet_id: outletId,
        supplier_id: b.supplier_id ? Number(b.supplier_id) : null,
        supplier_name: supplierName,
        invoice_ref: String(b.invoice_ref || '').trim(),
        total_amount: round2(totalAmount),
        paid_amount: paidAmount,
        due_amount: dueAmount,
        payment_status: paymentStatus,
        due_date: b.due_date || null,
        receive_status: 'pending',
        notes: String(b.notes || '').trim(),
        created_by: auth.user.id,
        created_by_name: auth.user.name
      })
      .select()
      .single();

    if (poErr) throw new Error('Gagal membuat dokumen pembelian: ' + poErr.message);

    // Record initial payment if paidAmount > 0
    if (paidAmount > 0) {
      await supabaseServer.from('purchase_payments').insert({
        purchase_id: createdPo.id,
        outlet_id: outletId,
        amount: paidAmount,
        payment_method: ['cash', 'transfer', 'qris', 'edc'].includes(b.payment_method) ? b.payment_method : 'transfer',
        payment_ref: String(b.payment_ref || '').trim(),
        notes: 'Pembayaran awal PO',
        paid_by: auth.user.id,
        paid_by_name: auth.user.name
      });
    }

    // Insert PO lines (stock NOT added yet — waits for Goods Receipt!)
    const linePayloads = preparedLines.map((line) => ({
      purchase_id: createdPo.id,
      variant_id: line.variant.id,
      variant_name: line.variant.full_name,
      uom: line.uom,
      roll_count: line.roll_count,
      total_qty: line.total_qty,
      cost_per_unit: line.cost_per_unit,
      subtotal: line.subtotal,
      dye_lot: line.dye_lot,
      planned_roll_lengths: line.roll_lengths,
      received_qty: 0,
      received_roll_count: 0
    }));

    const { error: lineErr } = await supabaseServer.from('purchase_lines').insert(linePayloads);
    if (lineErr) throw new Error('Gagal menyimpan detail PO: ' + lineErr.message);

    return NextResponse.json({
      success: true,
      purchase: createdPo
    });
  } catch (err) {
    console.error('[Purchases POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
