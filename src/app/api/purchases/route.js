import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { generateDocNumber, round2, round3 } from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const showCost = canViewCost(auth.user);

  const { data, error } = await supabaseServer
    .from('purchases')
    .select('*, lines:purchase_lines(*), payments:purchase_payments(*)')
    .eq('outlet_id', outletId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Hide HPP & purchase rupiah values from store_manager (super_admin only)
  const purchases = (data || []).map((p) => {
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

  return NextResponse.json({ purchases, can_view_cost: showCost });
}

/**
 * POST /api/purchases
 * Receives fabric rolls (Quick Bulk Roll Entry: roll_lengths array!) or BS Kg from supplier,
 * auto-generates sequential roll barcodes, logs AP debt if unpaid/partial, and returns created rolls for label printing!
 */
export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    const items = Array.isArray(b.items) ? b.items : [];
    if (!outletId || items.length === 0) {
      return NextResponse.json({ error: 'Outlet dan minimal 1 item barang masuk wajib diisi.' }, { status: 400 });
    }

    const { data: outlet } = await supabaseServer.from('outlets').select('code').eq('id', outletId).single();
    const outletCode = outlet?.code || 'RSBT';
    const poNumber = generateDocNumber('PO', outletCode);
    const allowCost = canViewCost(auth.user);

    // Fetch variant details
    const varIds = [...new Set(items.map((i) => Number(i.variant_id)))];
    const { data: variants } = await supabaseServer
      .from('fabric_variants')
      .select('*, article:fabric_articles(name, category)')
      .in('id', varIds);
    const varMap = new Map((variants || []).map((v) => [v.id, v]));

    // Prepare totals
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
        notes: 'Pembayaran awal barang masuk',
        paid_by: auth.user.id,
        paid_by_name: auth.user.name
      });
    }

    // Generate sequential roll codes
    const { count: existingRollCount } = await supabaseServer
      .from('fabric_rolls')
      .select('*', { count: 'exact', head: true })
      .eq('outlet_id', outletId);
    let rollSeq = (existingRollCount || 0) + 1;

    const createdRolls = [];

    for (const line of preparedLines) {
      await supabaseServer.from('purchase_lines').insert({
        purchase_id: createdPo.id,
        variant_id: line.variant.id,
        variant_name: line.variant.full_name,
        uom: line.uom,
        roll_count: line.roll_count,
        total_qty: line.total_qty,
        cost_per_unit: line.cost_per_unit,
        subtotal: line.subtotal,
        dye_lot: line.dye_lot
      });

      if (line.variant.tracking_type === 'bulk') {
        const { data: currPrice } = await supabaseServer
          .from('outlet_variant_prices')
          .select('*')
          .eq('outlet_id', outletId)
          .eq('variant_id', line.variant.id)
          .maybeSingle();
        const prevKg = Number(currPrice?.qty_bulk || 0);
        const prevAvg = Number(currPrice?.avg_cost || 0);
        const nextKg = round3(prevKg + line.total_qty);
        const nextAvg =
          allowCost && line.cost_per_unit > 0 && nextKg > 0
            ? round2((prevKg * prevAvg + line.total_qty * line.cost_per_unit) / nextKg)
            : prevAvg;

        await supabaseServer.from('outlet_variant_prices').upsert(
          {
            outlet_id: outletId,
            variant_id: line.variant.id,
            bulk_price_kg: Number(currPrice?.bulk_price_kg || 45000),
            qty_bulk: nextKg,
            avg_cost: nextAvg,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'outlet_id,variant_id' }
        );

        await supabaseServer.from('stock_movements').insert({
          outlet_id: outletId,
          variant_id: line.variant.id,
          movement_type: 'purchase_in',
          qty_change: line.total_qty,
          qty_after: nextKg,
          uom: 'kg',
          reference: poNumber,
          notes: `Supplier: ${supplierName}`,
          created_by_name: auth.user.name
        });
      } else {
        // Ensure outlet_variant_prices row exists (and update avg_cost if super_admin)
        const { data: currPrice } = await supabaseServer
          .from('outlet_variant_prices')
          .select('*')
          .eq('outlet_id', outletId)
          .eq('variant_id', line.variant.id)
          .maybeSingle();
        if (!currPrice || (allowCost && line.cost_per_unit > 0)) {
          await supabaseServer.from('outlet_variant_prices').upsert(
            {
              ...(currPrice || {}),
              outlet_id: outletId,
              variant_id: line.variant.id,
              ...(allowCost && line.cost_per_unit > 0 ? { avg_cost: line.cost_per_unit } : {}),
              updated_at: new Date().toISOString()
            },
            { onConflict: 'outlet_id,variant_id' }
          );
        }

        for (const len of line.roll_lengths) {
          let code = `${outletCode}-R${String(rollSeq++).padStart(5, '0')}`;
          const { data: roll, error: rErr } = await supabaseServer
            .from('fabric_rolls')
            .insert({
              outlet_id: outletId,
              variant_id: line.variant.id,
              roll_code: code,
              barcode: code,
              dye_lot: line.dye_lot,
              uom: line.uom,
              initial_qty: len,
              remaining_qty: len,
              cost_per_unit: line.cost_per_unit,
              status: 'sealed',
              purchase_id: createdPo.id,
              notes: `PO ${poNumber} (${supplierName})`
            })
            .select()
            .single();

          if (rErr) {
            // Fallback unique suffix if sequence collided
            code = `${outletCode}-R${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
            const { data: roll2 } = await supabaseServer
              .from('fabric_rolls')
              .insert({
                outlet_id: outletId,
                variant_id: line.variant.id,
                roll_code: code,
                barcode: code,
                dye_lot: line.dye_lot,
                uom: line.uom,
                initial_qty: len,
                remaining_qty: len,
                cost_per_unit: line.cost_per_unit,
                status: 'sealed',
                purchase_id: createdPo.id,
                notes: `PO ${poNumber} (${supplierName})`
              })
              .select()
              .single();
            if (roll2) {
              createdRolls.push({
                ...roll2,
                variant_name: line.variant.full_name,
                sku: line.variant.sku,
                ...(allowCost ? {} : { cost_per_unit: undefined })
              });
              await supabaseServer.from('stock_movements').insert({
                outlet_id: outletId,
                variant_id: line.variant.id,
                roll_id: roll2.id,
                roll_code: roll2.roll_code,
                movement_type: 'purchase_in',
                qty_change: len,
                qty_after: len,
                uom: line.uom,
                reference: poNumber,
                notes: `Supplier: ${supplierName}`,
                created_by_name: auth.user.name
              });
            }
          } else if (roll) {
            createdRolls.push({
              ...roll,
              variant_name: line.variant.full_name,
              sku: line.variant.sku,
              ...(allowCost ? {} : { cost_per_unit: undefined })
            });
            await supabaseServer.from('stock_movements').insert({
              outlet_id: outletId,
              variant_id: line.variant.id,
              roll_id: roll.id,
              roll_code: roll.roll_code,
              movement_type: 'purchase_in',
              qty_change: len,
              qty_after: len,
              uom: line.uom,
              reference: poNumber,
              notes: `Supplier: ${supplierName}`,
              created_by_name: auth.user.name
            });
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      purchase: createdPo,
      created_rolls: createdRolls
    });
  } catch (err) {
    console.error('[Purchases POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
