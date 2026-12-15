import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const search = String(searchParams.get('search') || '').trim();
  const includeStats = searchParams.get('include_stats') === '1';
  const hasPaging = searchParams.has('page') || searchParams.has('page_size');
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const pageSize = Math.min(200, Math.max(1, Number(searchParams.get('page_size') || 20)));

  let query = supabaseServer
    .from('customers')
    .select('*', { count: 'exact' })
    .eq('is_active', true)
    .order('name', { ascending: true });

  if (search) {
    query = query.or(`name.ilike.%${search}%,phone.ilike.%${search}%,code.ilike.%${search}%`);
  }
  if (hasPaging) {
    const from = (page - 1) * pageSize;
    query = query.range(from, from + pageSize - 1);
  }

  const { data, count, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let customers = data || [];
  if (includeStats && customers.length > 0) {
    const ids = customers.map((c) => c.id);
    const { data: ordRows } = await supabaseServer
      .from('sales_orders')
      .select('customer_id, grand_total, due_amount, payment_status, status')
      .in('customer_id', ids)
      .neq('status', 'voided');

    const statsMap = new Map();
    for (const o of ordRows || []) {
      const prev = statsMap.get(o.customer_id) || { order_count: 0, total_spent: 0, open_ar: 0 };
      prev.order_count += 1;
      prev.total_spent += Number(o.grand_total || 0);
      if (o.payment_status === 'unpaid' || o.payment_status === 'partial') {
        prev.open_ar += Number(o.due_amount || 0);
      }
      statsMap.set(o.customer_id, prev);
    }

    customers = customers.map((c) => {
      const st = statsMap.get(c.id) || { order_count: 0, total_spent: 0, open_ar: 0 };
      return {
        ...c,
        order_count: st.order_count,
        total_spent: Math.round(st.total_spent),
        open_ar: Math.round(st.open_ar)
      };
    });
  }

  const total = count ?? customers.length;
  return NextResponse.json({
    customers,
    ...(hasPaging ? { page, page_size: pageSize, total, total_pages: Math.max(1, Math.ceil(total / pageSize)) } : {})
  });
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

export async function PATCH(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const id = Number(b.id);
    if (!id) return NextResponse.json({ error: 'id pelanggan wajib diisi.' }, { status: 400 });

    const updates = {};
    if (b.name !== undefined) updates.name = String(b.name).trim();
    if (b.phone !== undefined) updates.phone = String(b.phone).trim();
    if (b.address !== undefined) updates.address = String(b.address).trim();
    if (b.customer_type !== undefined && ['retail', 'wholesale', 'tailor'].includes(b.customer_type)) {
      updates.customer_type = b.customer_type;
    }
    if (b.credit_limit !== undefined) updates.credit_limit = Number(b.credit_limit || 0);
    if (b.notes !== undefined) updates.notes = String(b.notes).trim();
    if (b.is_active !== undefined) updates.is_active = Boolean(b.is_active);

    const { data, error } = await supabaseServer
      .from('customers')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ success: true, customer: data });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get('id'));
    if (!id) return NextResponse.json({ error: 'id pelanggan wajib diisi.' }, { status: 400 });

    const { count } = await supabaseServer
      .from('sales_orders')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', id);

    if ((count || 0) > 0) {
      await supabaseServer.from('customers').update({ is_active: false }).eq('id', id);
    } else {
      await supabaseServer.from('customers').delete().eq('id', id);
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
