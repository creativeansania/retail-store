import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import {
  computeLineTotals,
  computeTax,
  convertLength,
  generateDocNumber,
  resolveUnitPrice,
  round2,
  round3,
  roundUp100
} from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const paymentStatus = searchParams.get('payment_status');
  const search = String(searchParams.get('search') || '').trim();
  const fromDate = String(searchParams.get('from') || '').trim();
  const toDate = String(searchParams.get('to') || '').trim();
  const customerId = searchParams.get('customer_id');
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const pageSize = Math.min(200, Math.max(1, Number(searchParams.get('page_size') || searchParams.get('limit') || 20)));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const showCost = canViewCost(auth.user);

  let query = supabaseServer
    .from('sales_orders')
    .select(
      '*, outlet:outlets(id, code, name, address, phone, receipt_header, receipt_footer), lines:sales_order_lines(*), payments:sales_payments(*)',
      { count: 'exact' }
    )
    .eq('outlet_id', outletId)
    .order('created_at', { ascending: false });

  if (paymentStatus && paymentStatus !== 'all') {
    if (paymentStatus === 'ar') {
      query = query.in('payment_status', ['unpaid', 'partial']).neq('status', 'voided');
    } else {
      query = query.eq('payment_status', paymentStatus);
    }
  }
  if (customerId) {
    query = query.eq('customer_id', Number(customerId));
  }
  if (search) {
    query = query.or(`order_number.ilike.%${search}%,customer_name.ilike.%${search}%,customer_phone.ilike.%${search}%`);
  }
  if (fromDate) {
    query = query.gte('created_at', `${fromDate}T00:00:00+07:00`);
  }
  if (toDate) {
    query = query.lte('created_at', `${toDate}T23:59:59+07:00`);
  }

  const { data, count, error } = await query.range(from, to);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const total = count ?? (data || []).length;
  const orders = (data || []).map((o) => {
    if (showCost) return o;
    return {
      ...o,
      total_cost: undefined,
      lines: (o.lines || []).map((l) => ({
        ...l,
        cost_per_base_unit: undefined,
        total_cost: undefined
      }))
    };
  });

  return NextResponse.json({
    orders,
    can_view_cost: showCost,
    page,
    page_size: pageSize,
    total,
    total_pages: Math.max(1, Math.ceil(total / pageSize))
  });
}

/**
 * POST /api/orders
 * Fabric POS Checkout supporting:
 * - Roll (Full Roll / Eceran / Grosir) & BS Bulk (Kg)
 * - Automatic Yard <-> Meter length conversion & stock deduction
 * - Split Payment (multiple methods in 1 transaction)
 * - DP / Tempo (Piutang Pelanggan / AR)
 * - Outlet PPN Toggle (exclusive / inclusive)
 * - Exact batch HPP per roll for Owner Gross Profit reporting
 */
export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    if (!outletId) return NextResponse.json({ error: 'Outlet belum ditetapkan.' }, { status: 400 });

    const { data: outlet } = await supabaseServer.from('outlets').select('*').eq('id', outletId).single();
    if (!outlet) return NextResponse.json({ error: 'Outlet tidak ditemukan.' }, { status: 404 });

    const rawLines = Array.isArray(b.lines) ? b.lines : [];
    if (rawLines.length === 0) return NextResponse.json({ error: 'Keranjang belanja kosong.' }, { status: 400 });

    // Preload rolls and outlet prices for exact cost & stock verification
    const rollIds = [...new Set(rawLines.map((l) => Number(l.roll_id)).filter(Boolean))];
    const varIds = [...new Set(rawLines.map((l) => Number(l.variant_id)).filter(Boolean))];

    const [rollsRes, pricesRes] = await Promise.all([
      rollIds.length
        ? supabaseServer.from('fabric_rolls').select('*').eq('outlet_id', outletId).in('id', rollIds)
        : Promise.resolve({ data: [] }),
      varIds.length
        ? supabaseServer.from('outlet_variant_prices').select('*').eq('outlet_id', outletId).in('variant_id', varIds)
        : Promise.resolve({ data: [] })
    ]);

    const rollMap = new Map((rollsRes.data || []).map((r) => [r.id, r]));
    const priceMap = new Map((pricesRes.data || []).map((p) => [p.variant_id, p]));

    let subtotal = 0;
    let discountTotal = 0;
    let totalCost = 0;
    const preparedLines = [];

    for (const l of rawLines) {
      const variantId = Number(l.variant_id);
      const rollId = l.roll_id ? Number(l.roll_id) : null;
      const roll = rollId ? rollMap.get(rollId) : null;
      const pr = priceMap.get(variantId);

      const soldQty = round3(Number(l.sold_qty || 0));
      if (soldQty <= 0) continue;

      const soldUom = ['yard', 'meter', 'kg'].includes(l.sold_uom) ? l.sold_uom : 'yard';
      const baseUom = roll ? roll.uom : (l.base_uom || soldUom);
      const saleMode = ['full_roll', 'retail', 'wholesale', 'bulk'].includes(l.sale_mode)
        ? l.sale_mode
        : 'retail';

      // Exact stock deduction in base UoM (if full_roll, deduct entire remaining_qty cleanly!)
      const baseQtyDeducted =
        saleMode === 'full_roll' && roll
          ? round3(Number(roll.remaining_qty || 0))
          : convertLength(soldQty, soldUom, baseUom);

      const unitPrice = Math.max(0, round2(Number(l.unit_price || 0)));
      const discPct = Math.min(100, Math.max(0, Number(l.discount_pct || 0)));

      // Guard #5: Cashier max discount limit & price edit protection
      if (auth.user.role === 'cashier') {
        const maxDisc = Number(outlet.max_cashier_discount_pct ?? 10);
        if (discPct > maxDisc + 0.001) {
          return NextResponse.json(
            { error: `Diskon ${discPct}% melebihi batas maksimal kasir (${maxDisc}%). Minta persetujuan Kepala Toko.` },
            { status: 403 }
          );
        }
        if (!outlet.allow_cashier_price_edit && pr) {
          const expectedPrice = resolveUnitPrice(pr, { saleMode, soldQty, soldUom });
          if (expectedPrice > 0 && unitPrice + 1 < expectedPrice) {
            return NextResponse.json(
              { error: `Kasir tidak diizinkan menurunkan harga "${l.product_name || 'kain'}" di bawah harga standar (${expectedPrice.toLocaleString('id-ID')}).` },
              { status: 403 }
            );
          }
        }
      }

      const { gross, disc: discAmt, sub: lineSub } = computeLineTotals(soldQty, unitPrice, discPct);

      // HPP Metode Average (from outlet_variant_prices.avg_cost, fallback to roll cost if 0)
      const costPerBase = Number(pr?.avg_cost || roll?.cost_per_unit || 0);
      const lineCost = round2(baseQtyDeducted * costPerBase);

      // Prevent non-super_admin from selling below HPP Average
      if (auth.user.role !== 'super_admin' && lineCost > 0 && lineSub + 1 < lineCost) {
        return NextResponse.json(
          { error: `Harga jual neto "${l.product_name || 'kain'}" berada di bawah HPP. Hubungi Super Admin untuk persetujuan.` },
          { status: 403 }
        );
      }

      subtotal += gross;
      discountTotal += discAmt;
      totalCost += lineCost;

      preparedLines.push({
        variant_id: variantId,
        roll_id: roll ? roll.id : null,
        roll_code: roll ? roll.roll_code : String(l.roll_code || ''),
        dye_lot: roll ? roll.dye_lot : String(l.dye_lot || ''),
        sku: String(l.sku || ''),
        product_name: String(l.product_name || 'Kain'),
        sale_mode: saleMode,
        sold_qty: soldQty,
        sold_uom: soldUom,
        base_qty_deducted: baseQtyDeducted,
        base_uom: baseUom,
        unit_price: unitPrice,
        discount_pct: discPct,
        subtotal: lineSub,
        cost_per_base_unit: costPerBase,
        total_cost: lineCost
      });
    }

    if (preparedLines.length === 0) {
      return NextResponse.json({ error: 'Tidak ada item valid di keranjang.' }, { status: 400 });
    }

    // Server-side stock verification (prevents overselling on concurrent checkouts / stale tabs)
    const rollDemand = new Map();
    const bulkDemand = new Map();
    for (const pl of preparedLines) {
      if (pl.roll_id) {
        rollDemand.set(pl.roll_id, round3((rollDemand.get(pl.roll_id) || 0) + pl.base_qty_deducted));
      } else {
        bulkDemand.set(pl.variant_id, round3((bulkDemand.get(pl.variant_id) || 0) + pl.base_qty_deducted));
      }
    }
    for (const [rId, needed] of rollDemand.entries()) {
      const r = rollMap.get(rId);
      if (!r || !['sealed', 'opened', 'remnant'].includes(r.status)) {
        return NextResponse.json(
          { error: `Roll ${r?.roll_code || rId} sudah tidak tersedia / habis.` },
          { status: 400 }
        );
      }
      const avail = Number(r.remaining_qty || 0);
      if (needed > avail + 0.001) {
        return NextResponse.json(
          { error: `Stok roll ${r.roll_code} tidak mencukupi (diminta ${needed} ${r.uom}, tersisa ${avail} ${r.uom}).` },
          { status: 400 }
        );
      }
    }
    for (const [vId, needed] of bulkDemand.entries()) {
      const pr = priceMap.get(vId);
      const avail = Number(pr?.qty_bulk || 0);
      if (needed > avail + 0.001) {
        return NextResponse.json(
          { error: `Stok kain BS/kiloan tidak mencukupi (diminta ${needed} kg, tersisa ${avail} kg).` },
          { status: 400 }
        );
      }
    }

    // Extra nota-level discount
    const orderExtraDisc = Math.max(0, Math.round(Number(b.order_discount || 0)));
    discountTotal += orderExtraDisc;
    const netAfterDisc = roundUp100(Math.max(0, subtotal - discountTotal));

    const taxEnabled = b.tax_enabled !== undefined ? Boolean(b.tax_enabled) : Boolean(outlet.tax_enabled);
    const taxRate = Number(outlet.tax_rate || 11);
    const taxMode = outlet.tax_mode || 'exclusive';
    const { taxAmount, grandTotal } = computeTax(netAfterDisc, { taxEnabled, taxRate, taxMode });

    // Split Payments array
    const rawPayments = Array.isArray(b.payments) ? b.payments : [];
    const cleanPayments = rawPayments
      .map((p) => ({
        payment_method: ['cash', 'qris', 'transfer', 'edc'].includes(p.payment_method) ? p.payment_method : 'cash',
        amount: Math.max(0, round2(Number(p.amount || 0))),
        payment_ref: String(p.payment_ref || '').trim()
      }))
      .filter((p) => p.amount > 0);

    const totalTendered = round2(cleanPayments.reduce((s, p) => s + p.amount, 0));
    const isCreditAllowed = Boolean(b.allow_credit);

    if (!isCreditAllowed && totalTendered < grandTotal) {
      return NextResponse.json(
        { error: 'Nominal bayar kurang dari total belanja. Aktifkan opsi DP/Tempo jika pelanggan hutang.' },
        { status: 400 }
      );
    }

    const changeAmount = Math.max(0, round2(totalTendered - grandTotal));
    const effectivePaid = Math.min(grandTotal, totalTendered);
    const dueAmount = Math.max(0, round2(grandTotal - effectivePaid));
    const paymentStatus = dueAmount <= 0 ? 'paid' : effectivePaid > 0 ? 'partial' : 'unpaid';

    // Guard #10: Enforce customer credit_limit when transaction creates AR debt
    if (dueAmount > 0 && b.customer_id) {
      const custIdNum = Number(b.customer_id);
      const [custRes, arRes] = await Promise.all([
        supabaseServer.from('customers').select('id, name, credit_limit').eq('id', custIdNum).maybeSingle(),
        supabaseServer
          .from('sales_orders')
          .select('due_amount')
          .eq('customer_id', custIdNum)
          .in('payment_status', ['unpaid', 'partial'])
          .neq('status', 'voided')
      ]);
      const limit = Number(custRes.data?.credit_limit || 0);
      if (limit > 0) {
        const currentAr = round2((arRes.data || []).reduce((s, r) => s + Number(r.due_amount || 0), 0));
        if (currentAr + dueAmount > limit + 0.01) {
          return NextResponse.json(
            {
              error: `Melebihi limit piutang ${custRes.data?.name || 'pelanggan'} (Limit: Rp ${limit.toLocaleString('id-ID')}, Piutang aktif: Rp ${currentAr.toLocaleString('id-ID')}, Tambahan: Rp ${dueAmount.toLocaleString('id-ID')}).`
            },
            { status: 400 }
          );
        }
      }
    }

    // Guard #3: Require an active open shift before checkout!
    let shiftId = b.shift_id ? Number(b.shift_id) : null;
    if (shiftId) {
      const { data: chkShift } = await supabaseServer
        .from('shifts')
        .select('id')
        .eq('id', shiftId)
        .eq('outlet_id', outletId)
        .eq('status', 'open')
        .maybeSingle();
      shiftId = chkShift?.id || null;
    }
    if (!shiftId) {
      const { data: openShift } = await supabaseServer
        .from('shifts')
        .select('id')
        .eq('outlet_id', outletId)
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      shiftId = openShift?.id || null;
    }
    if (!shiftId) {
      return NextResponse.json(
        { error: 'Shift kasir belum dibuka. Buka shift terlebih dahulu sebelum memproses transaksi.' },
        { status: 400 }
      );
    }

    const orderNumber = generateDocNumber('INV', outlet.code);
    const { data: createdOrder, error: ordErr } = await supabaseServer
      .from('sales_orders')
      .insert({
        order_number: orderNumber,
        outlet_id: outletId,
        shift_id: shiftId,
        cashier_id: auth.user.id,
        cashier_name: auth.user.name,
        customer_id: b.customer_id ? Number(b.customer_id) : null,
        customer_name: String(b.customer_name || 'Walk-in Customer').trim() || 'Walk-in Customer',
        customer_phone: String(b.customer_phone || '').trim(),
        subtotal,
        discount_total: discountTotal,
        tax_enabled: taxEnabled,
        tax_rate: taxEnabled ? taxRate : 0,
        tax_mode: taxMode,
        tax_amount: taxAmount,
        grand_total: grandTotal,
        total_cost: round2(totalCost),
        paid_amount: effectivePaid,
        due_amount: dueAmount,
        change_amount: changeAmount,
        payment_status: paymentStatus,
        due_date: dueAmount > 0 ? (b.due_date || null) : null,
        status: 'completed',
        notes: String(b.notes || '').trim()
      })
      .select()
      .single();

    if (ordErr) throw new Error('Gagal menyimpan transaksi: ' + ordErr.message);

    // Insert order lines
    const linePayloads = preparedLines.map((l) => ({ ...l, order_id: createdOrder.id }));
    await supabaseServer.from('sales_order_lines').insert(linePayloads);

    // Insert payment lines (adjust cash payment net of change so cash register matches net received!)
    let changeRemaining = changeAmount;
    const paymentPayloads = cleanPayments.map((p) => {
      let netAmt = p.amount;
      if (p.payment_method === 'cash' && changeRemaining > 0) {
        const deduct = Math.min(netAmt, changeRemaining);
        netAmt = round2(netAmt - deduct);
        changeRemaining = round2(changeRemaining - deduct);
      }
      return {
        order_id: createdOrder.id,
        outlet_id: outletId,
        shift_id: shiftId,
        payment_method: p.payment_method,
        amount: netAmt,
        payment_ref: p.payment_ref,
        is_installment: false,
        received_by: auth.user.id,
        received_by_name: auth.user.name
      };
    }).filter((p) => p.amount > 0);

    if (paymentPayloads.length > 0) {
      await supabaseServer.from('sales_payments').insert(paymentPayloads);
    }

    // Deduct stock from rolls or bulk BS + insert stock_movements
    for (const l of preparedLines) {
      if (l.roll_id) {
        const { data: currRoll } = await supabaseServer
          .from('fabric_rolls')
          .select('*')
          .eq('id', l.roll_id)
          .single();
        if (currRoll) {
          const nextRem = Math.max(0, round3(Number(currRoll.remaining_qty || 0) - l.base_qty_deducted));
          const nextStatus =
            nextRem <= 0.001
              ? 'empty'
              : nextRem <= 3
              ? 'remnant'
              : 'opened';

          await supabaseServer
            .from('fabric_rolls')
            .update({
              remaining_qty: nextRem <= 0.001 ? 0 : nextRem,
              status: nextStatus,
              updated_at: new Date().toISOString()
            })
            .eq('id', currRoll.id);

          await supabaseServer.from('stock_movements').insert({
            outlet_id: outletId,
            variant_id: l.variant_id,
            roll_id: currRoll.id,
            roll_code: currRoll.roll_code,
            movement_type: 'sale_out',
            qty_change: -l.base_qty_deducted,
            qty_after: nextRem <= 0.001 ? 0 : nextRem,
            uom: l.base_uom,
            cost_impact: -l.total_cost,
            reference: orderNumber,
            notes: `${l.sale_mode === 'full_roll' ? 'Full Roll' : 'Ecer'} (${l.sold_qty} ${l.sold_uom})`,
            created_by_name: auth.user.name
          });
        }
      } else {
        const { data: pr } = await supabaseServer
          .from('outlet_variant_prices')
          .select('id, qty_bulk')
          .eq('outlet_id', outletId)
          .eq('variant_id', l.variant_id)
          .maybeSingle();
        if (pr) {
          const nextBulk = Math.max(0, round3(Number(pr.qty_bulk || 0) - l.base_qty_deducted));
          await supabaseServer
            .from('outlet_variant_prices')
            .update({ qty_bulk: nextBulk, updated_at: new Date().toISOString() })
            .eq('id', pr.id);

          await supabaseServer.from('stock_movements').insert({
            outlet_id: outletId,
            variant_id: l.variant_id,
            movement_type: 'sale_out',
            qty_change: -l.base_qty_deducted,
            qty_after: nextBulk,
            uom: l.base_uom,
            cost_impact: -l.total_cost,
            reference: orderNumber,
            notes: `Jual BS/Bulk (${l.sold_qty} ${l.sold_uom})`,
            created_by_name: auth.user.name
          });
        }
      }
    }

    const showCost = canViewCost(auth.user);
    return NextResponse.json({
      success: true,
      order: {
        ...createdOrder,
        ...(showCost ? {} : { total_cost: undefined }),
        outlet,
        lines: linePayloads.map((l) => (showCost ? l : { ...l, cost_per_base_unit: undefined, total_cost: undefined })),
        payments: cleanPayments
      }
    });
  } catch (err) {
    console.error('[POS Checkout]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
