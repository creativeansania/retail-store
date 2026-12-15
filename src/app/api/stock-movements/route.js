import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const pageSize = Math.min(200, Math.max(1, Number(searchParams.get('page_size') || 25)));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const showCost = canViewCost(auth.user);

  const { data, count, error } = await supabaseServer
    .from('stock_movements')
    .select('*, variant:fabric_variants(sku, full_name)', { count: 'exact' })
    .eq('outlet_id', outletId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const total = count ?? (data || []).length;
  const movements = (data || []).map((m) => (showCost ? m : { ...m, cost_impact: undefined }));
  return NextResponse.json({
    movements,
    page,
    page_size: pageSize,
    total,
    total_pages: Math.max(1, Math.ceil(total / pageSize))
  });
}
