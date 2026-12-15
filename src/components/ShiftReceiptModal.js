'use client';

import { useState, useEffect } from 'react';
import { Printer, X, Clock } from 'lucide-react';
import {
  formatIDR,
  formatDateTime,
  getSavedPaperWidth,
  savePaperWidth
} from '@/lib/clientUtils';

/**
 * Thermal 58mm / 80mm Shift Closing Summary Receipt for daily cash handover.
 */
export default function ShiftReceiptModal({ data, onClose }) {
  const [paperWidth, setPaperWidth] = useState('80mm');

  useEffect(() => {
    setPaperWidth(getSavedPaperWidth());
  }, []);

  if (!data?.shift) return null;

  const { shift, summary, outlet } = data;
  const byMethod = summary?.by_method || {};
  const diff = Number(shift.cash_difference ?? (Number(shift.counted_cash || 0) - Number(shift.expected_cash || 0)));

  return (
    <div className="pos-modal-backdrop" onClick={onClose}>
      <style>{`@media print { @page { size: ${paperWidth} auto; margin: 0; } }`}</style>

      <div className="pos-modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="pos-modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Clock size={17} /> Rekap Tutup Shift #{shift.id}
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
                  {w}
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
                  {outlet?.receipt_header || outlet?.name || 'KSS RETAIL STORE'}
                </div>
                <div style={{ fontWeight: 700, marginTop: 2 }}>REKAP TUTUP SHIFT KASIR</div>
              </div>

              <hr className="pos-receipt-hr" />
              <div className="pos-receipt-row"><span>Shift</span><span>#{shift.id}</span></div>
              <div className="pos-receipt-row"><span>Kasir</span><span>{shift.user_name}</span></div>
              <div className="pos-receipt-row"><span>Buka</span><span>{formatDateTime(shift.opened_at)}</span></div>
              <div className="pos-receipt-row"><span>Tutup</span><span>{formatDateTime(shift.closed_at || new Date().toISOString())}</span></div>
              <hr className="pos-receipt-hr" />

              <div className="pos-receipt-row"><span>Jumlah Nota</span><span>{shift.total_orders ?? summary?.order_count ?? 0}</span></div>
              <div className="pos-receipt-row" style={{ fontWeight: 700 }}>
                <span>Total Penjualan</span>
                <span>{formatIDR(shift.total_sales ?? summary?.total_sales)}</span>
              </div>
              <hr className="pos-receipt-hr" />

              <div style={{ fontWeight: 700, marginBottom: 2 }}>PEMBAYARAN MASUK:</div>
              <div className="pos-receipt-row"><span>Tunai (Cash+AR)</span><span>{formatIDR(byMethod.cash)}</span></div>
              <div className="pos-receipt-row"><span>QRIS</span><span>{formatIDR(byMethod.qris)}</span></div>
              <div className="pos-receipt-row"><span>Transfer</span><span>{formatIDR(byMethod.transfer)}</span></div>
              <div className="pos-receipt-row"><span>EDC / Kartu</span><span>{formatIDR(byMethod.edc)}</span></div>
              <hr className="pos-receipt-hr" />

              <div style={{ fontWeight: 700, marginBottom: 2 }}>REKON LACI KASIR:</div>
              <div className="pos-receipt-row"><span>Modal Awal</span><span>{formatIDR(shift.opening_cash)}</span></div>
              <div className="pos-receipt-row"><span>(+) Tunai Masuk</span><span>{formatIDR(byMethod.cash)}</span></div>
              <div className="pos-receipt-row"><span>(-) Biaya Laci</span><span>-{formatIDR(summary?.drawer_expenses)}</span></div>
              <div className="pos-receipt-row"><span>(-) Setoran Laci</span><span>-{formatIDR(summary?.drawer_deposits)}</span></div>
              <div className="pos-receipt-row"><span>(-) Refund Tunai</span><span>-{formatIDR(summary?.cash_refunds)}</span></div>
              <hr className="pos-receipt-hr" />

              <div className="pos-receipt-row" style={{ fontWeight: 700 }}>
                <span>Kas Seharusnya</span>
                <span>{formatIDR(shift.expected_cash ?? summary?.expected_cash)}</span>
              </div>
              <div className="pos-receipt-row" style={{ fontWeight: 700 }}>
                <span>Kas Fisik Laci</span>
                <span>{formatIDR(shift.counted_cash)}</span>
              </div>
              <div className="pos-receipt-row" style={{ fontWeight: 800, fontSize: '1.1em', marginTop: 2 }}>
                <span>SELISIH</span>
                <span>{diff >= 0 ? '+' : ''}{formatIDR(diff)}</span>
              </div>

              {shift.notes && (
                <>
                  <hr className="pos-receipt-hr" />
                  <div>Catatan: {shift.notes}</div>
                </>
              )}

              <hr className="pos-receipt-hr" />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18, textAlign: 'center', fontSize: '0.9em' }}>
                <div style={{ width: '46%' }}>
                  <div>Kasir</div>
                  <div style={{ height: 28 }} />
                  <div>(_________)</div>
                </div>
                <div style={{ width: '46%' }}>
                  <div>Penerima</div>
                  <div style={{ height: 28 }} />
                  <div>(_________)</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="pos-modal-footer">
          <button type="button" className="pos-btn" onClick={onClose}>Tutup</button>
          <button type="button" className="pos-btn pos-btn-teal" onClick={() => window.print()}>
            <Printer size={15} /> Cetak Rekap Shift ({paperWidth})
          </button>
        </div>
      </div>
    </div>
  );
}
