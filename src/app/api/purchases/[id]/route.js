import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

/**
 * GET /api/purchases/[id]
 * Returns full PO detail + lines + payments + physical rolls created by this PO (for barcode reprinting).
 */
export async function GET(req, context) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await context.params;
  const poId = Number(id);
  if (!poId) return NextResponse.json({ error: 'ID PO tidak valid.' }, { status: 400 });

  const [poRes, rollsRes] = await Promise.all([
    supabaseServer
      .from('purchases')
      .select('*, lines:purchase_lines(*), payments:purchase_payments(*)')
      .eq('id', poId)
      .single(),
    supabaseServer
      .from('fabric_rolls')
      .select('id, roll_code, barcode, dye_lot, uom, initial_qty, remaining_qty, status, cost_per_unit, variant:fabric_variants(sku, full_name)')
      .eq('purchase_id', poId)
      .order('id', { ascending: true })
  ]);

  if (poRes.error || !poRes.data) {
    return NextResponse.json({ error: 'Dokumen PO tidak ditemukan.' }, { status: 404 });
  }
  const po = poRes.data;
  if (auth.user.role !== 'super_admin' && po.outlet_id !== auth.user.outlet_id) {
    return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
  }

  const showCost = canViewCost(auth.user);
  const cleanPo = showCost
    ? po
    : {
        ...po,
        total_amount: undefined,
        paid_amount: undefined,
        due_amount: undefined,
        lines: (po.lines || []).map((l) => ({ ...l, cost_per_unit: undefined, subtotal: undefined })),
        payments: []
      };

  const rolls = (rollsRes.data || []).map((r) => ({
    ...r,
    variant_name: r.variant?.full_name || '-',
    sku: r.variant?.sku || '',
    ...(showCost ? {} : { cost_per_unit: undefined })
  }));

  return NextResponse.json({ purchase: cleanPo, rolls, can_view_cost: showCost });
}

/**
 * PATCH /api/purchases/[id]
 * Edits PO metadata (supplier, invoice_ref, due_date, notes) while still pending.
 */
export async function PATCH(req, context) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { id } = await context.params;
    const poId = Number(id);
    const b = await req.json();

    const { data: po } = await supabaseServer.from('purchases').select('*').eq('id', poId).single();
    if (!po) return NextResponse.json({ error: 'PO tidak ditemukan.' }, { status: 404 });
    if (auth.user.role !== 'super_admin' && po.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }
    if (po.receive_status !== 'pending') {
      return NextResponse.json({ error: 'PO yang sudah diterima (sebagian/penuh) tidak dapat diubah.' }, { status: 400 });
    }

    const updates = { updated_at: new Date().toISOString() };
    if (b.supplier_id !== undefined) {
      updates.supplier_id = b.supplier_id ? Number(b.supplier_id) : null;
      if (updates.supplier_id) {
        const { data: sup } = await supabaseServer.from('suppliers').select('name').eq('id', updates.supplier_id).single();
        if (sup?.name) updates.supplier_name = sup.name;
      }
    }
    if (b.invoice_ref !== undefined) updates.invoice_ref = String(b.invoice_ref || '').trim();
    if (b.due_date !== undefined) updates.due_date = b.due_date || null;
    if (b.notes !== undefined) updates.notes = String(b.notes || '').trim();

    const { data: updated, error } = await supabaseServer
      .from('purchases')
      .update(updates)
      .eq('id', poId)
      .select()
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ success: true, purchase: updated });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/**
 * DELETE /api/purchases/[id]
 * Cancels/deletes a pending PO (only allowed before goods enter warehouse).
 */
export async function DELETE(req, context) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { id } = await context.params;
    const poId = Number(id);

    const { data: po } = await supabaseServer.from('purchases').select('*').eq('id', poId).single();
    if (!po) return NextResponse.json({ error: 'PO tidak ditemukan.' }, { status: 404 });
    if (auth.user.role !== 'super_admin' && po.outlet_id !== auth.user.outlet_id) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
    }
    if (po.receive_status !== 'pending') {
      return NextResponse.json(
        { error: 'PO yang sudah masuk gudang (sebagian/penuh) tidak bisa dihapus. Gunakan Retur Supplier di menu Roll.' },
        { status: 400 }
      );
    }

    const { error } = await supabaseServer.from('purchases').delete().eq('id', poId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
