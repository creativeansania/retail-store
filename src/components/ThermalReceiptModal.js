'use client';

import { useState, useEffect } from 'react';
import { Printer, X, CheckCircle2 } from 'lucide-react';
import {
  formatIDR,
  formatDateTime,
  formatDate,
  getSavedPaperWidth,
  savePaperWidth
} from '@/lib/clientUtils';

const METHOD_LABEL = { cash: 'TUNAI', qris: 'QRIS', transfer: 'TRANSFER', edc: 'EDC' };

export default function ThermalReceiptModal({ order, onClose, closeLabel = 'Transaksi Baru' }) {
  const [paperWidth, setPaperWidth] = useState('80mm');

  useEffect(() => {
    setPaperWidth(getSavedPaperWidth());
  }, []);

  if (!order) return null;

  const outlet = order.outlet || {};
  const lines = order.lines || [];
  const payments = order.payments || [];

  return (
    <div className="pos-modal-backdrop" onClick={onClose}>
      <style>{`@media print { @page { size: ${paperWidth} auto; margin: 0; } }`}</style>

      <div className="pos-modal" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div className="pos-modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <CheckCircle2 size={17} /> Struk — {order.order_number}
          </span>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        <div className="pos-modal-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#475569' }}>Ukuran Kertas Thermal:</span>
            <div style={{ display: 'flex', gap: 6 }}>
              {['58mm', '80mm'].map((w) => (
                <button
                  key={w}
                  type="button"
                  className={`pos-btn pos-btn-sm ${paperWidth === w ? 'pos-btn-primary' : ''}`}
                  onClick={() => {
                    setPaperWidth(w);
                    savePaperWidth(w);
                  }}
                >
                  {w} {w === '58mm' ? '(Kecil)' : '(Standar)'}
                </button>
              ))}
            </div>
          </div>

          <div className="pos-print-stage">
            <div
              id="pos-print-zone"
              className={`pos-thermal-receipt ${paperWidth === '58mm' ? 'receipt-58mm' : 'receipt-80mm'}`}
            >
              <div className="pos-receipt-center">
                <div style={{ fontWeight: 800, fontSize: '1.15em', whiteSpace: 'pre-line' }}>
                  {outlet.receipt_header || outlet.name || 'KSS RETAIL STORE'}
                </div>
                {outlet.address && <div>{outlet.address}</div>}
                {outlet.phone && <div>Telp: {outlet.phone}</div>}
                {order.status === 'voided' && (
                  <div style={{ marginTop: 4, fontWeight: 800, border: '1px solid #000', padding: '2px 4px' }}>
                    *** NOTA DIBATALKAN (VOID) ***
                  </div>
                )}
              </div>

              <hr className="pos-receipt-hr" />
              <div className="pos-receipt-row"><span>No</span><span>{order.order_number}</span></div>
              <div className="pos-receipt-row"><span>Tgl</span><span>{formatDateTime(order.created_at)}</span></div>
              <div className="pos-receipt-row"><span>Kasir</span><span>{order.cashier_name}</span></div>
              <div className="pos-receipt-row"><span>Cust</span><span>{order.customer_name}</span></div>
              <hr className="pos-receipt-hr" />

              {lines.map((l, idx) => (
                <div key={l.id || idx} style={{ marginBottom: 4 }}>
                  <div style={{ fontWeight: 700, wordBreak: 'break-word' }}>{l.product_name}</div>
                  {(l.roll_code || l.dye_lot) && (
                    <div style={{ fontSize: '0.88em' }}>
                      {l.sale_mode === 'full_roll' ? '[FULL ROLL] ' : ''}
                      {l.roll_code}{l.dye_lot ? ` / Lot ${l.dye_lot}` : ''}
                    </div>
                  )}
                  <div className="pos-receipt-row">
                    <span>
                      {l.sold_qty} {l.sold_uom} x {Number(l.unit_price || 0).toLocaleString('id-ID')}
                      {Number(l.discount_pct || 0) > 0 ? ` (-${l.discount_pct}%)` : ''}
                    </span>
                    <span>{Number(l.subtotal || 0).toLocaleString('id-ID')}</span>
                  </div>
                </div>
              ))}

              <hr className="pos-receipt-hr" />
              <div className="pos-receipt-row"><span>Subtotal</span><span>{formatIDR(order.subtotal)}</span></div>
              {Number(order.discount_total || 0) > 0 && (
                <div className="pos-receipt-row"><span>Diskon</span><span>-{formatIDR(order.discount_total)}</span></div>
              )}
              {order.tax_enabled && Number(order.tax_amount || 0) > 0 && (
                <div className="pos-receipt-row">
                  <span>PPN {order.tax_rate}% ({order.tax_mode === 'inclusive' ? 'Incl' : 'Excl'})</span>
                  <span>{formatIDR(order.tax_amount)}</span>
                </div>
              )}
              <div className="pos-receipt-row" style={{ fontWeight: 800, fontSize: '1.15em', marginTop: 3 }}>
                <span>TOTAL</span>
                <span>{formatIDR(order.grand_total)}</span>
              </div>

              <hr className="pos-receipt-hr" />
              {payments.map((p, idx) => (
                <div key={idx} className="pos-receipt-row">
                  <span>{METHOD_LABEL[p.payment_method] || p.payment_method}{p.payment_ref ? ` (${p.payment_ref})` : ''}</span>
                  <span>{formatIDR(p.amount)}</span>
                </div>
              ))}
              {Number(order.change_amount || 0) > 0 && (
                <div className="pos-receipt-row" style={{ fontWeight: 700 }}>
                  <span>Kembalian</span>
                  <span>{formatIDR(order.change_amount)}</span>
                </div>
              )}
              {Number(order.due_amount || 0) > 0 && (
                <>
                  <div className="pos-receipt-row" style={{ fontWeight: 800, marginTop: 3 }}>
                    <span>SISA PIUTANG</span>
                    <span>{formatIDR(order.due_amount)}</span>
                  </div>
                  {order.due_date && (
                    <div className="pos-receipt-row">
                      <span>Jatuh Tempo</span>
                      <span>{formatDate(order.due_date)}</span>
                    </div>
                  )}
                </>
              )}

              <hr className="pos-receipt-hr" />
              <div className="pos-receipt-center" style={{ marginTop: 4 }}>
                {outlet.receipt_footer || 'Terima kasih telah berbelanja!'}
              </div>
            </div>
          </div>
        </div>

        <div className="pos-modal-footer">
          <button type="button" className="pos-btn" onClick={onClose}>{closeLabel}</button>
          <button type="button" className="pos-btn pos-btn-teal" onClick={() => window.print()}>
            <Printer size={15} /> Cetak Struk ({paperWidth})
          </button>
        </div>
      </div>
    </div>
  );
}
