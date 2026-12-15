'use client';

import { useState, useEffect, useCallback } from 'react';
import { Printer, Banknote, Undo2, X, Ban, Search } from 'lucide-react';
import Navbar from '@/components/Navbar';
import ThermalReceiptModal from '@/components/ThermalReceiptModal';
import BarcodeLabelModal from '@/components/BarcodeLabelModal';
import CurrencyInput from '@/components/CurrencyInput';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';
import { formatIDR, formatDate, formatDateTime } from '@/lib/clientUtils';

export default function OrdersPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();

  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'ar' | 'paid'
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState(null);
  const [printRolls, setPrintRolls] = useState([]);

  // AR Installment modal
  const [arOrder, setArOrder] = useState(null);
  const [arAmount, setArAmount] = useState('');
  const [arMethod, setArMethod] = useState('cash');
  const [arRef, setArRef] = useState('');

  // Sales Return modal
  const [retOrder, setRetOrder] = useState(null);
  const [retLineId, setRetLineId] = useState('');
  const [retType, setRetType] = useState('remnant_roll');
  const [retQty, setRetQty] = useState('');
  const [retBsKg, setRetBsKg] = useState('0.5');
  const [retRefundMethod, setRetRefundMethod] = useState('cash');
  const [retRefundAmount, setRetRefundAmount] = useState('');
  const [retReason, setRetReason] = useState('');

  // Void Order modal
  const [voidOrder, setVoidOrder] = useState(null);
  const [voidReason, setVoidReason] = useState('');

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  }, []);

  const loadOrders = useCallback(async (outletId, f = 'all', p = 1, ps = 20, q = '', from = '', to = '') => {
    if (!outletId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        outlet_id: String(outletId),
        payment_status: f,
        page: String(p),
        page_size: String(ps)
      });
      if (q.trim()) qs.set('search', q.trim());
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const res = await fetch(`/api/orders?${qs.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setOrders(d.orders || []);
        setTotal(Number(d.total || 0));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setPage(1);
  }, [selectedOutletId, filter, search, fromDate, toDate]);

  useEffect(() => {
    if (!selectedOutletId) return;
    const t = setTimeout(() => {
      loadOrders(selectedOutletId, filter, page, pageSize, search, fromDate, toDate);
    }, search ? 220 : 0);
    return () => clearTimeout(t);
  }, [selectedOutletId, filter, page, pageSize, search, fromDate, toDate, loadOrders]);

  async function handlePayAr(e) {
    e.preventDefault();
    const res = await fetch(`/api/orders/${arOrder.id}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: Number(arAmount), payment_method: arMethod, payment_ref: arRef })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Cicilan / pelunasan piutang pelanggan berhasil dicatat!', 'success');
    setArOrder(null);
    loadOrders(selectedOutletId, filter, page, pageSize, search, fromDate, toDate);
  }

  async function handleSalesReturn(e) {
    e.preventDefault();
    const res = await fetch(`/api/orders/${retOrder.id}/returns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_line_id: Number(retLineId),
        return_type: retType,
        return_qty: Number(retQty),
        bs_kg: Number(retBsKg),
        refund_method: retRefundMethod,
        refund_amount: Number(retRefundAmount),
        reason: retReason
      })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast(`Retur ${data.sales_return?.return_number} berhasil diproses!`, 'success');
    if (data.created_roll) setPrintRolls([data.created_roll]);
    setRetOrder(null);
    loadOrders(selectedOutletId, filter, page, pageSize, search, fromDate, toDate);
  }

  async function handleVoidOrder(e) {
    e.preventDefault();
    if (!voidOrder) return;
    const res = await fetch(`/api/orders/${voidOrder.id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: voidReason })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast(`Nota ${voidOrder.order_number} berhasil di-VOID! Stok kain telah dikembalikan.`, 'success');
    setVoidOrder(null);
    setVoidReason('');
    loadOrders(selectedOutletId, filter, page, pageSize, search, fromDate, toDate);
  }

  const isManager = user && ['super_admin', 'store_manager'].includes(user.role);

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Riwayat Penjualan, Piutang Pelanggan (AR) &amp; Retur</h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
                Cetak ulang struk thermal 58/80mm, terima cicilan piutang pelanggan, atau proses retur kain.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {[
                { id: 'all', label: 'Semua Transaksi' },
                { id: 'ar', label: 'Piutang / Belum Lunas (AR)' },
                { id: 'paid', label: 'Lunas' }
              ].map((f) => (
                <button key={f.id} type="button" className={`pos-btn pos-btn-sm ${filter === f.id ? 'pos-btn-primary' : ''}`} onClick={() => setFilter(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pos-card">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
              <div className="pos-search-box" style={{ flex: 1, minWidth: 220, maxWidth: 360 }}>
                <Search size={15} className="pos-search-icon" />
                <input className="pos-search-input" placeholder="Cari no. nota, pelanggan, atau no. HP..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <input type="date" className="pos-input" style={{ width: 145 }} value={fromDate} onChange={(e) => setFromDate(e.target.value)} title="Dari Tanggal" />
              <span style={{ fontSize: 12, color: '#64748B' }}>s/d</span>
              <input type="date" className="pos-input" style={{ width: 145 }} value={toDate} onChange={(e) => setToDate(e.target.value)} title="Sampai Tanggal" />
              {(search || fromDate || toDate) && (
                <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setSearch(''); setFromDate(''); setToDate(''); }}>
                  Reset
                </button>
              )}
            </div>
            <div className="pos-table-wrap">
              <table className="pos-table">
                <thead>
                  <tr>
                    <th>No. Nota &amp; Waktu</th>
                    <th>Pelanggan &amp; Kasir</th>
                    <th>Detail Kain</th>
                    <th style={{ textAlign: 'right' }}>Total / Bayar / Sisa</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && orders.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#64748B' }}>Memuat transaksi...</td></tr>
                  ) : orders.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#64748B' }}>Belum ada transaksi.</td></tr>
                  ) : (
                    orders.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{o.order_number}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B' }}>{formatDateTime(o.created_at)}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{o.customer_name}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B' }}>Kasir: {o.cashier_name} {o.due_date ? `· Tempo: ${formatDate(o.due_date)}` : ''}</div>
                        </td>
                        <td style={{ fontSize: 12 }}>
                          {(o.lines || []).map((l) => (
                            <div key={l.id}>
                              <strong>{l.product_name}</strong> ({l.sold_qty} {l.sold_uom}{l.roll_code ? ` · ${l.roll_code}` : ''})
                            </div>
                          ))}
                        </td>
                        <td style={{ textAlign: 'right', fontSize: 12.5 }}>
                          <div><strong>{formatIDR(o.grand_total)}</strong></div>
                          <div style={{ color: '#15803D' }}>Bayar: {formatIDR(o.paid_amount)}</div>
                          {Number(o.due_amount) > 0 && <div style={{ color: '#B91C1C', fontWeight: 700 }}>Piutang: {formatIDR(o.due_amount)}</div>}
                        </td>
                        <td>
                          {o.status === 'voided' ? (
                            <span className="pos-badge pos-badge-danger">VOID</span>
                          ) : (
                            <span className={`pos-badge ${o.payment_status === 'paid' ? 'pos-badge-success' : o.payment_status === 'partial' ? 'pos-badge-warn' : 'pos-badge-danger'}`}>
                              {o.payment_status.toUpperCase()}
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 5 }}>
                            {o.status !== 'voided' && Number(o.due_amount) > 0 && (
                              <button type="button" className="pos-btn pos-btn-sm pos-btn-teal" onClick={() => { setArOrder(o); setArAmount(String(o.due_amount)); }}>
                                <Banknote size={13} /> Bayar AR
                              </button>
                            )}
                            {o.status !== 'voided' && isManager && o.lines?.length > 0 && (
                              <button
                                type="button"
                                className="pos-btn pos-btn-sm"
                                style={{ color: '#B45309' }}
                                onClick={() => {
                                  const first = o.lines[0];
                                  setRetOrder(o);
                                  setRetLineId(String(first.id));
                                  setRetType(first.sale_mode === 'full_roll' ? 'full_roll' : 'remnant_roll');
                                  setRetQty(String(first.base_qty_deducted));
                                  setRetRefundAmount(String(first.subtotal));
                                  setRetRefundMethod(Number(o.due_amount) > 0 ? 'reduce_ar' : 'cash');
                                }}
                              >
                                <Undo2 size={13} /> Retur
                              </button>
                            )}
                            {o.status !== 'voided' && isManager && (
                              <button
                                type="button"
                                className="pos-btn pos-btn-sm"
                                style={{ color: '#B91C1C' }}
                                onClick={() => { setVoidOrder(o); setVoidReason(''); }}
                              >
                                <Ban size={13} /> Void
                              </button>
                            )}
                            <button type="button" className="pos-btn pos-btn-sm" onClick={() => setReceiptOrder(o)}>
                              <Printer size={13} /> Struk
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        </div>
      </div>

      {/* AR INSTALLMENT MODAL */}
      {arOrder && (
        <div className="pos-modal-backdrop" onClick={() => setArOrder(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Terima Pembayaran Piutang — {arOrder.order_number}</span>
              <button type="button" onClick={() => setArOrder(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handlePayAr}>
              <div className="pos-modal-body">
                <div>Pelanggan: <strong>{arOrder.customer_name}</strong> · Sisa Piutang: <strong style={{ color: '#B91C1C' }}>{formatIDR(arOrder.due_amount)}</strong></div>
                <div><label className="pos-label">Nominal Diterima (Rp)</label><CurrencyInput className="pos-input" value={arAmount} onValueChange={setArAmount} required /></div>
                <div>
                  <label className="pos-label">Metode Bayar</label>
                  <select className="pos-select" value={arMethod} onChange={(e) => setArMethod(e.target.value)}>
                    <option value="cash">Tunai (Masuk Laci Shift Aktif)</option>
                    <option value="transfer">Transfer Bank</option>
                    <option value="qris">QRIS</option>
                    <option value="edc">EDC</option>
                  </select>
                </div>
                <div><label className="pos-label">No. Referensi (Opsional)</label><input className="pos-input" value={arRef} onChange={(e) => setArRef(e.target.value)} /></div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setArOrder(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-teal">Simpan Pembayaran</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SALES RETURN MODAL */}
      {retOrder && (
        <div className="pos-modal-backdrop" onClick={() => setRetOrder(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Retur Penjualan — {retOrder.order_number}</span>
              <button type="button" onClick={() => setRetOrder(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleSalesReturn}>
              <div className="pos-modal-body">
                <div>
                  <label className="pos-label">Item Kain yang Diretur</label>
                  <select className="pos-select" value={retLineId} onChange={(e) => setRetLineId(e.target.value)}>
                    {(retOrder.lines || []).map((l) => (
                      <option key={l.id} value={l.id}>{l.product_name} ({l.sold_qty} {l.sold_uom})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="pos-label">Perlakuan Stok Kain Retur</label>
                  <select className="pos-select" value={retType} onChange={(e) => setRetType(e.target.value)}>
                    <option value="full_roll">Full Roll — Kembalikan ke Roll Asal (Utuh)</option>
                    <option value="remnant_roll">Potongan Ecer — Buat Roll Potongan Baru (+ Barcode)</option>
                    <option value="downgrade_bs">Cacat — Masukkan ke Stok BS (Kg)</option>
                  </select>
                </div>
                {retType === 'downgrade_bs' ? (
                  <div><label className="pos-label">Berat BS Masuk (Kg)</label><input type="number" step="any" className="pos-input" value={retBsKg} onChange={(e) => setRetBsKg(e.target.value)} required /></div>
                ) : (
                  <div><label className="pos-label">Panjang Retur (Satuan Dasar Roll)</label><input type="number" step="any" className="pos-input" value={retQty} onChange={(e) => setRetQty(e.target.value)} required /></div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="pos-label">Metode Pengembalian Dana</label>
                    <select className="pos-select" value={retRefundMethod} onChange={(e) => setRetRefundMethod(e.target.value)}>
                      <option value="cash">Refund Tunai (Potong Laci)</option>
                      <option value="transfer">Refund Transfer</option>
                      <option value="exchange">Tukar Kain</option>
                      <option value="reduce_ar">Potong Sisa Piutang (AR)</option>
                    </select>
                  </div>
                  <div>
                    <label className="pos-label">Nominal Refund (Rp)</label>
                    <CurrencyInput className="pos-input" value={retRefundAmount} onValueChange={setRetRefundAmount} required />
                  </div>
                </div>
                <div><label className="pos-label">Alasan Retur</label><input className="pos-input" value={retReason} onChange={(e) => setRetReason(e.target.value)} required /></div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setRetOrder(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-danger">Proses Retur</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VOID ORDER MODAL */}
      {voidOrder && (
        <div className="pos-modal-backdrop" onClick={() => setVoidOrder(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header" style={{ background: '#B91C1C' }}>
              <span>Void / Batalkan Nota — {voidOrder.order_number}</span>
              <button type="button" onClick={() => setVoidOrder(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleVoidOrder}>
              <div className="pos-modal-body">
                <div style={{ fontSize: 13, color: '#475569' }}>
                  Membatalkan nota <strong>{voidOrder.order_number}</strong> ({formatIDR(voidOrder.grand_total)}) akan mengembalikan seluruh stok roll/kain ke gudang dan menghapus catatan pembayaran shiftnya.
                </div>
                <div>
                  <label className="pos-label">Alasan Void / Pembatalan</label>
                  <input className="pos-input" placeholder="Contoh: Salah pilih roll / salah metode pembayaran" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} required autoFocus />
                </div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setVoidOrder(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-danger">Konfirmasi Void Nota</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ThermalReceiptModal order={receiptOrder} onClose={() => setReceiptOrder(null)} closeLabel="Tutup" />
      <BarcodeLabelModal rolls={printRolls} onClose={() => setPrintRolls([])} />
      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
