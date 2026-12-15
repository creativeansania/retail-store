'use client';

import { useState, useEffect } from 'react';
import { Printer, X, CheckCircle2, MessageCircle, FileText } from 'lucide-react';
import {
  formatIDR,
  formatDateTime,
  formatDate,
  getSavedPaperWidth,
  savePaperWidth
} from '@/lib/clientUtils';

const METHOD_LABEL = { cash: 'TUNAI', qris: 'QRIS', transfer: 'TRANSFER', edc: 'EDC' };

function normalizeWaPhone(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('62')) return digits;
  return '62' + digits;
}

function buildWhatsAppText(order) {
  const outlet = order.outlet || {};
  const lines = order.lines || [];
  const payments = order.payments || [];
  const parts = [
    `*${outlet.name || 'KSS RETAIL STORE'}*`,
    outlet.address ? outlet.address : null,
    order.status === 'voided' ? '⚠️ *NOTA DIBATALKAN (VOID)*' : null,
    '--------------------------------',
    `No. Nota: *${order.order_number}*`,
    `Tanggal: ${formatDateTime(order.created_at)}`,
    `Pelanggan: ${order.customer_name || 'Walk-in Customer'}`,
    `Kasir: ${order.cashier_name || '-'}`,
    '--------------------------------',
    ...lines.map((l) => {
      const modeTag = l.sale_mode === 'full_roll' ? '[FULL ROLL] ' : '';
      const rollInfo = l.roll_code ? ` (${l.roll_code}${l.dye_lot ? ` / Lot ${l.dye_lot}` : ''})` : '';
      const discInfo = Number(l.discount_pct || 0) > 0 ? ` -${l.discount_pct}%` : '';
      return `• ${modeTag}${l.product_name}${rollInfo}\n  ${l.sold_qty} ${l.sold_uom} × ${formatIDR(l.unit_price)}${discInfo} = *${formatIDR(l.subtotal)}*`;
    }),
    '--------------------------------',
    `Subtotal: ${formatIDR(order.subtotal)}`,
    Number(order.discount_total || 0) > 0 ? `Diskon: -${formatIDR(order.discount_total)}` : null,
    order.tax_enabled && Number(order.tax_amount || 0) > 0 ? `PPN ${order.tax_rate}%: ${formatIDR(order.tax_amount)}` : null,
    `*GRAND TOTAL: ${formatIDR(order.grand_total)}*`,
    ...payments.map((p) => `Bayar (${METHOD_LABEL[p.payment_method] || p.payment_method}): ${formatIDR(p.amount)}`),
    Number(order.change_amount || 0) > 0 ? `Kembalian: ${formatIDR(order.change_amount)}` : null,
    Number(order.due_amount || 0) > 0 ? `*SISA PIUTANG: ${formatIDR(order.due_amount)}*${order.due_date ? ` (Tempo: ${formatDate(order.due_date)})` : ''}` : null,
    '--------------------------------',
    outlet.receipt_footer || 'Terima kasih telah berbelanja!'
  ];
  return parts.filter(Boolean).join('\n');
}

export default function ThermalReceiptModal({ order, onClose, closeLabel = 'Transaksi Baru' }) {
  const [printMode, setPrintMode] = useState('80mm'); // '58mm' | '80mm' | 'a4'

  useEffect(() => {
    setPrintMode(getSavedPaperWidth());
  }, []);

  if (!order) return null;

  const outlet = order.outlet || {};
  const lines = order.lines || [];
  const payments = order.payments || [];
  const isA4 = printMode === 'a4';

  function handleSelectMode(m) {
    setPrintMode(m);
    if (m === '58mm' || m === '80mm') savePaperWidth(m);
  }

  function handleSendWhatsApp() {
    const phone = normalizeWaPhone(order.customer_phone);
    const text = encodeURIComponent(buildWhatsAppText(order));
    const url = phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="pos-modal-backdrop" onClick={onClose}>
      <style>
        {isA4
          ? `@media print { @page { size: A4; margin: 12mm; } }`
          : `@media print { @page { size: ${printMode} auto; margin: 0; } }`}
      </style>

      <div className="pos-modal" style={{ maxWidth: isA4 ? 820 : 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="pos-modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <CheckCircle2 size={17} /> {isA4 ? 'Faktur A4' : 'Struk'} — {order.order_number}
          </span>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        <div className="pos-modal-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#475569' }}>Format Cetak:</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: '58mm', label: 'Thermal 58mm' },
                { id: '80mm', label: 'Thermal 80mm' },
                { id: 'a4', label: 'Faktur / Invoice A4' }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`pos-btn pos-btn-sm ${printMode === m.id ? 'pos-btn-primary' : ''}`}
                  onClick={() => handleSelectMode(m.id)}
                >
                  {m.id === 'a4' && <FileText size={13} />}
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pos-print-stage">
            {isA4 ? (
              <div id="pos-print-zone" className="pos-a4-invoice">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #0F172A', paddingBottom: 10, marginBottom: 12 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 18, whiteSpace: 'pre-line' }}>
                      {outlet.receipt_header || outlet.name || 'KSS RETAIL STORE'}
                    </div>
                    {outlet.address && <div style={{ fontSize: 12, color: '#475569' }}>{outlet.address}</div>}
                    {outlet.phone && <div style={{ fontSize: 12, color: '#475569' }}>Telp: {outlet.phone}</div>}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 800, fontSize: 17, color: '#714B67' }}>FAKTUR PENJUALAN</div>
                    <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 13 }}>{order.order_number}</div>
                    <div style={{ fontSize: 12, color: '#475569' }}>Tanggal: {formatDateTime(order.created_at)}</div>
                    {order.status === 'voided' && (
                      <div style={{ marginTop: 4, display: 'inline-block', border: '2px solid #B91C1C', color: '#B91C1C', fontWeight: 800, padding: '2px 8px', fontSize: 12 }}>
                        VOID / DIBATALKAN
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12.5, marginBottom: 12, background: '#F8FAFC', padding: '8px 10px', borderRadius: 6 }}>
                  <div>
                    <div>Kepada Yth: <strong>{order.customer_name || 'Walk-in Customer'}</strong></div>
                    {order.customer_phone && <div>Telp / WA: {order.customer_phone}</div>}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div>Kasir: <strong>{order.cashier_name}</strong></div>
                    <div>
                      Status: <strong>{Number(order.due_amount || 0) > 0 ? 'BELUM LUNAS / TEMPO' : 'LUNAS'}</strong>
                      {order.due_date ? ` · Jatuh Tempo: ${formatDate(order.due_date)}` : ''}
                    </div>
                  </div>
                </div>

                <table className="pos-table" style={{ fontSize: 12, border: '1px solid #CBD5E1' }}>
                  <thead>
                    <tr>
                      <th style={{ width: 32 }}>No</th>
                      <th>Nama Kain &amp; Warna</th>
                      <th>Kode Roll / Lot</th>
                      <th style={{ textAlign: 'right' }}>Qty</th>
                      <th style={{ textAlign: 'right' }}>Harga</th>
                      <th style={{ textAlign: 'right' }}>Disc</th>
                      <th style={{ textAlign: 'right' }}>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, idx) => (
                      <tr key={l.id || idx}>
                        <td>{idx + 1}</td>
                        <td>
                          <strong>{l.product_name}</strong>
                          {l.sale_mode === 'full_roll' && <span style={{ marginLeft: 5, fontSize: 10.5, fontWeight: 700 }}>[FULL ROLL]</span>}
                          {l.sale_mode === 'wholesale' && <span style={{ marginLeft: 5, fontSize: 10.5, fontWeight: 700 }}>[GROSIR]</span>}
                        </td>
                        <td style={{ fontFamily: 'monospace', fontSize: 11.5 }}>
                          {l.roll_code || '-'}{l.dye_lot ? ` / ${l.dye_lot}` : ''}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{l.sold_qty} {l.sold_uom}</td>
                        <td style={{ textAlign: 'right' }}>{formatIDR(l.unit_price)}</td>
                        <td style={{ textAlign: 'right' }}>{Number(l.discount_pct || 0) > 0 ? `${l.discount_pct}%` : '-'}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatIDR(l.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 270px', gap: 16, marginTop: 12 }}>
                  <div style={{ fontSize: 12 }}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>Rincian Pembayaran:</div>
                    {payments.length === 0 ? (
                      <div style={{ color: '#64748B' }}>Belum ada pembayaran (Tempo Penuh)</div>
                    ) : (
                      payments.map((p, idx) => (
                        <div key={idx}>
                          • {METHOD_LABEL[p.payment_method] || p.payment_method}
                          {p.payment_ref ? ` (${p.payment_ref})` : ''}: <strong>{formatIDR(p.amount)}</strong>
                        </div>
                      ))
                    )}
                    {order.notes && <div style={{ marginTop: 6, color: '#475569' }}>Catatan: {order.notes}</div>}
                  </div>
                  <div style={{ fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 4 }}>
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
                    <div className="pos-receipt-row" style={{ fontWeight: 800, fontSize: 15, borderTop: '1.5px solid #0F172A', paddingTop: 5, marginTop: 3 }}>
                      <span>GRAND TOTAL</span>
                      <span>{formatIDR(order.grand_total)}</span>
                    </div>
                    {Number(order.change_amount || 0) > 0 && (
                      <div className="pos-receipt-row"><span>Kembalian</span><strong>{formatIDR(order.change_amount)}</strong></div>
                    )}
                    {Number(order.due_amount || 0) > 0 && (
                      <div className="pos-receipt-row" style={{ color: '#B91C1C', fontWeight: 800 }}>
                        <span>SISA PIUTANG</span>
                        <span>{formatIDR(order.due_amount)}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 30, marginTop: 28, textAlign: 'center', fontSize: 12 }}>
                  <div>
                    <div>Penerima / Pelanggan,</div>
                    <div style={{ height: 48 }} />
                    <div style={{ borderTop: '1px solid #64748B', display: 'inline-block', minWidth: 150, paddingTop: 4 }}>
                      {order.customer_name || 'Walk-in Customer'}
                    </div>
                  </div>
                  <div>
                    <div>Hormat Kami,</div>
                    <div style={{ height: 48 }} />
                    <div style={{ borderTop: '1px solid #64748B', display: 'inline-block', minWidth: 150, paddingTop: 4 }}>
                      {order.cashier_name || outlet.name}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'center', fontSize: 11.5, color: '#64748B', marginTop: 14 }}>
                  {outlet.receipt_footer || 'Terima kasih telah berbelanja!'}
                </div>
              </div>
            ) : (
              <div
                id="pos-print-zone"
                className={`pos-thermal-receipt ${printMode === '58mm' ? 'receipt-58mm' : 'receipt-80mm'}`}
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
            )}
          </div>
        </div>

        <div className="pos-modal-footer" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="pos-btn" onClick={onClose}>{closeLabel}</button>
          <button type="button" className="pos-btn" style={{ background: '#16A34A', color: '#FFF', borderColor: '#16A34A' }} onClick={handleSendWhatsApp}>
            <MessageCircle size={15} /> Kirim WhatsApp
          </button>
          <button type="button" className="pos-btn pos-btn-teal" onClick={() => window.print()}>
            <Printer size={15} /> Cetak {isA4 ? 'Faktur A4' : `Struk (${printMode})`}
          </button>
        </div>
      </div>
    </div>
  );
}
