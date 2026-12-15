import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round2 } from '@/lib/fabricMath';

/**
 * POST /api/orders/[id]/payments
 * Records customer AR installment / settlement payment on a partial/unpaid order.
 */
export async function POST(req, context) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { id } = await context.params;
    const orderId = Number(id);
    const b = await req.json();
    const amount = round2(Number(b.amount || 0));
    if (amount <= 0) return NextResponse.json({ error: 'Nominal bayar harus lebih dari 0.' }, { status: 400 });

    const { data: order } = await supabaseServer.from('sales_orders').select('*').eq('id', orderId).single();
    if (!order) return NextResponse.json({ error: 'Order tidak ditemukan.' }, { status: 404 });
    if (auth.user.role !== 'super_admin' && order.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }
    if (order.status === 'voided') {
      return NextResponse.json({ error: 'Nota sudah di-void dan tidak dapat dibayar.' }, { status: 400 });
    }
    if (Number(order.due_amount || 0) <= 0) {
      return NextResponse.json({ error: 'Nota ini sudah lunas.' }, { status: 400 });
    }

    const { data: openShift } = await supabaseServer
      .from('shifts')
      .select('id')
      .eq('outlet_id', order.outlet_id)
      .eq('status', 'open')
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const payApplied = Math.min(Number(order.due_amount || 0), amount);
    const nextPaid = round2(Number(order.paid_amount || 0) + payApplied);
    const nextDue = Math.max(0, round2(Number(order.grand_total || 0) - nextPaid));
    const nextStatus = nextDue <= 0 ? 'paid' : 'partial';

    await supabaseServer.from('sales_payments').insert({
      order_id: order.id,
      outlet_id: order.outlet_id,
      shift_id: openShift?.id || null,
      payment_method: ['cash', 'qris', 'transfer', 'edc'].includes(b.payment_method) ? b.payment_method : 'cash',
      amount: payApplied,
      payment_ref: String(b.payment_ref || '').trim(),
      is_installment: true,
      received_by: auth.user.id,
      received_by_name: auth.user.name
    });

    const { data: updated } = await supabaseServer
      .from('sales_orders')
      .update({
        paid_amount: nextPaid,
        due_amount: nextDue,
        payment_status: nextStatus,
        updated_at: new Date().toISOString()
      })
      .eq('id', order.id)
      .select()
      .single();

    return NextResponse.json({ success: true, order: updated, change: round2(amount - payApplied) });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
