import { NextResponse } from 'next/server';
import { authenticateRequest, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round2 } from '@/lib/fabricMath';

async function computeShiftLiveSummary(shift) {
  const [payRes, cashTxRes, retRes, ordRes] = await Promise.all([
    supabaseServer
      .from('sales_payments')
      .select('payment_method, amount')
      .eq('shift_id', shift.id),
    supabaseServer
      .from('cash_transactions')
      .select('tx_type, funding_source, amount')
      .eq('shift_id', shift.id),
    supabaseServer
      .from('sales_returns')
      .select('refund_method, refund_amount')
      .eq('shift_id', shift.id),
    supabaseServer
      .from('sales_orders')
      .select('grand_total, status')
      .eq('shift_id', shift.id)
      .neq('status', 'voided')
  ]);

  const byMethod = { cash: 0, qris: 0, transfer: 0, edc: 0 };
  for (const p of payRes.data || []) {
    byMethod[p.payment_method] = round2((byMethod[p.payment_method] || 0) + Number(p.amount || 0));
  }

  let drawerExpenses = 0;
  let drawerDeposits = 0;
  for (const tx of cashTxRes.data || []) {
    if (tx.funding_source === 'cash_drawer') {
      if (tx.tx_type === 'expense') drawerExpenses += Number(tx.amount || 0);
      if (tx.tx_type === 'deposit_bank') drawerDeposits += Number(tx.amount || 0);
    }
  }

  let cashRefunds = 0;
  for (const r of retRes.data || []) {
    if (r.refund_method === 'cash') cashRefunds += Number(r.refund_amount || 0);
  }

  const totalSales = round2((ordRes.data || []).reduce((s, o) => s + Number(o.grand_total || 0), 0));
  const expectedCash = round2(
    Number(shift.opening_cash || 0) + byMethod.cash - drawerExpenses - drawerDeposits - cashRefunds
  );

  return {
    order_count: (ordRes.data || []).length,
    total_sales: totalSales,
    by_method: byMethod,
    drawer_expenses: round2(drawerExpenses),
    drawer_deposits: round2(drawerDeposits),
    cash_refunds: round2(cashRefunds),
    expected_cash: expectedCash
  };
}

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  if (!outletId) return NextResponse.json({ activeShift: null, history: [] });

  const { data: activeShift } = await supabaseServer
    .from('shifts')
    .select('*')
    .eq('outlet_id', outletId)
    .eq('status', 'open')
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let liveSummary = null;
  if (activeShift) {
    liveSummary = await computeShiftLiveSummary(activeShift);
  }

  const { data: history } = await supabaseServer
    .from('shifts')
    .select('*')
    .eq('outlet_id', outletId)
    .eq('status', 'closed')
    .order('closed_at', { ascending: false })
    .limit(20);

  return NextResponse.json({
    activeShift: activeShift ? { ...activeShift, liveSummary } : null,
    history: history || []
  });
}

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    if (!outletId) return NextResponse.json({ error: 'Outlet belum dipilih.' }, { status: 400 });

    if (b.action === 'close') {
      const { data: shift } = await supabaseServer
        .from('shifts')
        .select('*')
        .eq('id', Number(b.shift_id))
        .eq('outlet_id', outletId)
        .eq('status', 'open')
        .single();
      if (!shift) return NextResponse.json({ error: 'Shift aktif tidak ditemukan.' }, { status: 404 });

      const summary = await computeShiftLiveSummary(shift);
      const countedCash = round2(Number(b.counted_cash ?? 0));
      const diff = round2(countedCash - summary.expected_cash);

      const { data: closed, error } = await supabaseServer
        .from('shifts')
        .update({
          status: 'closed',
          expected_cash: summary.expected_cash,
          counted_cash: countedCash,
          cash_difference: diff,
          total_sales: summary.total_sales,
          total_orders: summary.order_count,
          notes: String(b.notes || '').trim(),
          closed_at: new Date().toISOString()
        })
        .eq('id', shift.id)
        .select()
        .single();

      if (error) throw new Error(error.message);
      const { data: outletInfo } = await supabaseServer
        .from('outlets')
        .select('id, code, name, address, phone, receipt_header, receipt_footer')
        .eq('id', outletId)
        .single();
      return NextResponse.json({ success: true, shift: closed, summary, outlet: outletInfo || null });
    }

    // Open shift
    const { data: existing } = await supabaseServer
      .from('shifts')
      .select('id')
      .eq('outlet_id', outletId)
      .eq('status', 'open')
      .maybeSingle();
    if (existing) return NextResponse.json({ error: 'Masih ada shift terbuka di toko ini.' }, { status: 409 });

    const openingCash = Math.max(0, round2(Number(b.opening_cash || 0)));
    const { data: created, error } = await supabaseServer
      .from('shifts')
      .insert({
        outlet_id: outletId,
        user_id: auth.user.id,
        user_name: auth.user.name,
        status: 'open',
        opening_cash: openingCash,
        expected_cash: openingCash,
        notes: String(b.notes || '').trim()
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, shift: created });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
