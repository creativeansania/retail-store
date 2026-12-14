'use client';

import { useState, useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { Printer, X, Tag } from 'lucide-react';
import { LABEL_SIZES, getSavedLabelSize, saveLabelSize } from '@/lib/clientUtils';

function SingleBarcodeSticker({ roll, sizeCfg }) {
  const svgRef = useRef(null);

  useEffect(() => {
    if (!svgRef.current || !roll?.barcode) return;
    try {
      JsBarcode(svgRef.current, String(roll.barcode), {
        format: 'CODE128',
        width: sizeCfg.widthMm >= 60 ? 1.6 : 1.2,
        height: sizeCfg.barHeight,
        displayValue: true,
        fontSize: Math.max(8, sizeCfg.fontSize),
        margin: 1
      });
    } catch {
      // ignore invalid barcode chars
    }
  }, [roll, sizeCfg]);

  const title = roll.variant_name || roll.variant?.full_name || roll.roll_code;

  return (
    <div
      className="pos-barcode-sticker"
      style={{
        width: `${sizeCfg.widthMm}mm`,
        height: `${sizeCfg.heightMm}mm`,
        fontSize: `${sizeCfg.fontSize}px`
      }}
    >
      <div style={{ fontWeight: 800, lineHeight: 1.15, width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {title}
      </div>
      <div style={{ fontSize: '0.88em', fontWeight: 600 }}>
        {roll.remaining_qty ?? roll.initial_qty} {roll.uom}
        {roll.dye_lot ? ` · Lot: ${roll.dye_lot}` : ''}
      </div>
      <svg ref={svgRef} style={{ maxWidth: '100%', height: 'auto' }} />
    </div>
  );
}

export default function BarcodeLabelModal({ rolls = [], onClose }) {
  const [sizeId, setSizeId] = useState('50x30');

  useEffect(() => {
    setSizeId(getSavedLabelSize());
  }, []);

  if (!rolls || rolls.length === 0) return null;
  const sizeCfg = LABEL_SIZES.find((s) => s.id === sizeId) || LABEL_SIZES[1];

  return (
    <div className="pos-modal-backdrop" onClick={onClose}>
      <style>{`@media print { @page { size: ${sizeCfg.widthMm}mm ${sizeCfg.heightMm}mm; margin: 0; } }`}</style>

      <div className="pos-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="pos-modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Tag size={17} /> Cetak Label Barcode Roll ({rolls.length} Stiker)
          </span>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        <div className="pos-modal-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#475569' }}>Ukuran Stiker Printer Barcode:</span>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {LABEL_SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`pos-btn pos-btn-sm ${sizeId === s.id ? 'pos-btn-primary' : ''}`}
                  onClick={() => {
                    setSizeId(s.id);
                    saveLabelSize(s.id);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pos-print-stage">
            <div id="pos-print-zone" style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
              {rolls.map((r) => (
                <SingleBarcodeSticker key={r.id || r.roll_code} roll={r} sizeCfg={sizeCfg} />
              ))}
            </div>
          </div>
        </div>

        <div className="pos-modal-footer">
          <button type="button" className="pos-btn" onClick={onClose}>Tutup</button>
          <button type="button" className="pos-btn pos-btn-teal" onClick={() => window.print()}>
            <Printer size={15} /> Cetak {rolls.length} Label ({sizeCfg.label})
          </button>
        </div>
      </div>
    </div>
  );
}
