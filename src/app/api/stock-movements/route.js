import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const showCost = canViewCost(auth.user);

  const { data, error } = await supabaseServer
    .from('stock_movements')
    .select('*, variant:fabric_variants(sku, full_name)')
    .eq('outlet_id', outletId)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const movements = (data || []).map((m) => (showCost ? m : { ...m, cost_impact: undefined }));
  return NextResponse.json({ movements });
}
