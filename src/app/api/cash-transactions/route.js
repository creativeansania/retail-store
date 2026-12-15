import { NextResponse } from 'next/server';
import { authenticateRequest, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { round2 } from '@/lib/fabricMath';

export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const isSuperAdmin = auth.user.role === 'super_admin';
  const scope = searchParams.get('scope') || 'all'; // 'petty' | 'main' | 'all'
  const search = String(searchParams.get('search') || '').trim();
  const fromDate = String(searchParams.get('from') || '').trim();
  const toDate = String(searchParams.get('to') || '').trim();
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const pageSize = Math.min(200, Math.max(1, Number(searchParams.get('page_size') || 20)));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  if (scope === 'main' && !isSuperAdmin) {
    return NextResponse.json({ error: 'Hanya Super Admin yang dapat melihat Kas Besar.' }, { status: 403 });
  }

  // Exclude base64 receipt_image from list query to protect Supabase 5GB/mo egress!
  let txQuery = supabaseServer
    .from('cash_transactions')
    .select(
      'id, outlet_id, shift_id, tx_type, funding_source, category, amount, description, has_receipt, user_id, user_name, created_at',
      { count: 'exact' }
    )
    .eq('outlet_id', outletId)
    .order('created_at', { ascending: false });

  if (!isSuperAdmin || scope === 'petty') {
    txQuery = txQuery.neq('funding_source', 'main_cash').neq('tx_type', 'main_cash_topup');
  } else if (scope === 'main') {
    txQuery = txQuery.or('funding_source.eq.main_cash,tx_type.eq.main_cash_topup');
  }
  if (search) {
    txQuery = txQuery.or(`category.ilike.%${search}%,description.ilike.%${search}%,user_name.ilike.%${search}%`);
  }
  if (fromDate) {
    txQuery = txQuery.gte('created_at', `${fromDate}T00:00:00+07:00`);
  }
  if (toDate) {
    txQuery = txQuery.lte('created_at', `${toDate}T23:59:59+07:00`);
  }

  const [txRes, outRes] = await Promise.all([
    txQuery.range(from, to),
    supabaseServer
      .from('outlets')
      .select('id, code, name, petty_cash_balance, main_cash_balance')
      .eq('id', outletId)
      .single()
  ]);

  if (txRes.error) return NextResponse.json({ error: txRes.error.message }, { status: 500 });
  const total = txRes.count ?? (txRes.data || []).length;
  return NextResponse.json({
    transactions: txRes.data || [],
    page,
    page_size: pageSize,
    total,
    total_pages: Math.max(1, Math.ceil(total / pageSize)),
    petty_cash_balance: Number(outRes.data?.petty_cash_balance || 0),
    ...(isSuperAdmin ? { main_cash_balance: Number(outRes.data?.main_cash_balance || 0) } : {}),
    can_manage_main_cash: isSuperAdmin
  });
}

export async function POST(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    const amount = round2(Number(b.amount || 0));
    if (!outletId || amount <= 0) {
      return NextResponse.json({ error: 'Outlet dan nominal > 0 wajib diisi.' }, { status: 400 });
    }

    const txType = ['expense', 'deposit_bank', 'petty_topup', 'main_cash_topup'].includes(b.tx_type)
      ? b.tx_type
      : 'expense';
    const fundingSource = ['cash_drawer', 'petty_cash', 'bank', 'main_cash'].includes(b.funding_source)
      ? b.funding_source
      : txType === 'main_cash_topup'
      ? 'main_cash'
      : 'cash_drawer';

    // Kas Besar strictly Super Admin only!
    if ((txType === 'main_cash_topup' || fundingSource === 'main_cash') && auth.user.role !== 'super_admin') {
      return NextResponse.json(
        { error: 'Hanya Super Admin yang dapat mengelola transaksi Kas Besar.' },
        { status: 403 }
      );
    }

    // Cashiers can only record cash_drawer expenses; managers/admins can do deposits & petty top-up
    if (auth.user.role === 'cashier' && (txType !== 'expense' || fundingSource !== 'cash_drawer')) {
      return NextResponse.json(
        { error: 'Kasir hanya dapat mencatat pengeluaran dari Laci Kasir.' },
        { status: 403 }
      );
    }

    // Link open shift if touching cash_drawer
    let shiftId = null;
    if (fundingSource === 'cash_drawer') {
      const { data: openShift } = await supabaseServer
        .from('shifts')
        .select('id')
        .eq('outlet_id', outletId)
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      shiftId = openShift?.id || null;
    }

    const defaultCat =
      txType === 'deposit_bank'
        ? 'Setoran Kas'
        : txType === 'petty_topup'
        ? 'Top-Up Kas Kecil'
        : txType === 'main_cash_topup'
        ? 'Top-Up Kas Besar'
        : fundingSource === 'main_cash'
        ? 'Gaji Karyawan'
        : 'Operasional';

    const receiptImage = b.receipt_image ? String(b.receipt_image) : null;
    if (receiptImage && receiptImage.length > 220_000) {
      return NextResponse.json(
        { error: 'Ukuran foto nota terlalu besar (>200KB). Kompres gambar terlebih dahulu.' },
        { status: 413 }
      );
    }

    const { data: created, error } = await supabaseServer
      .from('cash_transactions')
      .insert({
        outlet_id: outletId,
        shift_id: shiftId,
        tx_type: txType,
        funding_source: fundingSource,
        category: String(b.category || defaultCat).trim(),
        amount,
        description: String(b.description || '').trim(),
        receipt_image: receiptImage,
        user_id: auth.user.id,
        user_name: auth.user.name
      })
      .select('id, outlet_id, shift_id, tx_type, funding_source, category, amount, description, has_receipt, user_id, user_name, created_at')
      .single();

    if (error) throw new Error(error.message);

    // Update outlet petty_cash_balance and/or main_cash_balance automatically
    const touchesPetty = txType === 'petty_topup' || (txType === 'expense' && fundingSource === 'petty_cash');
    const touchesMain =
      txType === 'main_cash_topup' ||
      (txType === 'expense' && fundingSource === 'main_cash') ||
      (txType === 'petty_topup' && fundingSource === 'main_cash');

    if (touchesPetty || touchesMain) {
      const { data: out } = await supabaseServer
        .from('outlets')
        .select('petty_cash_balance, main_cash_balance')
        .eq('id', outletId)
        .single();

      const updates = { updated_at: new Date().toISOString() };
      if (touchesPetty) {
        const currPetty = Number(out?.petty_cash_balance || 0);
        updates.petty_cash_balance = txType === 'petty_topup' ? round2(currPetty + amount) : round2(currPetty - amount);
      }
      if (touchesMain) {
        const currMain = Number(out?.main_cash_balance || 0);
        updates.main_cash_balance =
          txType === 'main_cash_topup' ? round2(currMain + amount) : round2(currMain - amount);
      }

      await supabaseServer.from('outlets').update(updates).eq('id', outletId);
    }

    return NextResponse.json({ success: true, transaction: created });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

function balanceDeltaForTx(tx) {
  const amt = Number(tx.amount || 0);
  let pettyDelta = 0;
  let mainDelta = 0;
  if (tx.tx_type === 'petty_topup') {
    pettyDelta += amt;
    if (tx.funding_source === 'main_cash') mainDelta -= amt;
  } else if (tx.tx_type === 'expense' && tx.funding_source === 'petty_cash') {
    pettyDelta -= amt;
  } else if (tx.tx_type === 'main_cash_topup') {
    mainDelta += amt;
  } else if (tx.tx_type === 'expense' && tx.funding_source === 'main_cash') {
    mainDelta -= amt;
  }
  return { pettyDelta, mainDelta };
}

export async function PATCH(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const id = Number(b.id);
    if (!id) return NextResponse.json({ error: 'id transaksi kas wajib diisi.' }, { status: 400 });

    const { data: curr } = await supabaseServer.from('cash_transactions').select('*').eq('id', id).single();
    if (!curr) return NextResponse.json({ error: 'Transaksi kas tidak ditemukan.' }, { status: 404 });

    const isMainCash = curr.funding_source === 'main_cash' || curr.tx_type === 'main_cash_topup';
    if (isMainCash && auth.user.role !== 'super_admin') {
      return NextResponse.json({ error: 'Hanya Super Admin yang dapat mengubah Kas Besar.' }, { status: 403 });
    }
    if (auth.user.role !== 'super_admin' && curr.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }

    const nextAmount = b.amount !== undefined ? round2(Number(b.amount)) : Number(curr.amount);
    if (nextAmount <= 0) return NextResponse.json({ error: 'Nominal harus lebih dari 0.' }, { status: 400 });

    const updates = {
      amount: nextAmount,
      category: b.category !== undefined ? String(b.category).trim() : curr.category,
      description: b.description !== undefined ? String(b.description).trim() : curr.description
    };

    const { data: updated, error } = await supabaseServer
      .from('cash_transactions')
      .update(updates)
      .eq('id', id)
      .select('id, outlet_id, shift_id, tx_type, funding_source, category, amount, description, has_receipt, user_id, user_name, created_at')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    // Adjust outlet balances by exact delta (newEffect - oldEffect)
    const oldEff = balanceDeltaForTx(curr);
    const newEff = balanceDeltaForTx({ ...curr, amount: nextAmount });
    const dPetty = round2(newEff.pettyDelta - oldEff.pettyDelta);
    const dMain = round2(newEff.mainDelta - oldEff.mainDelta);

    if (dPetty !== 0 || dMain !== 0) {
      const { data: out } = await supabaseServer
        .from('outlets')
        .select('petty_cash_balance, main_cash_balance')
        .eq('id', curr.outlet_id)
        .single();
      await supabaseServer
        .from('outlets')
        .update({
          petty_cash_balance: round2(Number(out?.petty_cash_balance || 0) + dPetty),
          main_cash_balance: round2(Number(out?.main_cash_balance || 0) + dMain),
          updated_at: new Date().toISOString()
        })
        .eq('id', curr.outlet_id);
    }

    return NextResponse.json({ success: true, transaction: updated });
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
    if (!id) return NextResponse.json({ error: 'id transaksi kas wajib diisi.' }, { status: 400 });

    const { data: curr } = await supabaseServer.from('cash_transactions').select('*').eq('id', id).single();
    if (!curr) return NextResponse.json({ error: 'Transaksi kas tidak ditemukan.' }, { status: 404 });

    const isMainCash = curr.funding_source === 'main_cash' || curr.tx_type === 'main_cash_topup';
    if (isMainCash && auth.user.role !== 'super_admin') {
      return NextResponse.json({ error: 'Hanya Super Admin yang dapat menghapus Kas Besar.' }, { status: 403 });
    }
    if (auth.user.role !== 'super_admin' && curr.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }

    const { error } = await supabaseServer.from('cash_transactions').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    // Reverse exact balance effect
    const eff = balanceDeltaForTx(curr);
    if (eff.pettyDelta !== 0 || eff.mainDelta !== 0) {
      const { data: out } = await supabaseServer
        .from('outlets')
        .select('petty_cash_balance, main_cash_balance')
        .eq('id', curr.outlet_id)
        .single();
      await supabaseServer
        .from('outlets')
        .update({
          petty_cash_balance: round2(Number(out?.petty_cash_balance || 0) - eff.pettyDelta),
          main_cash_balance: round2(Number(out?.main_cash_balance || 0) - eff.mainDelta),
          updated_at: new Date().toISOString()
        })
        .eq('id', curr.outlet_id);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
