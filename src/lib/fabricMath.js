export const YARD_TO_METER = 0.9144;
export const METER_TO_YARD = 1 / YARD_TO_METER; // ~1.0936133

export function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

export function round3(v) {
  return Math.round((Number(v) || 0) * 1000) / 1000;
}

/**
 * Converts a fabric length between yard and meter.
 * Returns same qty if units match or uom is kg.
 */
export function convertLength(qty, fromUom, toUom) {
  const q = Number(qty || 0);
  if (!q || fromUom === toUom) return round3(q);
  if (fromUom === 'yard' && toUom === 'meter') return round3(q * YARD_TO_METER);
  if (fromUom === 'meter' && toUom === 'yard') return round3(q * METER_TO_YARD);
  return round3(q);
}

/**
 * Computes unit price for a fabric variant in a given outlet, respecting:
 * 1. Explicit Yard or Meter price column if filled (> 0)
 * 2. Automatic proportional conversion (1 Yard = 0.9144 Meter) if only one column is set
 * 3. Tiered pricing: full_roll -> wholesale (if qty >= wholesale_min_qty) -> retail -> bulk (kg)
 */
export function resolveUnitPrice(priceRow, { saleMode = 'retail', soldQty = 1, soldUom = 'yard' } = {}) {
  if (!priceRow) return 0;
  if (soldUom === 'kg' || saleMode === 'bulk') {
    return Number(priceRow.bulk_price_kg || 0);
  }

  const pickByUom = (yardPrice, meterPrice) => {
    const yp = Number(yardPrice || 0);
    const mp = Number(meterPrice || 0);
    if (soldUom === 'meter') {
      if (mp > 0) return mp;
      if (yp > 0) return Math.round(yp * METER_TO_YARD);
      return 0;
    }
    // yard
    if (yp > 0) return yp;
    if (mp > 0) return Math.round(mp * YARD_TO_METER);
    return 0;
  };

  if (saleMode === 'full_roll') {
    const p = pickByUom(priceRow.roll_price_yard, priceRow.roll_price_meter);
    if (p > 0) return p;
  }

  const minWholesale = Number(priceRow.wholesale_min_qty || 0);
  if (saleMode === 'wholesale' || (minWholesale > 0 && Number(soldQty) >= minWholesale)) {
    const p = pickByUom(priceRow.wholesale_price_yard, priceRow.wholesale_price_meter);
    if (p > 0) return p;
  }

  return pickByUom(priceRow.retail_price_yard, priceRow.retail_price_meter);
}

export function generateDocNumber(prefix, outletCode = 'RSBT') {
  const now = new Date(Date.now() + 7 * 3600 * 1000); // WIB
  const ym = now.toISOString().slice(0, 7).replace('-', '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  const code = String(outletCode || 'RSBT').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 8);
  return `${prefix}/${code}/${ym}/${rand}`;
}

export function computeTax(netSubtotal, { taxEnabled = false, taxRate = 11, taxMode = 'exclusive' } = {}) {
  const net = Math.max(0, Math.round(Number(netSubtotal || 0)));
  if (!taxEnabled || Number(taxRate || 0) <= 0) {
    return { taxAmount: 0, grandTotal: net };
  }
  const rate = Number(taxRate) / 100;
  if (taxMode === 'inclusive') {
    const taxAmount = Math.round(net - net / (1 + rate));
    return { taxAmount, grandTotal: net };
  }
  const taxAmount = Math.round(net * rate);
  return { taxAmount, grandTotal: net + taxAmount };
}
