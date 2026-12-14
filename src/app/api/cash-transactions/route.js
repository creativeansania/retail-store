import { NextResponse } from 'next/server';
import { authenticateRequest, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round2 } from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));

  const [txRes, outRes] = await Promise.all([
    supabaseServer
      .from('cash_transactions')
      .select('*')
      .eq('outlet_id', outletId)
      .order('created_at', { ascending: false })
      .limit(150),
    supabaseServer.from('outlets').select('id, code, name, petty_cash_balance').eq('id', outletId).single()
  ]);

  if (txRes.error) return NextResponse.json({ error: txRes.error.message }, { status: 500 });
  return NextResponse.json({
    transactions: txRes.data || [],
    petty_cash_balance: Number(outRes.data?.petty_cash_balance || 0)
  });
}

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    const amount = round2(Number(b.amount || 0));
    if (!outletId || amount <= 0) {
      return NextResponse.json({ error: 'Outlet dan nominal > 0 wajib diisi.' }, { status: 400 });
    }

    const txType = ['expense', 'deposit_bank', 'petty_topup'].includes(b.tx_type) ? b.tx_type : 'expense';
    const fundingSource = ['cash_drawer', 'petty_cash', 'bank'].includes(b.funding_source)
      ? b.funding_source
      : 'cash_drawer';

    // Cashiers can only record cash_drawer expenses; managers/admins can do deposits & petty top-up
    if (auth.user.role === 'cashier' && (txType !== 'expense' || fundingSource !== 'cash_drawer')) {
      return NextResponse.json(
        { error: 'Kasir hanya dapat mencatat pengeluaran dari Laci Kasir.' },
        { status: 403 }
      );
    }

    // Link open shift if touching cash_drawer
    let shiftId = null;
    if (fundingSource === 'cash_drawer') {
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

    const { data: created, error } = await supabaseServer
      .from('cash_transactions')
      .insert({
        outlet_id: outletId,
        shift_id: shiftId,
        tx_type: txType,
        funding_source: fundingSource,
        category: String(b.category || (txType === 'deposit_bank' ? 'Setoran Kas' : txType === 'petty_topup' ? 'Top-Up Kas Kecil' : 'Operasional')).trim(),
        amount,
        description: String(b.description || '').trim(),
        receipt_image: b.receipt_image || null,
        user_id: auth.user.id,
        user_name: auth.user.name
      })
      .select()
      .single();

    if (error) throw new Error(error.message);

    // Update outlet petty_cash_balance automatically
    if (txType === 'petty_topup' || (txType === 'expense' && fundingSource === 'petty_cash')) {
      const { data: out } = await supabaseServer.from('outlets').select('petty_cash_balance').eq('id', outletId).single();
      const currBal = Number(out?.petty_cash_balance || 0);
      const nextBal = txType === 'petty_topup' ? round2(currBal + amount) : round2(currBal - amount);
      await supabaseServer
        .from('outlets')
        .update({ petty_cash_balance: nextBal, updated_at: new Date().toISOString() })
        .eq('id', outletId);
    }

    return NextResponse.json({ success: true, transaction: created });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
