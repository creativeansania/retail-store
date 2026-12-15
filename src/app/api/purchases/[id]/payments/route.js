import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round2 } from '@/lib/fabricMath';

export async function POST(req, context) {
  const auth = await authenticateRequest(req, ['super_admin']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { id } = await context.params;
    const poId = Number(id);
    const b = await req.json();
    const amount = round2(Number(b.amount || 0));
    if (amount <= 0) return NextResponse.json({ error: 'Nominal bayar harus lebih dari 0.' }, { status: 400 });

    const { data: po, error } = await supabaseServer.from('purchases').select('*').eq('id', poId).single();
    if (error || !po) return NextResponse.json({ error: 'Dokumen pembelian tidak ditemukan.' }, { status: 404 });
    if (Number(po.due_amount || 0) <= 0) {
      return NextResponse.json({ error: 'Hutang PO ini sudah lunas.' }, { status: 400 });
    }

    const payApplied = Math.min(Number(po.due_amount || 0), amount);
    const nextPaid = round2(Number(po.paid_amount || 0) + payApplied);
    const nextDue = Math.max(0, round2(Number(po.total_amount || 0) - nextPaid));
    const nextStatus = nextDue <= 0 ? 'paid' : 'partial';

    await supabaseServer.from('purchase_payments').insert({
      purchase_id: po.id,
      outlet_id: po.outlet_id,
      amount: payApplied,
      payment_method: ['cash', 'transfer', 'qris', 'edc'].includes(b.payment_method) ? b.payment_method : 'transfer',
      payment_ref: String(b.payment_ref || '').trim(),
      notes: String(b.notes || 'Pelunasan / Cicilan Hutang Supplier').trim(),
      paid_by: auth.user.id,
      paid_by_name: auth.user.name
    });

    const { data: updated } = await supabaseServer
      .from('purchases')
      .update({
        paid_amount: nextPaid,
        due_amount: nextDue,
        payment_status: nextStatus,
        updated_at: new Date().toISOString()
      })
      .eq('id', po.id)
      .select()
      .single();

    return NextResponse.json({ success: true, purchase: updated });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
