import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { user } = auth;
  let outlets = [];
  if (user.role === 'super_admin') {
    const { data } = await supabaseServer
      .from('outlets')
      .select('*')
      .eq('is_active', true)
      .order('code', { ascending: true });
    outlets = data || [];
  } else if (user.outlet) {
    outlets = [user.outlet];
  }

  return NextResponse.json({ user, outlets });
}
