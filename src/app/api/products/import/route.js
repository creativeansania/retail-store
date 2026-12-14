import { NextResponse } from 'next/server';
import { authenticateRequest, canViewCost, resolveOutletId } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabaseServer';

/**
 * POST /api/products/import
 * Bulk Excel import for opening stock (articles, color variants, Yard/Meter prices, and initial rolls or BS kg).
 */
export async function POST(req) {
  const auth = await authenticateRequest(req, ['super_admin', 'store_manager']);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const body = await req.json();
    const outletId = resolveOutletId(auth.user, body.outlet_id);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!outletId || rows.length === 0) {
      return NextResponse.json({ error: 'Outlet dan minimal 1 baris data Excel wajib diisi.' }, { status: 400 });
    }

    const { data: outlet } = await supabaseServer.from('outlets').select('code').eq('id', outletId).single();
    const outletCode = outlet?.code || 'RSBT';
    const allowCost = canViewCost(auth.user);

    let variantsProcessed = 0;
    let rollsCreated = 0;
    const errors = [];

    // Count existing rolls to generate clean sequential codes
    const { count: existingRollCount } = await supabaseServer
      .from('fabric_rolls')
      .select('*', { count: 'exact', head: true })
      .eq('outlet_id', outletId);
    let rollSeq = (existingRollCount || 0) + 1;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        const articleName = String(r.artikel || r.article_name || r.nama_kain || '').trim();
        const colorName = String(r.warna || r.color_name || 'Standar').trim();
        if (!articleName) continue;

        const uomRaw = String(r.satuan || r.uom || 'yard').trim().toLowerCase();
        const trackingType = uomRaw === 'kg' ? 'bulk' : 'roll';
        const baseUom = uomRaw === 'kg' ? 'kg' : uomRaw === 'meter' ? 'meter' : 'yard';
        const category = String(r.kategori || r.category || (trackingType === 'bulk' ? 'BS Kiloan' : 'Kain Roll')).trim();
        const artCode = String(
          r.kode_artikel || articleName.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10)
        ).toUpperCase();

        const { data: art, error: aErr } = await supabaseServer
          .from('fabric_articles')
          .upsert(
            { code: artCode, name: articleName, category, tracking_type: trackingType, base_uom: baseUom },
            { onConflict: 'code' }
          )
          .select()
          .single();
        if (aErr) throw new Error(aErr.message);

        const colorSlug = colorName.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10) || 'STD';
        const sku = String(r.sku || `${art.code}-${colorSlug}`).trim().toUpperCase();
        const fullName = `${art.name} — ${colorName}`;

        const { data: variant, error: vErr } = await supabaseServer
          .from('fabric_variants')
          .upsert(
            {
              article_id: art.id,
              sku,
              barcode: String(r.barcode || sku).trim(),
              color_name: colorName,
              full_name: fullName,
              tracking_type: trackingType,
              base_uom: baseUom,
              is_active: true
            },
            { onConflict: 'sku' }
          )
          .select()
          .single();
        if (vErr) throw new Error(vErr.message);

        const hpp = allowCost ? Number(r.hpp || r.cost || 0) : 0;
        const pricePayload = {
          outlet_id: outletId,
          variant_id: variant.id,
          retail_price_yard: Number(r.harga_ecer_yard || r.retail_price_yard || 0),
          retail_price_meter: Number(r.harga_ecer_meter || r.retail_price_meter || 0),
          wholesale_min_qty: Number(r.min_grosir || r.wholesale_min_qty || 10),
          wholesale_price_yard: Number(r.harga_grosir_yard || r.wholesale_price_yard || 0),
          wholesale_price_meter: Number(r.harga_grosir_meter || r.wholesale_price_meter || 0),
          roll_price_yard: Number(r.harga_roll_yard || r.roll_price_yard || 0),
          roll_price_meter: Number(r.harga_roll_meter || r.roll_price_meter || 0),
          bulk_price_kg: Number(r.harga_kg || r.bulk_price_kg || 0),
          updated_at: new Date().toISOString()
        };
        if (allowCost && hpp > 0) pricePayload.avg_cost = hpp;

        if (trackingType === 'bulk') {
          const initKg = Number(r.stok_awal || r.qty || 0);
          if (initKg > 0) {
            const { data: currPrice } = await supabaseServer
              .from('outlet_variant_prices')
              .select('qty_bulk')
              .eq('outlet_id', outletId)
              .eq('variant_id', variant.id)
              .maybeSingle();
            const nextKg = Number(currPrice?.qty_bulk || 0) + initKg;
            pricePayload.qty_bulk = nextKg;
            await supabaseServer.from('stock_movements').insert({
              outlet_id: outletId,
              variant_id: variant.id,
              movement_type: 'opening_stock',
              qty_change: initKg,
              qty_after: nextKg,
              uom: 'kg',
              reference: 'IMPORT-EXCEL',
              created_by_name: auth.user.name
            });
          }
        }

        await supabaseServer
          .from('outlet_variant_prices')
          .upsert(pricePayload, { onConflict: 'outlet_id,variant_id' });

        // Create initial physical roll(s) if tracking_type === 'roll' and panjang_roll provided
        if (trackingType === 'roll') {
          const rawLengths = String(r.panjang_roll || r.roll_lengths || r.stok_awal || '')
            .split(/[,;\s]+/)
            .map((x) => Number(x.trim()))
            .filter((n) => n > 0);

          const dyeLot = String(r.dye_lot || r.lot || '').trim();
          const customRollCode = rawLengths.length === 1 ? String(r.kode_roll || '').trim().toUpperCase() : '';

          for (const len of rawLengths) {
            const code = customRollCode || `${outletCode}-R${String(rollSeq++).padStart(5, '0')}`;
            const { data: roll, error: rErr } = await supabaseServer
              .from('fabric_rolls')
              .insert({
                outlet_id: outletId,
                variant_id: variant.id,
                roll_code: code,
                barcode: code,
                dye_lot: dyeLot,
                uom: baseUom,
                initial_qty: len,
                remaining_qty: len,
                cost_per_unit: hpp,
                status: 'sealed',
                notes: 'Stok Awal (Import Excel)'
              })
              .select()
              .single();

            if (!rErr && roll) {
              rollsCreated++;
              await supabaseServer.from('stock_movements').insert({
                outlet_id: outletId,
                variant_id: variant.id,
                roll_id: roll.id,
                roll_code: roll.roll_code,
                movement_type: 'opening_stock',
                qty_change: len,
                qty_after: len,
                uom: baseUom,
                reference: 'IMPORT-EXCEL',
                created_by_name: auth.user.name
              });
            }
          }
        }

        variantsProcessed++;
      } catch (rowErr) {
        errors.push(`Baris ${i + 2}: ${rowErr.message}`);
      }
    }

    return NextResponse.json({
      success: true,
      variants_processed: variantsProcessed,
      rolls_created: rollsCreated,
      errors
    });
  } catch (err) {
    console.error('[Products Import]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
