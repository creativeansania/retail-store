import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await supabaseServer
    .from('customers')
    .select('*')
    .eq('is_active', true)
    .order('name', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ customers: data || [] });
}

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    if (!b.name) return NextResponse.json({ error: 'Nama pelanggan wajib diisi.' }, { status: 400 });
    const code = String(b.code || `CUST-${Date.now().toString().slice(-5)}`).trim().toUpperCase();
    const { data, error } = await supabaseServer
      .from('customers')
      .insert({
        code,
        name: String(b.name).trim(),
        phone: String(b.phone || '').trim(),
        address: String(b.address || '').trim(),
        customer_type: ['retail', 'wholesale', 'tailor'].includes(b.customer_type) ? b.customer_type : 'retail',
        credit_limit: Number(b.credit_limit || 0),
        notes: String(b.notes || '').trim(),
        is_active: true
      })
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ success: true, customer: data });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
