import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { supabaseServer } from '@/lib/supabaseServer';
import { COOKIE_NAME, signToken } from '@/lib/auth';

export async function POST(req) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      return NextResponse.json({ error: 'Email dan password wajib diisi.' }, { status: 400 });
    }

    const { data: user, error } = await supabaseServer
      .from('users')
      .select('*, outlet:outlets(*)')
      .eq('email', email)
      .single();

    if (error || !user || !user.is_active) {
      return NextResponse.json({ error: 'Email atau password salah.' }, { status: 401 });
    }
    if (user.role !== 'super_admin' && user.outlet && !user.outlet.is_active) {
      return NextResponse.json({ error: 'Toko untuk akun ini sedang dinonaktifkan.' }, { status: 403 });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return NextResponse.json({ error: 'Email atau password salah.' }, { status: 401 });
    }

    await supabaseServer
      .from('users')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', user.id);

    const token = signToken(user);
    const res = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        outlet_id: user.outlet_id,
        outlet: user.outlet
      }
    });

    res.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 14
    });

    return res;
  } catch (err) {
    console.error('[Auth Login]', err);
    return NextResponse.json({ error: 'Terjadi kesalahan server saat login.' }, { status: 500 });
  }
}
