import { NextResponse } from 'next/server';
import { authenticateRequest, invalidateUserCache } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let query = supabaseServer.from('outlets').select('*').order('code', { ascending: true });
  if (auth.user.role !== 'super_admin') {
    query = query.eq('is_active', true);
  }
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ outlets: data || [] });
}

export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    if (!b.code || !b.name) {
      return NextResponse.json({ error: 'Kode dan Nama Toko wajib diisi.' }, { status: 400 });
    }
    const { data, error } = await supabaseServer
      .from('outlets')
      .insert({
        code: String(b.code).trim().toUpperCase(),
        name: String(b.name).trim(),
        address: String(b.address || '').trim(),
        phone: String(b.phone || '').trim(),
        receipt_header: String(b.receipt_header || b.name).trim(),
        receipt_footer: String(b.receipt_footer || 'Terima kasih telah berbelanja!').trim(),
        tax_enabled: Boolean(b.tax_enabled),
        tax_rate: Number(b.tax_rate ?? 11),
        tax_mode: b.tax_mode === 'inclusive' ? 'inclusive' : 'exclusive',
        max_cashier_discount_pct: Number(b.max_cashier_discount_pct ?? 10),
        allow_cashier_price_edit: Boolean(b.allow_cashier_price_edit),
        is_main_warehouse: Boolean(b.is_main_warehouse),
        is_active: b.is_active !== false
      })
      .select()
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    invalidateUserCache();
    return NextResponse.json({ success: true, outlet: data });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req) {
  const auth = await authenticateRequest(req, ['super_admin']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    if (!b.id) return NextResponse.json({ error: 'id toko wajib diisi.' }, { status: 400 });

    const allowed = [
      'code', 'name', 'address', 'phone', 'receipt_header', 'receipt_footer',
      'tax_enabled', 'tax_rate', 'tax_mode',
      'max_cashier_discount_pct', 'allow_cashier_price_edit',
      'is_main_warehouse', 'is_active'
    ];
    const updates = { updated_at: new Date().toISOString() };
    for (const k of allowed) {
      if (b[k] !== undefined) {
        updates[k] = k === 'code' ? String(b[k]).trim().toUpperCase() : b[k];
      }
    }

    const { data, error } = await supabaseServer
      .from('outlets')
      .update(updates)
      .eq('id', Number(b.id))
      .select()
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    invalidateUserCache();
    return NextResponse.json({ success: true, outlet: data });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
