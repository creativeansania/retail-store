import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { authenticateRequest, invalidateUserCache } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req, ['super_admin']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await supabaseServer
    .from('users')
    .select('id, name, email, role, outlet_id, is_active, last_login_at, created_at, outlet:outlets(id, code, name)')
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ users: data || [] });
}

export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    if (!b.name || !b.email || !b.password || !b.role) {
      return NextResponse.json({ error: 'Nama, email, password, dan role wajib diisi.' }, { status: 400 });
    }
    if (b.role !== 'super_admin' && !b.outlet_id) {
      return NextResponse.json({ error: 'Untuk Kepala Toko / Kasir, wajib memilih tepat 1 toko.' }, { status: 400 });
    }

    const passwordHash = await bcrypt.hash(String(b.password), 10);
    const { data, error } = await supabaseServer
      .from('users')
      .insert({
        name: String(b.name).trim(),
        email: String(b.email).trim().toLowerCase(),
        password_hash: passwordHash,
        role: b.role,
        outlet_id: b.outlet_id ? Number(b.outlet_id) : null,
        is_active: true
      })
      .select('id, name, email, role, outlet_id, is_active')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    invalidateUserCache(Number(b.id));
    return NextResponse.json({ success: true, user: data });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req) {
  const auth = await authenticateRequest(req, ['super_admin']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    if (!b.id) return NextResponse.json({ error: 'id user wajib diisi.' }, { status: 400 });

    const { data: curr } = await supabaseServer.from('users').select('*').eq('id', Number(b.id)).single();
    if (!curr) return NextResponse.json({ error: 'User tidak ditemukan.' }, { status: 404 });

    const nextRole = b.role ?? curr.role;
    const nextOutlet = b.outlet_id !== undefined ? (b.outlet_id ? Number(b.outlet_id) : null) : curr.outlet_id;
    if (nextRole !== 'super_admin' && !nextOutlet) {
      return NextResponse.json({ error: 'Untuk Kepala Toko / Kasir, wajib terikat ke 1 toko.' }, { status: 400 });
    }

    const updates = { updated_at: new Date().toISOString() };
    if (b.name !== undefined) updates.name = String(b.name).trim();
    if (b.role !== undefined) updates.role = b.role;
    if (b.outlet_id !== undefined) updates.outlet_id = nextOutlet;
    if (b.is_active !== undefined) updates.is_active = Boolean(b.is_active);
    if (b.password) {
      updates.password_hash = await bcrypt.hash(String(b.password), 10);
      updates.token_version = (curr.token_version || 0) + 1;
    }

    const { data, error } = await supabaseServer
      .from('users')
      .update(updates)
      .eq('id', Number(b.id))
      .select('id, name, email, role, outlet_id, is_active')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    invalidateUserCache(Number(b.id));
    return NextResponse.json({ success: true, user: data });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
