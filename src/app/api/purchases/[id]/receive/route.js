import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round2, round3 } from '@/lib/fabricMath';
import { computeWeightedAverageCost, getActiveVariantStockQty } from '@/lib/avgCost';

/**
 * POST /api/purchases/[id]/receive
 * Stage 2: Penerimaan Barang (Goods Receipt) — supports BOTH Full & Partial Delivery!
 * - Works while purchase.receive_status is 'pending' or 'partial'
 * - Accepts incoming lengths/qty for THIS delivery batch (lines with empty/0 qty are skipped for next delivery)
 * - Cumulatively updates purchase_lines.received_qty & received_roll_count
 * - Batch-creates physical fabric_rolls & stock_movements (safe for Vercel 10s limit)
 * - Recalculates Weighted Moving Average HPP on every received batch
 * - Marks purchase as 'received' once all lines are fulfilled (or if mark_complete === true), else 'partial'
 */
export async function POST(req, context) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { id } = await context.params;
    const purchaseId = Number(id);
    if (!purchaseId) return NextResponse.json({ error: 'ID PO tidak valid.' }, { status: 400 });

    const body = await req.json().catch(() => ({}));
    const markComplete = Boolean(body.mark_complete);
    const allowCost = canViewCost(auth.user);

    const { data: po, error: poFetchErr } = await supabaseServer
      .from('purchases')
      .select('*, lines:purchase_lines(*)')
      .eq('id', purchaseId)
      .single();

    if (poFetchErr || !po) {
      return NextResponse.json({ error: 'Dokumen PO tidak ditemukan.' }, { status: 404 });
    }
    if (auth.user.role !== 'super_admin' && po.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'PO ini bukan milik toko Anda.' }, { status: 403 });
    }
    if (po.receive_status === 'received') {
      return NextResponse.json({ error: 'PO ini sudah selesai diterima seluruhnya.' }, { status: 400 });
    }

    const outletId = po.outlet_id;
    const { data: outlet } = await supabaseServer.from('outlets').select('code').eq('id', outletId).single();
    const outletCode = outlet?.code || 'RSBT';

    const hasExplicitLines = Array.isArray(body.lines) && body.lines.length > 0;
    const overrideMap = new Map();
    if (hasExplicitLines) {
      for (const l of body.lines) {
        if (l.line_id) overrideMap.set(Number(l.line_id), l);
      }
    }

    const varIds = [...new Set((po.lines || []).map((l) => Number(l.variant_id)))];
    const { data: variants } = await supabaseServer.from('fabric_variants').select('*').in('id', varIds);
    const varMap = new Map((variants || []).map((v) => [v.id, v]));

    // Sequential roll counter for this outlet
    const { count: existingRollCount } = await supabaseServer
      .from('fabric_rolls')
      .select('*', { count: 'exact', head: true })
      .eq('outlet_id', outletId);
    let rollSeq = (existingRollCount || 0) + 1;

    const createdRolls = [];
    let batchReceivedAny = false;
    let allLinesFulfilled = true;
    let totalPoRecalc = 0;

    for (const line of po.lines || []) {
      const v = varMap.get(Number(line.variant_id));
      if (!v) continue;

      const ov = overrideMap.get(line.id);
      const dyeLot = String(ov?.dye_lot ?? line.dye_lot ?? '').trim();
      const costPerUnit =
        allowCost && ov?.cost_per_unit !== undefined && ov?.cost_per_unit !== ''
          ? Math.max(0, Number(ov.cost_per_unit))
          : Number(line.cost_per_unit || 0);

      const prevRecQty = round3(Number(line.received_qty || 0));
      const prevRecRolls = Number(line.received_roll_count || 0);
      const orderedQty = round3(Number(line.total_qty || 0));

      if (v.tracking_type === 'bulk') {
        const remainingOrdered = Math.max(0, round3(orderedQty - prevRecQty));
        const incomingQty = hasExplicitLines
          ? round3(Number(ov?.qty || 0))
          : remainingOrdered;

        let nextRecQty = prevRecQty;
        if (incomingQty > 0) {
          batchReceivedAny = true;
          nextRecQty = round3(prevRecQty + incomingQty);

          const { data: currPrice } = await supabaseServer
            .from('outlet_variant_prices')
            .select('*')
            .eq('outlet_id', outletId)
            .eq('variant_id', v.id)
            .maybeSingle();

          const prevKg = Number(currPrice?.qty_bulk || 0);
          const prevAvg = Number(currPrice?.avg_cost || 0);
          const nextKg = round3(prevKg + incomingQty);
          const nextAvg = costPerUnit > 0
            ? computeWeightedAverageCost(prevKg, prevAvg, incomingQty, costPerUnit)
            : prevAvg;

          await supabaseServer.from('outlet_variant_prices').upsert(
            {
              ...(currPrice || {}),
              outlet_id: outletId,
              variant_id: v.id,
              bulk_price_kg: Number(currPrice?.bulk_price_kg || 45000),
              qty_bulk: nextKg,
              avg_cost: nextAvg,
              updated_at: new Date().toISOString()
            },
            { onConflict: 'outlet_id,variant_id' }
          );

          await supabaseServer.from('stock_movements').insert({
            outlet_id: outletId,
            variant_id: v.id,
            movement_type: 'purchase_in',
            qty_change: incomingQty,
            qty_after: nextKg,
            uom: 'kg',
            cost_impact: round2(incomingQty * costPerUnit),
            reference: po.purchase_number,
            notes: `Penerimaan PO dari ${po.supplier_name}`,
            created_by_name: auth.user.name
          });
        }

        if (nextRecQty + 0.001 < orderedQty) allLinesFulfilled = false;
        const effectiveQtyForBill = markComplete ? nextRecQty : Math.max(orderedQty, nextRecQty);
        const lineSub = round2(effectiveQtyForBill * costPerUnit);
        totalPoRecalc += lineSub;

        await supabaseServer
          .from('purchase_lines')
          .update({
            received_qty: nextRecQty,
            received_roll_count: 0,
            cost_per_unit: costPerUnit,
            dye_lot: dyeLot,
            subtotal: lineSub
          })
          .eq('id', line.id);
      } else {
        // Roll line: parse roll lengths arriving in THIS batch
        let lengths = [];
        if (hasExplicitLines) {
          if (ov && ov.roll_lengths !== undefined) {
            lengths = Array.isArray(ov.roll_lengths)
              ? ov.roll_lengths.map(Number).filter((n) => n > 0)
              : String(ov.roll_lengths || '')
                  .split(/[,;\s]+/)
                  .map((s) => Number(s.trim()))
                  .filter((n) => n > 0);
          }
        } else if (prevRecQty <= 0) {
          if (Array.isArray(line.planned_roll_lengths) && line.planned_roll_lengths.length > 0) {
            lengths = line.planned_roll_lengths.map(Number).filter((n) => n > 0);
          } else if (orderedQty > 0) {
            lengths = [orderedQty];
          }
        }

        let nextRecQty = prevRecQty;
        let nextRecRolls = prevRecRolls;

        if (lengths.length > 0) {
          batchReceivedAny = true;
          const incomingQty = round3(lengths.reduce((s, n) => s + n, 0));
          nextRecQty = round3(prevRecQty + incomingQty);
          nextRecRolls = prevRecRolls + lengths.length;
          const rollUom = v.base_uom === 'meter' ? 'meter' : 'yard';

          // Weighted Moving Average HPP BEFORE inserting incoming rolls
          const prevQty = await getActiveVariantStockQty(outletId, v.id, {
            trackingType: 'roll',
            baseUom: rollUom
          });
          const { data: currPrice } = await supabaseServer
            .from('outlet_variant_prices')
            .select('*')
            .eq('outlet_id', outletId)
            .eq('variant_id', v.id)
            .maybeSingle();

          const prevAvg = Number(currPrice?.avg_cost || 0);
          const nextAvg = costPerUnit > 0
            ? computeWeightedAverageCost(prevQty, prevAvg, incomingQty, costPerUnit)
            : prevAvg;

          if (!currPrice || costPerUnit > 0) {
            await supabaseServer.from('outlet_variant_prices').upsert(
              {
                ...(currPrice || {}),
                outlet_id: outletId,
                variant_id: v.id,
                avg_cost: nextAvg,
                updated_at: new Date().toISOString()
              },
              { onConflict: 'outlet_id,variant_id' }
            );
          }

          // Batch-insert rolls (Vercel Free 10s safe)
          const rollPayloads = lengths.map((len) => {
            const code = `${outletCode}-R${String(rollSeq++).padStart(5, '0')}`;
            return {
              outlet_id: outletId,
              variant_id: v.id,
              roll_code: code,
              barcode: code,
              dye_lot: dyeLot,
              uom: rollUom,
              initial_qty: len,
              remaining_qty: len,
              cost_per_unit: costPerUnit,
              status: 'sealed',
              purchase_id: po.id,
              notes: `Terima PO ${po.purchase_number} (${po.supplier_name})`
            };
          });

          let { data: insertedRolls, error: batchErr } = await supabaseServer
            .from('fabric_rolls')
            .insert(rollPayloads)
            .select();

          if (batchErr) {
            const ts = Date.now().toString().slice(-6);
            const retryPayloads = lengths.map((len, idx) => {
              const code = `${outletCode}-R${ts}${String(idx + 1).padStart(2, '0')}${Math.floor(Math.random() * 90 + 10)}`;
              return {
                outlet_id: outletId,
                variant_id: v.id,
                roll_code: code,
                barcode: code,
                dye_lot: dyeLot,
                uom: rollUom,
                initial_qty: len,
                remaining_qty: len,
                cost_per_unit: costPerUnit,
                status: 'sealed',
                purchase_id: po.id,
                notes: `Terima PO ${po.purchase_number} (${po.supplier_name})`
              };
            });
            const retryRes = await supabaseServer.from('fabric_rolls').insert(retryPayloads).select();
            insertedRolls = retryRes.data || [];
          }

          if (insertedRolls && insertedRolls.length > 0) {
            const movPayloads = insertedRolls.map((roll) => {
              createdRolls.push({
                ...roll,
                variant_name: v.full_name,
                sku: v.sku,
                ...(allowCost ? {} : { cost_per_unit: undefined })
              });
              return {
                outlet_id: outletId,
                variant_id: v.id,
                roll_id: roll.id,
                roll_code: roll.roll_code,
                movement_type: 'purchase_in',
                qty_change: roll.initial_qty,
                qty_after: roll.remaining_qty,
                uom: rollUom,
                cost_impact: round2(Number(roll.initial_qty) * costPerUnit),
                reference: po.purchase_number,
                notes: `Penerimaan PO dari ${po.supplier_name}`,
                created_by_name: auth.user.name
              };
            });
            await supabaseServer.from('stock_movements').insert(movPayloads);
          }
        }

        if (nextRecQty + 0.001 < orderedQty) allLinesFulfilled = false;
        const effectiveQtyForBill = markComplete ? nextRecQty : Math.max(orderedQty, nextRecQty);
        const lineSub = round2(effectiveQtyForBill * costPerUnit);
        totalPoRecalc += lineSub;

        await supabaseServer
          .from('purchase_lines')
          .update({
            received_qty: nextRecQty,
            received_roll_count: nextRecRolls,
            cost_per_unit: costPerUnit,
            dye_lot: dyeLot,
            subtotal: lineSub
          })
          .eq('id', line.id);
      }
    }

    if (!batchReceivedAny && !markComplete) {
      return NextResponse.json(
        { error: 'Masukkan minimal 1 panjang roll / berat yang diterima pada kiriman ini (atau centang Selesaikan PO).' },
        { status: 400 }
      );
    }

    const nextReceiveStatus = markComplete || allLinesFulfilled ? 'received' : 'partial';
    const finalTotal = totalPoRecalc > 0 ? round2(totalPoRecalc) : Number(po.total_amount || 0);
    const paidAmt = Number(po.paid_amount || 0);
    const nextDue = Math.max(0, round2(finalTotal - paidAmt));
    const nextPayStatus = finalTotal <= 0 ? po.payment_status : nextDue <= 0 ? 'paid' : paidAmt > 0 ? 'partial' : 'unpaid';

    const { data: updatedPo, error: updErr } = await supabaseServer
      .from('purchases')
      .update({
        receive_status: nextReceiveStatus,
        received_at: new Date().toISOString(),
        received_by: auth.user.id,
        received_by_name: auth.user.name,
        total_amount: finalTotal,
        due_amount: nextDue,
        payment_status: nextPayStatus,
        notes: body.receive_notes
          ? `${po.notes ? po.notes + ' | ' : ''}Terima (${nextReceiveStatus}): ${String(body.receive_notes).trim()}`
          : po.notes,
        updated_at: new Date().toISOString()
      })
      .eq('id', po.id)
      .select()
      .single();

    if (updErr) throw new Error('Gagal memperbarui status penerimaan PO: ' + updErr.message);

    return NextResponse.json({
      success: true,
      purchase: updatedPo,
      created_rolls: createdRolls
    });
  } catch (err) {
    console.error('[Purchase Receive POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
