import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round3 } from '@/lib/fabricMath';

/**
 * POST /api/orders/[id]/void
 * Voids a completed sales order:
 * - Restores deducted fabric_rolls remaining_qty (and status) or bulk qty_bulk
 * - Logs reversal stock_movements
 * - Marks sales_orders.status = 'voided' and clears due_amount
 * - Removes associated sales_payments so shift cash & reports exclude the voided order
 */
export async function POST(req, context) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { id } = await context.params;
    const orderId = Number(id);
    const b = await req.json().catch(() => ({}));
    const reason = String(b.reason || 'Dibatalkan / salah input').trim();

    const { data: order } = await supabaseServer
      .from('sales_orders')
      .select('*, lines:sales_order_lines(*)')
      .eq('id', orderId)
      .single();

    if (!order) return NextResponse.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    if (auth.user.role !== 'super_admin' && order.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }
    if (order.status === 'voided') {
      return NextResponse.json({ error: 'Transaksi ini sudah pernah di-void.' }, { status: 400 });
    }

    const movPayloads = [];
    for (const l of order.lines || []) {
      const restoreQty = round3(Number(l.base_qty_deducted || 0));
      if (restoreQty <= 0) continue;

      if (l.roll_id) {
        const { data: roll } = await supabaseServer
          .from('fabric_rolls')
          .select('*')
          .eq('id', l.roll_id)
          .single();
        if (roll) {
          const nextRem = round3(Number(roll.remaining_qty || 0) + restoreQty);
          const nextStatus =
            nextRem >= Number(roll.initial_qty || 0)
              ? 'sealed'
              : nextRem <= 3
              ? 'remnant'
              : 'opened';
          await supabaseServer
            .from('fabric_rolls')
            .update({ remaining_qty: nextRem, status: nextStatus, updated_at: new Date().toISOString() })
            .eq('id', roll.id);

          movPayloads.push({
            outlet_id: order.outlet_id,
            variant_id: l.variant_id,
            roll_id: roll.id,
            roll_code: roll.roll_code,
            movement_type: 'sale_return',
            qty_change: restoreQty,
            qty_after: nextRem,
            uom: roll.uom,
            cost_impact: Number(l.total_cost || 0),
            reference: order.order_number,
            notes: `VOID Nota (${reason})`,
            created_by_name: auth.user.name
          });
        }
      } else {
        const { data: pr } = await supabaseServer
          .from('outlet_variant_prices')
          .select('id, qty_bulk')
          .eq('outlet_id', order.outlet_id)
          .eq('variant_id', l.variant_id)
          .maybeSingle();
        if (pr) {
          const nextBulk = round3(Number(pr.qty_bulk || 0) + restoreQty);
          await supabaseServer
            .from('outlet_variant_prices')
            .update({ qty_bulk: nextBulk, updated_at: new Date().toISOString() })
            .eq('id', pr.id);

          movPayloads.push({
            outlet_id: order.outlet_id,
            variant_id: l.variant_id,
            movement_type: 'sale_return',
            qty_change: restoreQty,
            qty_after: nextBulk,
            uom: l.base_uom || 'kg',
            cost_impact: Number(l.total_cost || 0),
            reference: order.order_number,
            notes: `VOID Nota BS (${reason})`,
            created_by_name: auth.user.name
          });
        }
      }
    }

    if (movPayloads.length > 0) {
      await supabaseServer.from('stock_movements').insert(movPayloads);
    }

    // Remove payments linked to this voided order so shift expected cash & reports stay accurate
    await supabaseServer.from('sales_payments').delete().eq('order_id', order.id);

    const { error: updErr } = await supabaseServer
      .from('sales_orders')
      .update({
        status: 'voided',
        due_amount: 0,
        paid_amount: 0,
        notes: `${order.notes ? order.notes + ' | ' : ''}VOID oleh ${auth.user.name}: ${reason}`,
        updated_at: new Date().toISOString()
      })
      .eq('id', order.id);

    if (updErr) throw new Error(updErr.message);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[Order Void POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
