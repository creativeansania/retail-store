import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';
import { derivePairedPrices, round3, roundUp100 } from '@/lib/fabricMath';

/**
 * GET /api/products?outlet_id=1&in_stock_only=0
 * Returns fabric variants enriched with article info, outlet pricing (Yard & Meter),
 * active rolls list, and total available qty. Strips HPP/cost for non-super_admin!
 */
export async function GET(req) {
  const auth = await authenticateRequest(req);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(req.url);
  const outletId = resolveOutletId(auth.user, searchParams.get('outlet_id'));
  const inStockOnly = searchParams.get('in_stock_only') === '1';
  const includeAllOutlets = searchParams.get('include_all_outlets') === '1' && auth.user.role === 'super_admin';
  const showCost = canViewCost(auth.user);

  const priceCols =
    'outlet_id, variant_id, retail_price_yard, retail_price_meter, wholesale_min_qty, wholesale_price_yard, wholesale_price_meter, roll_price_yard, roll_price_meter, bulk_price_kg, qty_bulk, avg_cost';
  const rollCols = showCost
    ? 'id, variant_id, roll_code, barcode, dye_lot, uom, initial_qty, remaining_qty, status, cost_per_unit'
    : 'id, variant_id, roll_code, barcode, dye_lot, uom, initial_qty, remaining_qty, status';

  const [varRes, priceRes, allPricesRes, rollRes] = await Promise.all([
    supabaseServer
      .from('fabric_variants')
      .select('id, article_id, sku, barcode, color_name, full_name, tracking_type, base_uom, article:fabric_articles(id, code, name, category)')
      .eq('is_active', true)
      .order('full_name'),
    outletId
      ? supabaseServer.from('outlet_variant_prices').select(priceCols).eq('outlet_id', outletId)
      : Promise.resolve({ data: [] }),
    includeAllOutlets
      ? supabaseServer.from('outlet_variant_prices').select(priceCols)
      : Promise.resolve({ data: [] }),
    outletId
      ? supabaseServer
          .from('fabric_rolls')
          .select(rollCols)
          .eq('outlet_id', outletId)
          .in('status', ['sealed', 'opened', 'remnant'])
          .gt('remaining_qty', 0)
          .order('status', { ascending: false })
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] })
  ]);

  if (varRes.error) return NextResponse.json({ error: varRes.error.message }, { status: 500 });

  const priceMap = new Map((priceRes.data || []).map((p) => [p.variant_id, p]));
  const allPricesByVariant = new Map();
  if (includeAllOutlets) {
    for (const p of allPricesRes.data || []) {
      if (!allPricesByVariant.has(p.variant_id)) allPricesByVariant.set(p.variant_id, {});
      allPricesByVariant.get(p.variant_id)[p.outlet_id] = {
        outlet_id: p.outlet_id,
        retail_price_yard: Number(p.retail_price_yard || 0),
        retail_price_meter: Number(p.retail_price_meter || 0),
        wholesale_min_qty: Number(p.wholesale_min_qty || 10),
        wholesale_price_yard: Number(p.wholesale_price_yard || 0),
        wholesale_price_meter: Number(p.wholesale_price_meter || 0),
        roll_price_yard: Number(p.roll_price_yard || 0),
        roll_price_meter: Number(p.roll_price_meter || 0),
        bulk_price_kg: Number(p.bulk_price_kg || 0),
        qty_bulk: Number(p.qty_bulk || 0),
        avg_cost: Number(p.avg_cost || 0)
      };
    }
  }
  const rollsByVariant = new Map();
  for (const r of rollRes.data || []) {
    const cleanRoll = showCost ? r : { ...r, cost_per_unit: undefined };
    if (!rollsByVariant.has(r.variant_id)) rollsByVariant.set(r.variant_id, []);
    rollsByVariant.get(r.variant_id).push(cleanRoll);
  }

  let items = (varRes.data || []).map((v) => {
    const pr = priceMap.get(v.id) || null;
    const rolls = rollsByVariant.get(v.id) || [];
    const totalRollQty = round3(rolls.reduce((s, r) => s + Number(r.remaining_qty || 0), 0));
    const availableQty = v.tracking_type === 'bulk' ? round3(Number(pr?.qty_bulk || 0)) : totalRollQty;

    return {
      ...v,
      category: v.article?.category || 'Kain Roll',
      article_name: v.article?.name || '',
      article_code: v.article?.code || '',
      pricing: pr
        ? {
            retail_price_yard: Number(pr.retail_price_yard || 0),
            retail_price_meter: Number(pr.retail_price_meter || 0),
            wholesale_min_qty: Number(pr.wholesale_min_qty || 10),
            wholesale_price_yard: Number(pr.wholesale_price_yard || 0),
            wholesale_price_meter: Number(pr.wholesale_price_meter || 0),
            roll_price_yard: Number(pr.roll_price_yard || 0),
            roll_price_meter: Number(pr.roll_price_meter || 0),
            bulk_price_kg: Number(pr.bulk_price_kg || 0),
            qty_bulk: Number(pr.qty_bulk || 0),
            ...(showCost ? { avg_cost: Number(pr.avg_cost || 0) } : {})
          }
        : {
            retail_price_yard: 0,
            retail_price_meter: 0,
            wholesale_min_qty: 10,
            wholesale_price_yard: 0,
            wholesale_price_meter: 0,
            roll_price_yard: 0,
            roll_price_meter: 0,
            bulk_price_kg: 0,
            qty_bulk: 0,
            ...(showCost ? { avg_cost: 0 } : {})
          },
      rolls,
      roll_count: rolls.length,
      available_qty: availableQty,
      ...(includeAllOutlets ? { outlet_prices: allPricesByVariant.get(v.id) || {} } : {})
    };
  });

  if (inStockOnly) {
    items = items.filter((i) => i.available_qty > 0);
  }

  return NextResponse.json({
    items,
    can_view_cost: showCost
  });
}

/**
 * POST /api/products
 * Creates a Fabric Article + 1 or MANY Color Variants at once (comma/newline separated colors!)
 * with shared Yard & Meter pricing for the active outlet.
 */
export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    if (!outletId) return NextResponse.json({ error: 'Outlet belum dipilih.' }, { status: 400 });

    const articleName = String(b.article_name || '').trim();
    if (!articleName) return NextResponse.json({ error: 'Nama Artikel Kain wajib diisi.' }, { status: 400 });

    const trackingType = b.tracking_type === 'bulk' ? 'bulk' : 'roll';
    const baseUom = trackingType === 'bulk' ? 'kg' : (b.base_uom === 'meter' ? 'meter' : 'yard');
    const category = String(b.category || (trackingType === 'bulk' ? 'BS Kiloan' : 'Kain Roll')).trim();
    const artCode = String(
      b.article_code ||
        articleName
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase()
          .slice(0, 8) + '-' + Date.now().toString().slice(-3)
    )
      .trim()
      .toUpperCase();

    // Upsert or reuse existing article if article_id passed
    let article;
    if (b.article_id) {
      const { data } = await supabaseServer.from('fabric_articles').select('*').eq('id', Number(b.article_id)).single();
      article = data;
    }
    if (!article) {
      const { data, error } = await supabaseServer
        .from('fabric_articles')
        .upsert(
          {
            code: artCode,
            name: articleName,
            category,
            tracking_type: trackingType,
            base_uom: baseUom,
            description: String(b.description || '').trim()
          },
          { onConflict: 'code' }
        )
        .select()
        .single();
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      article = data;
    }

    // Parse 1 or many colors separated by comma or newline
    const rawColors = Array.isArray(b.colors)
      ? b.colors
      : String(b.colors || b.color_name || 'Standar')
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean);
    const colors = rawColors.length > 0 ? rawColors : ['Standar'];

    // Batch-upsert variants & prices in 2 queries (safe for 50+ colors under Vercel Free 10s limit!)
    const seenSkus = new Set();
    const variantPayloads = [];
    for (const color of colors) {
      const colorSlug = color.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10) || 'CLR';
      const sku =
        colors.length === 1 && b.sku
          ? String(b.sku).trim().toUpperCase()
          : `${article.code}-${colorSlug}`;
      if (seenSkus.has(sku)) continue;
      seenSkus.add(sku);
      const barcode = colors.length === 1 && b.barcode ? String(b.barcode).trim() : sku;
      variantPayloads.push({
        article_id: article.id,
        sku,
        barcode,
        color_name: color,
        full_name: `${article.name} — ${color}`,
        tracking_type: article.tracking_type,
        base_uom: article.base_uom,
        is_active: true
      });
    }

    const { data: createdVariants, error: vErr } = await supabaseServer
      .from('fabric_variants')
      .upsert(variantPayloads, { onConflict: 'sku' })
      .select();
    if (vErr) throw new Error(`Gagal simpan warna: ${vErr.message}`);

    const paired = article.tracking_type === 'bulk'
      ? {
          retail_price_yard: 0,
          retail_price_meter: 0,
          wholesale_price_yard: 0,
          wholesale_price_meter: 0,
          roll_price_yard: 0,
          roll_price_meter: 0
        }
      : derivePairedPrices(article.base_uom, b);

    const nowIso = new Date().toISOString();
    const pricePayloads = (createdVariants || []).map((variant) => ({
      outlet_id: outletId,
      variant_id: variant.id,
      ...paired,
      wholesale_min_qty: Number(b.wholesale_min_qty || 10),
      bulk_price_kg: roundUp100(b.bulk_price_kg || 0),
      ...(canViewCost(auth.user) && b.avg_cost !== undefined ? { avg_cost: Number(b.avg_cost || 0) } : {}),
      updated_at: nowIso
    }));

    if (pricePayloads.length > 0) {
      await supabaseServer
        .from('outlet_variant_prices')
        .upsert(pricePayloads, { onConflict: 'outlet_id,variant_id' });
    }

    return NextResponse.json({ success: true, article, variants: createdVariants || [] });
  } catch (err) {
    console.error('[Products POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/**
 * PATCH /api/products — Update variant name/barcode/pricing for outlet
 */
export async function PATCH(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const b = await req.json();
    const outletId = resolveOutletId(auth.user, b.outlet_id);
    if (!b.variant_id || (!outletId && !Array.isArray(b.outlet_prices))) {
      return NextResponse.json({ error: 'variant_id dan outlet_id wajib diisi.' }, { status: 400 });
    }

    const { data: variantRow } = await supabaseServer
      .from('fabric_variants')
      .select('id, tracking_type, base_uom')
      .eq('id', Number(b.variant_id))
      .single();
    const trackingType = variantRow?.tracking_type || b.tracking_type || 'roll';
    const baseUom = variantRow?.base_uom || b.base_uom || 'yard';

    const vUpdates = { updated_at: new Date().toISOString() };
    if (b.color_name !== undefined) vUpdates.color_name = String(b.color_name).trim();
    if (b.full_name !== undefined) vUpdates.full_name = String(b.full_name).trim();
    if (b.barcode !== undefined) vUpdates.barcode = String(b.barcode).trim();
    if (b.is_active !== undefined) vUpdates.is_active = Boolean(b.is_active);
    if (Object.keys(vUpdates).length > 1) {
      await supabaseServer.from('fabric_variants').update(vUpdates).eq('id', Number(b.variant_id));
    }

    const buildPriceRow = (targetOutletId, src) => {
      const paired = trackingType === 'bulk'
        ? {
            retail_price_yard: 0,
            retail_price_meter: 0,
            wholesale_price_yard: 0,
            wholesale_price_meter: 0,
            roll_price_yard: 0,
            roll_price_meter: 0
          }
        : derivePairedPrices(baseUom, src);

      const row = {
        outlet_id: Number(targetOutletId),
        variant_id: Number(b.variant_id),
        ...paired,
        wholesale_min_qty: Number(src.wholesale_min_qty || 10),
        bulk_price_kg: roundUp100(src.bulk_price_kg || 0),
        updated_at: new Date().toISOString()
      };
      if (canViewCost(auth.user) && src.avg_cost !== undefined) {
        row.avg_cost = Number(src.avg_cost || 0);
      }
      return row;
    };

    // Super admin can save prices for multiple outlets in one call (different prices per store!)
    if (auth.user.role === 'super_admin' && Array.isArray(b.outlet_prices) && b.outlet_prices.length > 0) {
      const payloads = b.outlet_prices
        .filter((op) => Number(op.outlet_id) > 0)
        .map((op) => buildPriceRow(op.outlet_id, op));
      if (payloads.length > 0) {
        const { error } = await supabaseServer
          .from('outlet_variant_prices')
          .upsert(payloads, { onConflict: 'outlet_id,variant_id' });
        if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true });
    }

    const pUpdates = buildPriceRow(outletId, b);

    const { error } = await supabaseServer
      .from('outlet_variant_prices')
      .upsert(pUpdates, { onConflict: 'outlet_id,variant_id' });

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/**
 * DELETE /api/products?variant_id=123
 * Soft-deactivates (or deletes if unused) a fabric variant so historical orders/POs stay intact.
 */
export async function DELETE(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { searchParams } = new URL(req.url);
    const variantId = Number(searchParams.get('variant_id'));
    if (!variantId) return NextResponse.json({ error: 'variant_id wajib diisi.' }, { status: 400 });

    const [rollCheck, orderCheck, poCheck] = await Promise.all([
      supabaseServer.from('fabric_rolls').select('id', { count: 'exact', head: true }).eq('variant_id', variantId),
      supabaseServer.from('sales_order_lines').select('id', { count: 'exact', head: true }).eq('variant_id', variantId),
      supabaseServer.from('purchase_lines').select('id', { count: 'exact', head: true }).eq('variant_id', variantId)
    ]);

    const hasRefs = (rollCheck.count || 0) + (orderCheck.count || 0) + (poCheck.count || 0) > 0;
    if (hasRefs) {
      const { error } = await supabaseServer
        .from('fabric_variants')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', variantId);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    } else {
      const { error } = await supabaseServer.from('fabric_variants').delete().eq('id', variantId);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, soft_deleted: hasRefs });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
