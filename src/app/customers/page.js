'use client';

import { useState, useEffect, useCallback } from 'react';
import { Plus, Search, Edit3, Trash2, Eye, X, Users } from 'lucide-react';
import Navbar from '@/components/Navbar';
import CurrencyInput from '@/components/CurrencyInput';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';
import { formatIDR, formatDate, formatDateTime } from '@/lib/clientUtils';

const EMPTY_CUST = {
  id: null,
  name: '',
  phone: '',
  address: '',
  customer_type: 'wholesale',
  credit_limit: '',
  notes: ''
};

const TYPE_LABEL = {
  retail: { label: 'Eceran', cls: 'pos-badge-neutral' },
  wholesale: { label: 'Grosir', cls: 'pos-badge-teal' },
  tailor: { label: 'Penjahit', cls: 'pos-badge-purple' }
};

export default function CustomersPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();

  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_CUST);
  const [saving, setSaving] = useState(false);

  // History modal
  const [historyCust, setHistoryCust] = useState(null);
  const [historyOrders, setHistoryOrders] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  }, []);

  const loadCustomers = useCallback(async (p = 1, ps = 20, q = '') => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        include_stats: '1',
        page: String(p),
        page_size: String(ps)
      });
      if (q.trim()) qs.set('search', q.trim());
      const res = await fetch(`/api/customers?${qs.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setCustomers(d.customers || []);
        setTotal(Number(d.total || 0));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setPage(1);
  }, [search]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => {
      loadCustomers(page, pageSize, search);
    }, search ? 220 : 0);
    return () => clearTimeout(t);
  }, [user, page, pageSize, search, loadCustomers]);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const method = form.id ? 'PATCH' : 'POST';
      const res = await fetch('/api/customers', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          credit_limit: Number(form.credit_limit || 0)
        })
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      showToast(form.id ? 'Data pelanggan diperbarui!' : 'Pelanggan baru ditambahkan!', 'success');
      setShowModal(false);
      setForm(EMPTY_CUST);
      loadCustomers(page, pageSize, search);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(c) {
    if (!window.confirm(`Hapus / nonaktifkan pelanggan "${c.name}"?`)) return;
    const res = await fetch(`/api/customers?id=${c.id}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast('Pelanggan dihapus!', 'success');
    loadCustomers(page, pageSize, search);
  }

  async function openHistory(c) {
    setHistoryCust(c);
    setHistoryOrders([]);
    setLoadingHistory(true);
    try {
      const qs = new URLSearchParams({
        outlet_id: String(selectedOutletId || ''),
        customer_id: String(c.id),
        page: '1',
        page_size: '50'
      });
      const res = await fetch(`/api/orders?${qs.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setHistoryOrders(d.orders || []);
      }
    } finally {
      setLoadingHistory(false);
    }
  }

  const isManager = user && ['super_admin', 'store_manager'].includes(user.role);

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Master Pelanggan &amp; Limit Piutang (AR)</h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
                Kelola pelanggan grosir, penjahit, &amp; retail; pantau piutang aktif, riwayat belanja, serta atur batas limit kredit tiap pelanggan.
              </p>
            </div>
            <button
              type="button"
              className="pos-btn pos-btn-primary"
              onClick={() => { setForm(EMPTY_CUST); setShowModal(true); }}
            >
              <Plus size={15} /> Tambah Pelanggan
            </button>
          </div>

          <div className="pos-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
              <div className="pos-search-box" style={{ maxWidth: 380 }}>
                <Search size={15} className="pos-search-icon" />
                <input className="pos-search-input" placeholder="Cari nama, kode, atau no. HP/WA..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <span className="pos-badge pos-badge-purple" style={{ padding: '6px 10px', fontSize: 12 }}>
                <Users size={13} /> {total} Pelanggan Terdaftar
              </span>
            </div>

            <div className="pos-table-wrap">
              <table className="pos-table">
                <thead>
                  <tr>
                    <th>Kode &amp; Nama Pelanggan</th>
                    <th>No. HP / WA</th>
                    <th>Tipe</th>
                    <th style={{ textAlign: 'right' }}>Limit Piutang</th>
                    <th style={{ textAlign: 'right' }}>Piutang Aktif (AR)</th>
                    <th style={{ textAlign: 'right' }}>Total Belanja</th>
                    <th style={{ textAlign: 'right' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && customers.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#64748B' }}>Memuat pelanggan...</td></tr>
                  ) : customers.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#64748B' }}>Belum ada pelanggan terdaftar.</td></tr>
                  ) : (
                    customers.map((c) => {
                      const tCfg = TYPE_LABEL[c.customer_type] || TYPE_LABEL.retail;
                      const limit = Number(c.credit_limit || 0);
                      const openAr = Number(c.open_ar || 0);
                      const overRatio = limit > 0 ? Math.round((openAr / limit) * 100) : 0;
                      return (
                        <tr key={c.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{c.name}</div>
                            <div style={{ fontSize: 11.5, color: '#64748B' }}>
                              <span style={{ fontFamily: 'monospace' }}>{c.code}</span>
                              {c.address ? ` · ${c.address}` : ''}
                            </div>
                          </td>
                          <td>{c.phone || '-'}</td>
                          <td><span className={`pos-badge ${tCfg.cls}`}>{tCfg.label}</span></td>
                          <td style={{ textAlign: 'right', fontWeight: 600 }}>
                            {limit > 0 ? formatIDR(limit) : <span style={{ color: '#94A3B8' }}>Tanpa Limit</span>}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ fontWeight: 800, color: openAr > 0 ? (overRatio >= 85 ? '#B91C1C' : '#B45309') : '#15803D' }}>
                              {formatIDR(openAr)}
                            </div>
                            {limit > 0 && openAr > 0 && (
                              <div style={{ fontSize: 11, color: overRatio >= 85 ? '#B91C1C' : '#64748B' }}>
                                {overRatio}% dari limit
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ fontWeight: 700 }}>{formatIDR(c.total_spent)}</div>
                            <div style={{ fontSize: 11, color: '#64748B' }}>{c.order_count || 0} transaksi</div>
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: 5 }}>
                              <button type="button" className="pos-btn pos-btn-sm" onClick={() => openHistory(c)}>
                                <Eye size={13} /> Riwayat
                              </button>
                              <button
                                type="button"
                                className="pos-btn pos-btn-sm"
                                onClick={() => {
                                  setForm({
                                    id: c.id,
                                    name: c.name,
                                    phone: c.phone || '',
                                    address: c.address || '',
                                    customer_type: c.customer_type || 'wholesale',
                                    credit_limit: c.credit_limit ? String(c.credit_limit) : '',
                                    notes: c.notes || ''
                                  });
                                  setShowModal(true);
                                }}
                              >
                                <Edit3 size={13} /> Edit
                              </button>
                              {isManager && (
                                <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => handleDelete(c)}>
                                  <Trash2 size={13} /> Hapus
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </div>
        </div>
      </div>

      {/* ADD / EDIT CUSTOMER MODAL */}
      {showModal && (
        <div className="pos-modal-backdrop" onClick={() => setShowModal(false)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>{form.id ? 'Edit Data Pelanggan' : 'Tambah Pelanggan Baru'}</span>
              <button type="button" onClick={() => setShowModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleSave}>
              <div className="pos-modal-body">
                <div><label className="pos-label">Nama Pelanggan / Penjahit / Toko</label><input className="pos-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus /></div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div><label className="pos-label">No. HP / WhatsApp</label><input className="pos-input" placeholder="0812..." value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
                  <div>
                    <label className="pos-label">Tipe Pelanggan</label>
                    <select className="pos-select" value={form.customer_type} onChange={(e) => setForm({ ...form, customer_type: e.target.value })}>
                      <option value="retail">Eceran (Retail)</option>
                      <option value="wholesale">Grosir (Wholesale)</option>
                      <option value="tailor">Penjahit / Konveksi</option>
                    </select>
                  </div>
                </div>
                <div><label className="pos-label">Alamat</label><input className="pos-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
                <div>
                  <label className="pos-label">Batas Limit Piutang / AR (Rp — kosong / 0 = Tanpa Limit)</label>
                  <CurrencyInput className="pos-input" placeholder="5.000.000" value={form.credit_limit} onValueChange={(raw) => setForm({ ...form, credit_limit: raw })} />
                </div>
                <div><label className="pos-label">Catatan</label><textarea className="pos-textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setShowModal(false)}>Batal</button>
                <button type="submit" disabled={saving} className="pos-btn pos-btn-primary">{saving ? 'Menyimpan...' : 'Simpan Pelanggan'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CUSTOMER ORDER HISTORY MODAL */}
      {historyCust && (
        <div className="pos-modal-backdrop" onClick={() => setHistoryCust(null)}>
          <div className="pos-modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Riwayat Belanja — {historyCust.name}</span>
              <button type="button" onClick={() => setHistoryCust(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div className="pos-modal-body">
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
                <span>Total Belanja: <strong>{formatIDR(historyCust.total_spent)}</strong></span>
                <span>Piutang Aktif: <strong style={{ color: Number(historyCust.open_ar) > 0 ? '#B91C1C' : '#15803D' }}>{formatIDR(historyCust.open_ar)}</strong></span>
                <span>Limit Piutang: <strong>{Number(historyCust.credit_limit) > 0 ? formatIDR(historyCust.credit_limit) : 'Tanpa Limit'}</strong></span>
              </div>
              {loadingHistory ? (
                <div style={{ padding: 20, textAlign: 'center', color: '#64748B' }}>Memuat riwayat transaksi...</div>
              ) : historyOrders.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: '#64748B' }}>Belum ada transaksi di toko ini.</div>
              ) : (
                <div className="pos-table-wrap" style={{ maxHeight: 340 }}>
                  <table className="pos-table">
                    <thead><tr><th>No. Nota &amp; Waktu</th><th style={{ textAlign: 'right' }}>Total</th><th style={{ textAlign: 'right' }}>Sisa Piutang</th><th>Status</th></tr></thead>
                    <tbody>
                      {historyOrders.map((o) => (
                        <tr key={o.id}>
                          <td>
                            <strong>{o.order_number}</strong>
                            <div style={{ fontSize: 11, color: '#64748B' }}>{formatDateTime(o.created_at)} {o.due_date ? `· Tempo: ${formatDate(o.due_date)}` : ''}</div>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatIDR(o.grand_total)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: Number(o.due_amount) > 0 ? '#B91C1C' : '#15803D' }}>{formatIDR(o.due_amount)}</td>
                          <td>
                            <span className={`pos-badge ${o.status === 'voided' ? 'pos-badge-danger' : o.payment_status === 'paid' ? 'pos-badge-success' : 'pos-badge-warn'}`}>
                              {o.status === 'voided' ? 'VOID' : o.payment_status.toUpperCase()}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="pos-modal-footer">
              <button type="button" className="pos-btn pos-btn-primary" onClick={() => setHistoryCust(null)}>Tutup</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
