import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

/**
 * GET /api/cash-transactions/[id]/receipt
 * Fetches receipt_image strictly on-demand when user clicks "Lihat Nota",
 * keeping list & report egress near zero on Supabase Free tier.
 */
export async function GET(req, context) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await context.params;
  const txId = Number(id);
  if (!txId) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });

  const { data, error } = await supabaseServer
    .from('cash_transactions')
    .select('id, outlet_id, funding_source, tx_type, receipt_image')
    .eq('id', txId)
    .single();

  if (error || !data) return NextResponse.json({ error: 'Nota tidak ditemukan.' }, { status: 404 });

  if (
    auth.user.role !== 'super_admin' &&
    (data.outlet_id !== auth.user.outlet_id ||
      data.funding_source === 'main_cash' ||
      data.tx_type === 'main_cash_topup')
  ) {
    return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
  }

  return NextResponse.json({ receipt_image: data.receipt_image || null });
}
