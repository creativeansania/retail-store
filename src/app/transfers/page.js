'use client';

import { useState, useEffect, useCallback } from 'react';
import { Send, CheckCircle2, XCircle, Eye, Printer, X } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';
import { formatDateTime } from '@/lib/clientUtils';

export default function TransfersPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();
  const [allOutlets, setAllOutlets] = useState([]);

  const [transfers, setTransfers] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [rolls, setRolls] = useState([]);
  const [toOutletId, setToOutletId] = useState('');
  const [selectedRollIds, setSelectedRollIds] = useState([]);
  const [notes, setNotes] = useState('');
  const [detailTr, setDetailTr] = useState(null);

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  useEffect(() => {
    if (!user) return;
    if (user.role === 'super_admin' && outlets.length > 0) {
      setAllOutlets(outlets);
    } else {
      fetch('/api/outlets')
        .then((r) => (r.ok ? r.json() : null))
        .then((od) => { if (od) setAllOutlets(od.outlets || []); })
        .catch(() => {});
    }
  }, [user, outlets]);

  const loadData = useCallback(async (outletId, p = 1, ps = 20) => {
    if (!outletId) return;
    const [tRes, rRes] = await Promise.all([
      fetch(`/api/transfers?outlet_id=${outletId}&page=${p}&page_size=${ps}`),
      fetch(`/api/rolls?outlet_id=${outletId}&status=active&page=1&page_size=200`)
    ]);
    if (tRes.ok) {
      const d = await tRes.json();
      setTransfers(d.transfers || []);
      setTotal(Number(d.total || 0));
    }
    if (rRes.ok) { const d = await rRes.json(); setRolls(d.rolls || []); }
  }, []);

  useEffect(() => {
    setPage(1);
  }, [selectedOutletId]);

  useEffect(() => {
    if (selectedOutletId) loadData(selectedOutletId, page, pageSize);
  }, [selectedOutletId, page, pageSize, loadData]);

  async function handleSend(e) {
    e.preventDefault();
    const res = await fetch('/api/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outlet_id: selectedOutletId, to_outlet_id: Number(toOutletId), roll_ids: selectedRollIds, notes })
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast(`Transfer ${d.transfer.transfer_number} dikirim!`, 'success');
    setSelectedRollIds([]);
    setNotes('');
    loadData(selectedOutletId, page, pageSize);
  }

  async function handleReceive(trId) {
    const res = await fetch('/api/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'receive', outlet_id: selectedOutletId, transfer_id: trId })
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast('Transfer diterima! Roll sekarang masuk stok toko ini.', 'success');
    loadData(selectedOutletId, page, pageSize);
  }

  async function handleCancelTransfer(tr) {
    if (!window.confirm(`Batalkan transfer ${tr.transfer_number}? Semua roll akan kembali ke toko asal.`)) return;
    const res = await fetch('/api/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', outlet_id: selectedOutletId, transfer_id: tr.id })
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast(`Transfer ${tr.transfer_number} dibatalkan!`, 'success');
    loadData(selectedOutletId, page, pageSize);
  }

  const otherOutlets = allOutlets.filter((o) => Number(o.id) !== Number(selectedOutletId));

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Transfer Roll Antar Toko / Gudang</h1>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
              Kirim roll kain ke cabang lain atau terima kiriman masuk (siap multi-toko).
            </p>
          </div>

          <div className="pos-two-col-wide">
            <form className="pos-card" onSubmit={handleSend} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: 15 }}>Kirim Roll ke Toko Lain</strong>
              {otherOutlets.length === 0 ? (
                <div style={{ fontSize: 13, color: '#64748B' }}>Baru ada 1 toko aktif. Tambahkan toko/gudang ke-2 di menu Admin untuk mulai transfer antar toko.</div>
              ) : (
                <>
                  <div>
                    <label className="pos-label">Toko Tujuan</label>
                    <select className="pos-select" value={toOutletId} onChange={(e) => setToOutletId(e.target.value)} required>
                      <option value="">-- Pilih Toko Tujuan --</option>
                      {otherOutlets.map((o) => <option key={o.id} value={o.id}>[{o.code}] {o.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="pos-label">Pilih Roll yang Dikirim ({selectedRollIds.length} dipilih)</label>
                    <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8, padding: 6 }}>
                      {rolls.map((r) => (
                        <label key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 4px', fontSize: 12.5, borderBottom: '1px solid #F1F5F9', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={selectedRollIds.includes(r.id)}
                            onChange={(e) => setSelectedRollIds((prev) => e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id))}
                          />
                          <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{r.roll_code}</span>
                          <span style={{ flex: 1 }}>{r.variant?.full_name}</span>
                          <strong>{r.remaining_qty} {r.uom}</strong>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div><label className="pos-label">Catatan</label><input className="pos-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
                  <button type="submit" className="pos-btn pos-btn-teal" disabled={!toOutletId || selectedRollIds.length === 0}>
                    <Send size={14} /> Kirim {selectedRollIds.length} Roll
                  </button>
                </>
              )}
            </form>

            <div className="pos-card">
              <strong style={{ fontSize: 15, display: 'block', marginBottom: 10 }}>Riwayat Transfer</strong>
              <table className="pos-table">
                <thead><tr><th>No. Transfer</th><th>Dari → Ke</th><th>Item Roll</th><th>Status</th><th>Aksi</th></tr></thead>
                <tbody>
                  {transfers.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#64748B' }}>Belum ada transfer.</td></tr>
                  ) : (
                    transfers.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <strong>{t.transfer_number}</strong>
                          <div style={{ fontSize: 11, color: '#64748B' }}>{formatDateTime(t.created_at)}</div>
                        </td>
                        <td style={{ fontSize: 12.5 }}>
                          <strong>{t.from_outlet?.code}</strong> → <strong>{t.to_outlet?.code}</strong>
                        </td>
                        <td style={{ fontSize: 12 }}>
                          {(t.lines || []).map((l) => <div key={l.id}>{l.roll_code} — {l.variant_name} ({l.qty} {l.uom})</div>)}
                        </td>
                        <td>
                          <span className={`pos-badge ${t.status === 'received' ? 'pos-badge-success' : t.status === 'cancelled' ? 'pos-badge-danger' : 'pos-badge-warn'}`}>
                            {t.status}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 5 }}>
                            <button type="button" className="pos-btn pos-btn-sm" onClick={() => setDetailTr(t)}>
                              <Eye size={13} /> Detail
                            </button>
                            {t.status === 'in_transit' && Number(t.to_outlet_id) === Number(selectedOutletId) && (
                              <button type="button" className="pos-btn pos-btn-sm pos-btn-teal" onClick={() => handleReceive(t.id)}>
                                <CheckCircle2 size={13} /> Terima
                              </button>
                            )}
                            {t.status === 'in_transit' && (Number(t.from_outlet_id) === Number(selectedOutletId) || user?.role === 'super_admin') && (
                              <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => handleCancelTransfer(t)}>
                                <XCircle size={13} /> Batal
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />
            </div>
          </div>
        </div>
      </div>

      {detailTr && (
        <div className="pos-modal-backdrop" onClick={() => setDetailTr(null)}>
          <div className="pos-modal" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Surat Jalan Transfer — {detailTr.transfer_number}</span>
              <button type="button" onClick={() => setDetailTr(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div id="pos-print-zone" className="pos-modal-body" style={{ width: '100%' }}>
              <div style={{ textAlign: 'center', borderBottom: '1px solid #E2E8F0', paddingBottom: 8 }}>
                <div style={{ fontWeight: 800, fontSize: 16 }}>SURAT JALAN TRANSFER ROLL</div>
                <div style={{ fontSize: 12.5, color: '#475569' }}>{detailTr.transfer_number}</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
                <div>Dari: <strong>[{detailTr.from_outlet?.code}] {detailTr.from_outlet?.name}</strong></div>
                <div>Tujuan: <strong>[{detailTr.to_outlet?.code}] {detailTr.to_outlet?.name}</strong></div>
                <div>Tanggal Kirim: <strong>{formatDateTime(detailTr.created_at)}</strong> ({detailTr.created_by_name})</div>
                <div>Status: <strong>{detailTr.status}</strong> {detailTr.received_at ? `(${formatDateTime(detailTr.received_at)})` : ''}</div>
              </div>
              {detailTr.notes && <div style={{ fontSize: 12.5, color: '#475569' }}>Catatan: {detailTr.notes}</div>}
              <table className="pos-table">
                <thead><tr><th>Kode Roll</th><th>Nama Kain</th><th style={{ textAlign: 'right' }}>Panjang</th></tr></thead>
                <tbody>
                  {(detailTr.lines || []).map((l) => (
                    <tr key={l.id}>
                      <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{l.roll_code}</td>
                      <td>{l.variant_name}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{l.qty} {l.uom}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pos-modal-footer">
              <button type="button" className="pos-btn" onClick={() => window.print()}><Printer size={14} /> Cetak</button>
              <button type="button" className="pos-btn pos-btn-primary" onClick={() => setDetailTr(null)}>Tutup</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
