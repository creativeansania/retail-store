import { supabaseServer } from './supabaseServer.js';
import { convertLength, round2, round3 } from './fabricMath.js';

/**
 * Returns total current active stock quantity (in variant's baseUom) for an outlet & variant.
 * Call BEFORE inserting incoming rolls / updating qty_bulk so weighted average HPP is exact.
 */
export async function getActiveVariantStockQty(
  outletId,
  variantId,
  { trackingType = 'roll', baseUom = 'yard' } = {}
) {
  if (trackingType === 'bulk') {
    const { data: pr } = await supabaseServer
      .from('outlet_variant_prices')
      .select('qty_bulk')
      .eq('outlet_id', outletId)
      .eq('variant_id', variantId)
      .maybeSingle();
    return round3(Number(pr?.qty_bulk || 0));
  }

  const { data: rolls } = await supabaseServer
    .from('fabric_rolls')
    .select('remaining_qty, uom')
    .eq('outlet_id', outletId)
    .eq('variant_id', variantId)
    .in('status', ['sealed', 'opened', 'remnant'])
    .gt('remaining_qty', 0);

  let total = 0;
  for (const r of rolls || []) {
    total += convertLength(Number(r.remaining_qty || 0), r.uom, baseUom);
  }
  return round3(total);
}

/**
 * Weighted Moving Average HPP:
 *   newAvg = (prevQty * prevAvg + incomingQty * incomingUnitCost) / (prevQty + incomingQty)
 */
export function computeWeightedAverageCost(prevQty, prevAvg, incomingQty, incomingUnitCost) {
  const pq = Math.max(0, Number(prevQty || 0));
  const pa = Math.max(0, Number(prevAvg || 0));
  const iq = Math.max(0, Number(incomingQty || 0));
  const ic = Math.max(0, Number(incomingUnitCost || 0));

  if (iq <= 0 || ic <= 0) return round2(pa);
  if (pq <= 0 || pa <= 0) return round2(ic);
  return round2((pq * pa + iq * ic) / (pq + iq));
}
