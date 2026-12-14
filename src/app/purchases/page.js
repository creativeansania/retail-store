'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, Tag, CheckCircle2, X, Banknote } from 'lucide-react';
import Navbar from '@/components/Navbar';
import BarcodeLabelModal from '@/components/BarcodeLabelModal';
import { formatIDR, formatDate, formatDateTime, getSavedOutletId, saveOutletId } from '@/lib/clientUtils';

export default function PurchasesPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [outlets, setOutlets] = useState([]);
  const [selectedOutletId, setSelectedOutletId] = useState(null);
  const [tab, setTab] = useState('receive'); // 'receive' | 'history' | 'suppliers'

  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [canViewCost, setCanViewCost] = useState(false);

  // Receive form (with Quick Bulk Roll Entry!)
  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [payMethod, setPayMethod] = useState('transfer');
  const [poNotes, setPoNotes] = useState('');
  const [items, setItems] = useState([{ variant_id: '', roll_lengths: '', qty: '', dye_lot: '', cost_per_unit: '' }]);
  const [submitting, setSubmitting] = useState(false);
  const [printRolls, setPrintRolls] = useState([]);

  // AP Payment modal
  const [payPo, setPayPo] = useState(null);
  const [apAmount, setApAmount] = useState('');
  const [apMethod, setApMethod] = useState('transfer');
  const [apRef, setApRef] = useState('');

  // New supplier
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddr, setSupAddr] = useState('');

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    async function init() {
      const res = await fetch('/api/auth/me');
      if (res.status === 401) { router.replace('/login'); return; }
      const d = await res.json();
      setUser(d.user);
      setOutlets(d.outlets || []);
      const saved = getSavedOutletId();
      let id = d.user?.outlet_id || null;
      if (d.user?.role === 'super_admin' && d.outlets?.length) {
        id = d.outlets.find((o) => Number(o.id) === Number(saved))?.id || d.outlets[0].id;
      }
      if (id) { setSelectedOutletId(id); saveOutletId(id); }
    }
    init();
  }, [router]);

  const loadData = useCallback(async (outletId) => {
    if (!outletId) return;
    const [pRes, sRes, poRes] = await Promise.all([
      fetch(`/api/products?outlet_id=${outletId}`),
      fetch('/api/suppliers'),
      fetch(`/api/purchases?outlet_id=${outletId}`)
    ]);
    if (pRes.ok) { const d = await pRes.json(); setProducts(d.items || []); setCanViewCost(Boolean(d.can_view_cost)); }
    if (sRes.ok) { const d = await sRes.json(); setSuppliers(d.suppliers || []); }
    if (poRes.ok) { const d = await poRes.json(); setPurchases(d.purchases || []); }
  }, []);

  useEffect(() => {
    if (selectedOutletId) loadData(selectedOutletId);
  }, [selectedOutletId, loadData]);

  async function handleSubmitReceive(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outlet_id: selectedOutletId,
          supplier_id: supplierId ? Number(supplierId) : null,
          invoice_ref: invoiceRef,
          due_date: dueDate || null,
          paid_amount: paidAmount !== '' ? Number(paidAmount) : undefined,
          payment_method: payMethod,
          notes: poNotes,
          items
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast(`Barang masuk ${data.purchase.purchase_number} tersimpan! (${(data.created_rolls || []).length} roll baru dibuat)`, 'success');
      if (data.created_rolls?.length > 0) {
        setPrintRolls(data.created_rolls);
      }
      setItems([{ variant_id: '', roll_lengths: '', qty: '', dye_lot: '', cost_per_unit: '' }]);
      setInvoiceRef('');
      setPaidAmount('');
      setPoNotes('');
      loadData(selectedOutletId);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePayAp(e) {
    e.preventDefault();
    const res = await fetch(`/api/purchases/${payPo.id}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: Number(apAmount), payment_method: apMethod, payment_ref: apRef })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Pembayaran hutang supplier tercatat!', 'success');
    setPayPo(null);
    setApAmount('');
    setApRef('');
    loadData(selectedOutletId);
  }

  async function handleAddSupplier(e) {
    e.preventDefault();
    const res = await fetch('/api/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: supName, phone: supPhone, address: supAddr })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Supplier ditambahkan!', 'success');
    setSupName(''); setSupPhone(''); setSupAddr('');
    loadData(selectedOutletId);
  }

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Pembelian Supplier, Barang Masuk &amp; Hutang (AP)</h1>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
              Input cepat banyak roll sekaligus (Packing List), otomatis generate barcode roll siap cetak, &amp; catat hutang supplier.
            </p>
          </div>

          <div className="pos-tabs">
            <button type="button" className={`pos-tab-btn ${tab === 'receive' ? 'active' : ''}`} onClick={() => setTab('receive')}>Barang Masuk (Quick Bulk Roll)</button>
            <button type="button" className={`pos-tab-btn ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>Riwayat &amp; Hutang Supplier ({purchases.length})</button>
            <button type="button" className={`pos-tab-btn ${tab === 'suppliers' ? 'active' : ''}`} onClick={() => setTab('suppliers')}>Master Supplier ({suppliers.length})</button>
          </div>

          {tab === 'receive' && (
            <form className="pos-card" onSubmit={handleSubmitReceive} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                <div>
                  <label className="pos-label">Supplier</label>
                  <select className="pos-select" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
                    <option value="">-- Pilih Supplier --</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="pos-label">No. Surat Jalan / Invoice Supplier</label>
                  <input className="pos-input" value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} placeholder="SJ-2026-001" />
                </div>
                {canViewCost && (
                  <>
                    <div>
                      <label className="pos-label">Dibayar Sekarang (Kosongkan = Lunas)</label>
                      <input type="number" className="pos-input" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} placeholder="0 jika Tempo Penuh" />
                    </div>
                    <div>
                      <label className="pos-label">Jatuh Tempo (Jika Hutang)</label>
                      <input type="date" className="pos-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                    </div>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 14 }}>Daftar Kain / Roll Masuk</strong>
                <button type="button" className="pos-btn pos-btn-sm pos-btn-primary" onClick={() => setItems((prev) => [...prev, { variant_id: '', roll_lengths: '', qty: '', dye_lot: '', cost_per_unit: '' }])}>
                  <Plus size={14} /> Tambah Baris Kain
                </button>
              </div>

              {items.map((it, idx) => {
                const prod = products.find((p) => String(p.id) === String(it.variant_id));
                const isBulk = prod?.tracking_type === 'bulk';
                return (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: canViewCost ? '2fr 2fr 120px 130px auto' : '2fr 2fr 140px auto', gap: 8, alignItems: 'end', padding: 10, background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div>
                      <label className="pos-label">Kain &amp; Warna</label>
                      <select className="pos-select" value={it.variant_id} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, variant_id: e.target.value } : x)))} required>
                        <option value="">-- Pilih Kain --</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.base_uom})</option>)}
                      </select>
                    </div>
                    {isBulk ? (
                      <div>
                        <label className="pos-label">Berat Masuk (Kg)</label>
                        <input type="number" step="any" className="pos-input" placeholder="12.5" value={it.qty} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))} required />
                      </div>
                    ) : (
                      <div>
                        <label className="pos-label">Panjang Tiap Roll ({prod?.base_uom || 'yd'}, pisah koma/spasi)</label>
                        <input className="pos-input" placeholder="60, 58.5, 61, 59.5, 60" value={it.roll_lengths} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, roll_lengths: e.target.value } : x)))} required />
                      </div>
                    )}
                    <div>
                      <label className="pos-label">Dye Lot / Batch</label>
                      <input className="pos-input" placeholder="LOT-01" value={it.dye_lot} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, dye_lot: e.target.value } : x)))} />
                    </div>
                    {canViewCost && (
                      <div>
                        <label className="pos-label">HPP / {prod?.base_uom || 'sat'}</label>
                        <input type="number" className="pos-input" placeholder="16500" value={it.cost_per_unit} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, cost_per_unit: e.target.value } : x)))} />
                      </div>
                    )}
                    {items.length > 1 && (
                      <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })}

              <button type="submit" disabled={submitting} className="pos-btn pos-btn-teal" style={{ height: 44, alignSelf: 'flex-start' }}>
                <CheckCircle2 size={16} /> {submitting ? 'Memproses...' : 'Simpan Barang Masuk & Generate Barcode Roll'}
              </button>
            </form>
          )}

          {tab === 'history' && (
            <div className="pos-card">
              <div className="pos-table-wrap">
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th>No. PO &amp; Tanggal</th>
                      <th>Supplier &amp; Ref</th>
                      <th>Ringkasan Item</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>Total / Dibayar / Sisa AP</th>}
                      <th>Status</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>Aksi</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.map((po) => (
                      <tr key={po.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{po.purchase_number}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B' }}>{formatDateTime(po.created_at)}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{po.supplier_name}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B' }}>{po.invoice_ref || '-'} {po.due_date ? `· Tempo: ${formatDate(po.due_date)}` : ''}</div>
                        </td>
                        <td style={{ fontSize: 12 }}>
                          {(po.lines || []).map((l) => (
                            <div key={l.id}>{l.variant_name}: <strong>{l.roll_count > 0 ? `${l.roll_count} roll (` : ''}{l.total_qty} {l.uom}{l.roll_count > 0 ? ')' : ''}</strong></div>
                          ))}
                        </td>
                        {canViewCost && (
                          <td style={{ textAlign: 'right', fontSize: 12.5 }}>
                            <div><strong>{formatIDR(po.total_amount)}</strong></div>
                            <div style={{ color: '#15803D' }}>Bayar: {formatIDR(po.paid_amount)}</div>
                            {Number(po.due_amount) > 0 && <div style={{ color: '#B91C1C', fontWeight: 700 }}>Hutang: {formatIDR(po.due_amount)}</div>}
                          </td>
                        )}
                        <td>
                          <span className={`pos-badge ${po.payment_status === 'paid' ? 'pos-badge-success' : po.payment_status === 'partial' ? 'pos-badge-warn' : 'pos-badge-danger'}`}>
                            {po.payment_status.toUpperCase()}
                          </span>
                        </td>
                        {canViewCost && (
                          <td style={{ textAlign: 'right' }}>
                            {Number(po.due_amount) > 0 && (
                              <button type="button" className="pos-btn pos-btn-sm pos-btn-teal" onClick={() => { setPayPo(po); setApAmount(String(po.due_amount)); }}>
                                <Banknote size={13} /> Bayar Hutang
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'suppliers' && (
            <div style={{ display: 'grid', gridTemplateColumns: '360px 1fr', gap: 16 }}>
              <form className="pos-card" onSubmit={handleAddSupplier} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong style={{ fontSize: 15 }}>Tambah Supplier Baru</strong>
                <div><label className="pos-label">Nama Supplier</label><input className="pos-input" value={supName} onChange={(e) => setSupName(e.target.value)} required /></div>
                <div><label className="pos-label">No. Telp / WA</label><input className="pos-input" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} /></div>
                <div><label className="pos-label">Alamat</label><input className="pos-input" value={supAddr} onChange={(e) => setSupAddr(e.target.value)} /></div>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan Supplier</button>
              </form>
              <div className="pos-card">
                <table className="pos-table">
                  <thead><tr><th>Kode</th><th>Nama Supplier</th><th>Telp</th><th>Alamat</th></tr></thead>
                  <tbody>
                    {suppliers.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{s.code}</td>
                        <td style={{ fontWeight: 700 }}>{s.name}</td>
                        <td>{s.phone || '-'}</td>
                        <td>{s.address || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {payPo && (
        <div className="pos-modal-backdrop" onClick={() => setPayPo(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Bayar Hutang Supplier — {payPo.purchase_number}</span>
              <button type="button" onClick={() => setPayPo(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handlePayAp}>
              <div className="pos-modal-body">
                <div>Sisa Hutang ke <strong>{payPo.supplier_name}</strong>: <strong style={{ color: '#B91C1C' }}>{formatIDR(payPo.due_amount)}</strong></div>
                <div><label className="pos-label">Nominal Bayar (Rp)</label><input type="number" className="pos-input" value={apAmount} onChange={(e) => setApAmount(e.target.value)} required /></div>
                <div>
                  <label className="pos-label">Metode</label>
                  <select className="pos-select" value={apMethod} onChange={(e) => setApMethod(e.target.value)}>
                    <option value="transfer">Transfer Bank</option>
                    <option value="cash">Tunai</option>
                  </select>
                </div>
                <div><label className="pos-label">No. Ref / Bukti</label><input className="pos-input" value={apRef} onChange={(e) => setApRef(e.target.value)} /></div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setPayPo(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-teal">Simpan Pembayaran</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BarcodeLabelModal rolls={printRolls} onClose={() => setPrintRolls([])} />
      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
