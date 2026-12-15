import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await supabaseServer
    .from('suppliers')
    .select('*')
    .eq('is_active', true)
    .order('name', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ suppliers: data || [] });
}

export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    if (!b.name) return NextResponse.json({ error: 'Nama supplier wajib diisi.' }, { status: 400 });
    const code = String(b.code || `SUP-${Date.now().toString().slice(-5)}`).trim().toUpperCase();
    const { data, error } = await supabaseServer
      .from('suppliers')
      .insert({
        code,
        name: String(b.name).trim(),
        phone: String(b.phone || '').trim(),
        address: String(b.address || '').trim(),
        notes: String(b.notes || '').trim(),
        is_active: true
      })
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ success: true, supplier: data });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    if (!b.id) return NextResponse.json({ error: 'id supplier wajib diisi.' }, { status: 400 });
    const updates = {};
    for (const k of ['code', 'name', 'phone', 'address', 'notes', 'is_active']) {
      if (b[k] !== undefined) updates[k] = b[k];
    }
    const { data, error } = await supabaseServer
      .from('suppliers')
      .update(updates)
      .eq('id', Number(b.id))
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ success: true, supplier: data });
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
    if (!id) return NextResponse.json({ error: 'id supplier wajib diisi.' }, { status: 400 });

    const { count } = await supabaseServer
      .from('purchases')
      .select('id', { count: 'exact', head: true })
      .eq('supplier_id', id);

    if ((count || 0) > 0) {
      await supabaseServer.from('suppliers').update({ is_active: false }).eq('id', id);
    } else {
      await supabaseServer.from('suppliers').delete().eq('id', id);
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
