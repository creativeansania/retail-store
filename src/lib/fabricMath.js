export const YARD_TO_METER = 0.9144;
export const METER_TO_YARD = 1 / YARD_TO_METER; // ~1.0936133

export function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

export function round3(v) {
  return Math.round((Number(v) || 0) * 1000) / 1000;
}

/**
 * Rounds up a Rupiah amount to the nearest Rp 100 (round up 100 perak).
 * Cleans floating-point noise first so exact multiples (e.g. 28500.000000000004) stay 28500.
 */
export function roundUp100(v) {
  const n = Number(v || 0);
  if (n <= 0) return 0;
  const clean = Math.round(n * 100) / 100;
  return Math.ceil(clean / 100) * 100;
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
 * Converts a fabric unit price between yard and meter, rounded up to nearest Rp 100.
 * 1 Yard = 0.9144 Meter => price/meter = price/yard / 0.9144; price/yard = price/meter * 0.9144.
 */
export function convertUnitPrice(price, fromUom, toUom) {
  const p = Number(price || 0);
  if (p <= 0) return 0;
  if (fromUom === toUom) return roundUp100(p);
  if (fromUom === 'yard' && toUom === 'meter') return roundUp100(p * METER_TO_YARD);
  if (fromUom === 'meter' && toUom === 'yard') return roundUp100(p * YARD_TO_METER);
  return roundUp100(p);
}

/**
 * Derives paired yard & meter prices from the base UoM price, automatically converting
 * the companion unit and rounding up to the nearest Rp 100.
 */
export function derivePairedPrices(baseUom, input = {}) {
  const isMeter = baseUom === 'meter';

  const pickPair = (singleVal, yardVal, meterVal) => {
    if (isMeter) {
      const m = roundUp100(singleVal ?? meterVal ?? 0);
      const y = m > 0 ? convertUnitPrice(m, 'meter', 'yard') : roundUp100(yardVal || 0);
      return { yard: y, meter: m };
    }
    const y = roundUp100(singleVal ?? yardVal ?? 0);
    const m = y > 0 ? convertUnitPrice(y, 'yard', 'meter') : roundUp100(meterVal || 0);
    return { yard: y, meter: m };
  };

  const retail = pickPair(input.retail_price, input.retail_price_yard, input.retail_price_meter);
  const wholesale = pickPair(input.wholesale_price, input.wholesale_price_yard, input.wholesale_price_meter);
  const roll = pickPair(input.roll_price, input.roll_price_yard, input.roll_price_meter);

  return {
    retail_price_yard: retail.yard,
    retail_price_meter: retail.meter,
    wholesale_price_yard: wholesale.yard,
    wholesale_price_meter: wholesale.meter,
    roll_price_yard: roll.yard,
    roll_price_meter: roll.meter
  };
}

/**
 * Computes unit price for a fabric variant in a given outlet, respecting:
 * 1. Explicit Yard or Meter price column if filled (> 0)
 * 2. Automatic proportional conversion (1 Yard = 0.9144 Meter) rounded up to Rp 100
 * 3. Tiered pricing: full_roll -> wholesale (if qty >= wholesale_min_qty) -> retail -> bulk (kg)
 */
export function resolveUnitPrice(priceRow, { saleMode = 'retail', soldQty = 1, soldUom = 'yard' } = {}) {
  if (!priceRow) return 0;
  if (soldUom === 'kg' || saleMode === 'bulk') {
    return roundUp100(priceRow.bulk_price_kg || 0);
  }

  const pickByUom = (yardPrice, meterPrice) => {
    const yp = Number(yardPrice || 0);
    const mp = Number(meterPrice || 0);
    if (soldUom === 'meter') {
      if (mp > 0) return roundUp100(mp);
      if (yp > 0) return roundUp100(yp * METER_TO_YARD);
      return 0;
    }
    // yard
    if (yp > 0) return roundUp100(yp);
    if (mp > 0) return roundUp100(mp * YARD_TO_METER);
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

/**
 * Computes line gross, discount, and subtotal with round-up to Rp 100.
 */
export function computeLineTotals(soldQty, unitPrice, discountPct = 0) {
  const grossRaw = Math.max(0, Number(soldQty || 0) * Number(unitPrice || 0));
  const discPct = Math.min(100, Math.max(0, Number(discountPct || 0)));
  const discRaw = grossRaw * (discPct / 100);
  const gross = roundUp100(grossRaw);
  const sub = roundUp100(Math.max(0, grossRaw - discRaw));
  const disc = Math.max(0, gross - sub);
  return { gross, disc, sub };
}

export function generateDocNumber(prefix, outletCode = 'RSBT') {
  const now = new Date(Date.now() + 7 * 3600 * 1000); // WIB
  const ym = now.toISOString().slice(0, 7).replace('-', '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  const code = String(outletCode || 'RSBT').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 8);
  return `${prefix}/${code}/${ym}/${rand}`;
}

export function computeTax(netSubtotal, { taxEnabled = false, taxRate = 11, taxMode = 'exclusive' } = {}) {
  const net = Math.max(0, roundUp100(Number(netSubtotal || 0)));
  if (!taxEnabled || Number(taxRate || 0) <= 0) {
    return { taxAmount: 0, grandTotal: net };
  }
  const rate = Number(taxRate) / 100;
  if (taxMode === 'inclusive') {
    const taxAmount = Math.round(net - net / (1 + rate));
    return { taxAmount, grandTotal: net };
  }
  const grandTotal = roundUp100(net + net * rate);
  const taxAmount = Math.max(0, grandTotal - net);
  return { taxAmount, grandTotal };
}
