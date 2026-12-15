import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { generateDocNumber, round2, round3 } from '@/lib/fabricMath';

/**
 * POST /api/orders/[id]/returns
 * Customer Sales Return:
 * - return_type = 'full_roll' -> restores original roll back to 'sealed'
 * - return_type = 'remnant_roll' -> creates new remnant roll with barcode for returned fabric cut
 * - return_type = 'downgrade_bs' -> adds returned fabric weight (bs_kg) to BS Kiloan stock
 * - refund_method = 'cash' | 'transfer' | 'exchange' | 'reduce_ar'
 */
export async function POST(req, context) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { id } = await context.params;
    const orderId = Number(id);
    const b = await req.json();

    const { data: order } = await supabaseServer
      .from('sales_orders')
      .select('*, outlet:outlets(code), lines:sales_order_lines(*)')
      .eq('id', orderId)
      .single();

    if (!order) return NextResponse.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    if (auth.user.role !== 'super_admin' && order.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }
    if (order.status === 'voided') {
      return NextResponse.json({ error: 'Nota sudah di-void dan tidak dapat diretur.' }, { status: 400 });
    }

    const line = (order.lines || []).find((l) => l.id === Number(b.order_line_id)) || order.lines?.[0];
    if (!line) return NextResponse.json({ error: 'Baris item tidak ditemukan.' }, { status: 400 });

    const returnQty = round3(Number(b.return_qty ?? line.base_qty_deducted ?? 0));
    const refundAmount = Math.max(0, round2(Number(b.refund_amount ?? line.subtotal ?? 0)));
    const returnType = ['full_roll', 'remnant_roll', 'downgrade_bs'].includes(b.return_type)
      ? b.return_type
      : 'remnant_roll';
    if (returnType !== 'downgrade_bs' && returnQty <= 0) {
      return NextResponse.json({ error: 'Panjang retur harus lebih dari 0.' }, { status: 400 });
    }
    if (returnType !== 'downgrade_bs' && returnQty > Number(line.base_qty_deducted || 0) + 0.001) {
      return NextResponse.json({ error: `Panjang retur melebihi qty terjual (${line.base_qty_deducted} ${line.base_uom}).` }, { status: 400 });
    }
    if (returnType === 'downgrade_bs' && Number(b.bs_kg || 0) <= 0) {
      return NextResponse.json({ error: 'Berat BS masuk (Kg) harus lebih dari 0.' }, { status: 400 });
    }
    const refundMethod = ['cash', 'transfer', 'exchange', 'reduce_ar'].includes(b.refund_method)
      ? b.refund_method
      : 'cash';

    const { data: openShift } = await supabaseServer
      .from('shifts')
      .select('id')
      .eq('outlet_id', order.outlet_id)
      .eq('status', 'open')
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const retNumber = generateDocNumber('RET-INV', order.outlet?.code || 'RSBT');
    const returnedCost = returnType === 'downgrade_bs'
      ? 0
      : round2(returnQty * Number(line.cost_per_base_unit || 0));
    let createdRoll = null;

    if (returnType === 'full_roll' && line.roll_id) {
      const { data: origRoll } = await supabaseServer.from('fabric_rolls').select('*').eq('id', line.roll_id).single();
      if (origRoll) {
        const nextQty = round3(Number(origRoll.remaining_qty || 0) + returnQty);
        const nextStatus = nextQty >= Number(origRoll.initial_qty || 0) ? 'sealed' : 'opened';
        await supabaseServer
          .from('fabric_rolls')
          .update({ remaining_qty: nextQty, status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', origRoll.id);

        await supabaseServer.from('stock_movements').insert({
          outlet_id: order.outlet_id,
          variant_id: line.variant_id,
          roll_id: origRoll.id,
          roll_code: origRoll.roll_code,
          movement_type: 'sale_return',
          qty_change: returnQty,
          qty_after: nextQty,
          uom: origRoll.uom,
          cost_impact: returnedCost,
          reference: retNumber,
          notes: `Retur Full Roll dari ${order.order_number}: ${b.reason || ''}`,
          created_by_name: auth.user.name
        });
      }
    } else if (returnType === 'remnant_roll') {
      const code = `${order.outlet?.code || 'RSBT'}-RET-${Date.now().toString().slice(-5)}`;
      const { data: newRoll } = await supabaseServer
        .from('fabric_rolls')
        .insert({
          outlet_id: order.outlet_id,
          variant_id: line.variant_id,
          roll_code: code,
          barcode: code,
          dye_lot: line.dye_lot || 'RETUR',
          uom: line.base_uom === 'meter' ? 'meter' : 'yard',
          initial_qty: returnQty,
          remaining_qty: returnQty,
          cost_per_unit: Number(line.cost_per_base_unit || 0),
          status: 'remnant',
          notes: `Potongan Retur ${retNumber} (${order.order_number})`
        })
        .select()
        .single();
      createdRoll = newRoll
        ? { ...newRoll, variant_name: line.product_name, sku: line.sku || '' }
        : null;

      if (newRoll) {
        await supabaseServer.from('stock_movements').insert({
          outlet_id: order.outlet_id,
          variant_id: line.variant_id,
          roll_id: newRoll.id,
          roll_code: newRoll.roll_code,
          movement_type: 'sale_return',
          qty_change: returnQty,
          qty_after: returnQty,
          uom: newRoll.uom,
          cost_impact: returnedCost,
          reference: retNumber,
          notes: `Roll Potongan Retur dari ${order.order_number}`,
          created_by_name: auth.user.name
        });
      }
    } else if (returnType === 'downgrade_bs') {
      const bsKg = round3(Number(b.bs_kg || 0.5));
      const { data: bsVar } = await supabaseServer
        .from('fabric_variants')
        .select('id')
        .eq('tracking_type', 'bulk')
        .limit(1)
        .maybeSingle();
      if (bsVar) {
        const { data: pr } = await supabaseServer
          .from('outlet_variant_prices')
          .select('*')
          .eq('outlet_id', order.outlet_id)
          .eq('variant_id', bsVar.id)
          .maybeSingle();
        const nextKg = round3(Number(pr?.qty_bulk || 0) + bsKg);
        await supabaseServer.from('outlet_variant_prices').upsert(
          {
            outlet_id: order.outlet_id,
            variant_id: bsVar.id,
            bulk_price_kg: Number(pr?.bulk_price_kg || 45000),
            qty_bulk: nextKg,
            avg_cost: Number(pr?.avg_cost || 0),
            updated_at: new Date().toISOString()
          },
          { onConflict: 'outlet_id,variant_id' }
        );
        await supabaseServer.from('stock_movements').insert({
          outlet_id: order.outlet_id,
          variant_id: bsVar.id,
          movement_type: 'sale_return',
          qty_change: bsKg,
          qty_after: nextKg,
          uom: 'kg',
          reference: retNumber,
          notes: `Retur Cacat -> BS (${bsKg} kg) dari ${order.order_number}`,
          created_by_name: auth.user.name
        });
      }
    }

    // Reduce AR due_amount if refund_method === 'reduce_ar'
    if (refundMethod === 'reduce_ar' && Number(order.due_amount || 0) > 0) {
      const nextDue = Math.max(0, round2(Number(order.due_amount) - refundAmount));
      await supabaseServer
        .from('sales_orders')
        .update({
          due_amount: nextDue,
          payment_status: nextDue <= 0 ? 'paid' : order.payment_status,
          updated_at: new Date().toISOString()
        })
        .eq('id', order.id);
    }

    const { data: retRec } = await supabaseServer
      .from('sales_returns')
      .insert({
        return_number: retNumber,
        order_id: order.id,
        outlet_id: order.outlet_id,
        shift_id: openShift?.id || null,
        return_type: returnType,
        refund_method: refundMethod,
        refund_amount: refundAmount,
        items: [{ line_id: line.id, product_name: line.product_name, return_qty: returnQty, uom: line.base_uom, returned_cost: returnedCost }],
        reason: String(b.reason || '').trim(),
        created_by: auth.user.id,
        created_by_name: auth.user.name
      })
      .select()
      .single();

    return NextResponse.json({ success: true, sales_return: retRec, created_roll: createdRoll });
  } catch (err) {
    console.error('[Sales Return POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
