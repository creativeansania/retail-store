'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Trash2, CheckCircle2, X, Banknote, PackageCheck, Clock, Eye, Edit3, Tag, Search } from 'lucide-react';
import Navbar from '@/components/Navbar';
import BarcodeLabelModal from '@/components/BarcodeLabelModal';
import CurrencyInput from '@/components/CurrencyInput';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';
import { formatIDR, formatDate, formatDateTime } from '@/lib/clientUtils';

export default function PurchasesPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();
  const [tab, setTab] = useState('create'); // 'create' | 'receive' | 'history' | 'suppliers'

  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [poTotal, setPoTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [poPage, setPoPage] = useState(1);
  const [poPageSize, setPoPageSize] = useState(20);
  const [poSearch, setPoSearch] = useState('');
  const [poFromDate, setPoFromDate] = useState('');
  const [poToDate, setPoToDate] = useState('');
  const [supPage, setSupPage] = useState(1);
  const [supPageSize, setSupPageSize] = useState(20);
  const [canViewCost, setCanViewCost] = useState(false);

  // Stage 1: Create PO form (Does NOT add stock until Goods Receipt!)
  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [payMethod, setPayMethod] = useState('transfer');
  const [poNotes, setPoNotes] = useState('');
  const [items, setItems] = useState([{ variant_id: '', roll_lengths: '', qty: '', dye_lot: '', cost_per_unit: '' }]);
  const [submitting, setSubmitting] = useState(false);

  // Stage 2: Goods Receipt Modal (Supports Partial Receiving #8)
  const [receivePo, setReceivePo] = useState(null);
  const [receiveLines, setReceiveLines] = useState([]);
  const [receiveNotes, setReceiveNotes] = useState('');
  const [markComplete, setMarkComplete] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [printRolls, setPrintRolls] = useState([]);

  // AP Payment modal
  const [payPo, setPayPo] = useState(null);
  const [apAmount, setApAmount] = useState('');
  const [apMethod, setApMethod] = useState('transfer');
  const [apRef, setApRef] = useState('');

  // New & Edit supplier
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddr, setSupAddr] = useState('');
  const [editSup, setEditSup] = useState(null);

  // PO Detail & Edit PO modals
  const [detailPo, setDetailPo] = useState(null);
  const [detailRolls, setDetailRolls] = useState([]);
  const [editPo, setEditPo] = useState(null);

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const loadMaster = useCallback(async (outletId) => {
    if (!outletId) return;
    const [pRes, sRes] = await Promise.all([
      fetch(`/api/products?outlet_id=${outletId}`),
      fetch('/api/suppliers')
    ]);
    if (pRes.ok) { const d = await pRes.json(); setProducts(d.items || []); setCanViewCost(Boolean(d.can_view_cost)); }
    if (sRes.ok) { const d = await sRes.json(); setSuppliers(d.suppliers || []); }
  }, []);

  const loadPurchases = useCallback(async (outletId, statusFilter = 'all', p = 1, ps = 20, q = '', from = '', to = '') => {
    if (!outletId) return;
    const qs = new URLSearchParams({
      outlet_id: String(outletId),
      receive_status: statusFilter,
      page: String(p),
      page_size: String(ps)
    });
    if (q.trim()) qs.set('search', q.trim());
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const res = await fetch(`/api/purchases?${qs.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setPurchases(d.purchases || []);
      setPoTotal(Number(d.total || 0));
      setPendingCount(Number(d.pending_count || 0));
      setCanViewCost(Boolean(d.can_view_cost));
    }
  }, []);

  useEffect(() => {
    if (selectedOutletId) loadMaster(selectedOutletId);
  }, [selectedOutletId, loadMaster]);

  useEffect(() => {
    setPoPage(1);
  }, [selectedOutletId, tab, poSearch, poFromDate, poToDate]);

  useEffect(() => {
    if (!selectedOutletId) return;
    const statusFilter = tab === 'receive' ? 'pending' : 'all';
    const t = setTimeout(() => {
      loadPurchases(selectedOutletId, statusFilter, poPage, poPageSize, poSearch, poFromDate, poToDate);
    }, poSearch ? 220 : 0);
    return () => clearTimeout(t);
  }, [selectedOutletId, tab, poPage, poPageSize, poSearch, poFromDate, poToDate, loadPurchases]);

  const pagedSuppliers = useMemo(() => {
    const start = (supPage - 1) * supPageSize;
    return suppliers.slice(start, start + supPageSize);
  }, [suppliers, supPage, supPageSize]);

  // Live PO total preview (for super_admin)
  const poEstimatedTotal = useMemo(() => {
    let total = 0;
    for (const it of items) {
      const prod = products.find((p) => String(p.id) === String(it.variant_id));
      const cost = Number(it.cost_per_unit || 0);
      if (!prod || cost <= 0) continue;
      if (prod.tracking_type === 'bulk') {
        total += Number(it.qty || 0) * cost;
      } else {
        const sumLen = String(it.roll_lengths || '')
          .split(/[,;\s]+/)
          .map((s) => Number(s.trim()))
          .filter((n) => n > 0)
          .reduce((a, b) => a + b, 0);
        total += sumLen * cost;
      }
    }
    return Math.round(total);
  }, [items, products]);

  async function handleSubmitPo(e) {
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
      showToast(
        `PO ${data.purchase.purchase_number} dibuat (Menunggu Penerimaan). Stok belum masuk gudang sampai barang diterima.`,
        'success'
      );
      setItems([{ variant_id: '', roll_lengths: '', qty: '', dye_lot: '', cost_per_unit: '' }]);
      setInvoiceRef('');
      setPaidAmount('');
      setPoNotes('');
      setTab('receive');
      loadPurchases(selectedOutletId, 'pending', 1, poPageSize);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function openReceiveModal(po) {
    setReceivePo(po);
    setReceiveNotes('');
    setMarkComplete(false);
    setReceiveLines(
      (po.lines || []).map((l) => {
        const isBulk = l.uom === 'kg';
        const prevRec = Number(l.received_qty || 0);
        const remQty = Math.max(0, Math.round((Number(l.total_qty || 0) - prevRec) * 1000) / 1000);
        const planned =
          prevRec <= 0 && Array.isArray(l.planned_roll_lengths) && l.planned_roll_lengths.length > 0
            ? l.planned_roll_lengths.join(', ')
            : !isBulk && prevRec <= 0 && Number(l.total_qty) > 0
            ? String(l.total_qty)
            : '';
        return {
          line_id: l.id,
          variant_name: l.variant_name,
          uom: l.uom,
          is_bulk: isBulk,
          planned_qty: Number(l.total_qty || 0),
          planned_roll_count: Number(l.roll_count || 0),
          already_received_qty: prevRec,
          already_received_rolls: Number(l.received_roll_count || 0),
          remaining_qty: remQty,
          roll_lengths: planned,
          qty: isBulk && remQty > 0 ? String(remQty) : '',
          dye_lot: l.dye_lot || '',
          cost_per_unit: l.cost_per_unit !== undefined && l.cost_per_unit !== null ? String(l.cost_per_unit) : ''
        };
      })
    );
  }

  async function handleConfirmReceive(e) {
    e.preventDefault();
    if (!receivePo) return;
    setReceiving(true);
    try {
      const res = await fetch(`/api/purchases/${receivePo.id}/receive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          receive_notes: receiveNotes,
          mark_complete: markComplete,
          lines: receiveLines.map((l) => ({
            line_id: l.line_id,
            roll_lengths: l.is_bulk ? undefined : l.roll_lengths,
            qty: l.is_bulk ? Number(l.qty || 0) : undefined,
            dye_lot: l.dye_lot,
            ...(canViewCost && l.cost_per_unit !== '' ? { cost_per_unit: Number(l.cost_per_unit) } : {})
          }))
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const stLabel = data.purchase?.receive_status === 'partial' ? 'Penerimaan Sebagian (Partial)' : 'Penerimaan Selesai';
      showToast(
        `${stLabel} ${receivePo.purchase_number}! (${(data.created_rolls || []).length} roll masuk gudang & HPP Average diperbarui)`,
        'success'
      );
      if (data.created_rolls?.length > 0) {
        setPrintRolls(data.created_rolls);
      }
      setReceivePo(null);
      loadPurchases(selectedOutletId, tab === 'receive' ? 'pending' : 'all', poPage, poPageSize, poSearch, poFromDate, poToDate);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setReceiving(false);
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
    loadPurchases(selectedOutletId, tab === 'receive' ? 'pending' : 'all', poPage, poPageSize, poSearch, poFromDate, poToDate);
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
    loadMaster(selectedOutletId);
  }

  async function handleUpdateSupplier(e) {
    e.preventDefault();
    if (!editSup) return;
    const res = await fetch('/api/suppliers', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editSup)
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Data supplier diperbarui!', 'success');
    setEditSup(null);
    loadMaster(selectedOutletId);
  }

  async function handleDeleteSupplier(s) {
    if (!window.confirm(`Hapus / nonaktifkan supplier "${s.name}"?`)) return;
    const res = await fetch(`/api/suppliers?id=${s.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Supplier dihapus!', 'success');
    loadMaster(selectedOutletId);
  }

  async function openDetailPo(po) {
    setDetailPo(po);
    setDetailRolls([]);
    const res = await fetch(`/api/purchases/${po.id}`);
    if (res.ok) {
      const d = await res.json();
      setDetailPo(d.purchase || po);
      setDetailRolls(d.rolls || []);
    }
  }

  async function handleSaveEditPo(e) {
    e.preventDefault();
    if (!editPo) return;
    const res = await fetch(`/api/purchases/${editPo.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        supplier_id: editPo.supplier_id ? Number(editPo.supplier_id) : null,
        invoice_ref: editPo.invoice_ref,
        due_date: editPo.due_date || null,
        notes: editPo.notes
      })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('PO berhasil diperbarui!', 'success');
    setEditPo(null);
    loadPurchases(selectedOutletId, tab === 'receive' ? 'pending' : 'all', poPage, poPageSize, poSearch, poFromDate, poToDate);
  }

  async function handleDeletePo(po) {
    if (!window.confirm(`Batalkan & hapus PO ${po.purchase_number}? (Stok belum masuk gudang)`)) return;
    const res = await fetch(`/api/purchases/${po.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast(`PO ${po.purchase_number} berhasil dibatalkan!`, 'success');
    loadPurchases(selectedOutletId, tab === 'receive' ? 'pending' : 'all', poPage, poPageSize, poSearch, poFromDate, poToDate);
  }

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Pembelian (PO), Penerimaan Gudang &amp; Hutang (AP)</h1>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
              Tahap 1: Buat PO Pembelian → Tahap 2: Konfirmasi Penerimaan Barang saat kain tiba agar stok masuk gudang, barcode roll terbit, &amp; HPP Average dihitung.
            </p>
          </div>

          <div className="pos-tabs">
            <button type="button" className={`pos-tab-btn ${tab === 'create' ? 'active' : ''}`} onClick={() => setTab('create')}>
              1. Buat PO Pembelian
            </button>
            <button type="button" className={`pos-tab-btn ${tab === 'receive' ? 'active' : ''}`} onClick={() => setTab('receive')}>
              2. Penerimaan Barang ({pendingCount} Menunggu)
            </button>
            <button type="button" className={`pos-tab-btn ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
              Riwayat PO &amp; Hutang {tab === 'history' ? `(${poTotal})` : ''}
            </button>
            <button type="button" className={`pos-tab-btn ${tab === 'suppliers' ? 'active' : ''}`} onClick={() => setTab('suppliers')}>
              Master Supplier ({suppliers.length})
            </button>
          </div>

          {/* TAB 1: CREATE PO */}
          {tab === 'create' && (
            <form className="pos-card" onSubmit={handleSubmitPo} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ padding: '9px 12px', borderRadius: 8, background: '#FEF3C7', color: '#92400E', fontSize: 12.5, fontWeight: 600 }}>
                PO yang dibuat berstatus <strong>Menunggu Penerimaan</strong>. Qty gudang &amp; barcode roll baru bertambah setelah dikonfirmasi pada tab <strong>2. Penerimaan Barang</strong>.
              </div>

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
                      <label className="pos-label">Dibayar Sekarang / DP (Kosong = Lunas)</label>
                      <CurrencyInput className="pos-input" value={paidAmount} onValueChange={setPaidAmount} placeholder="0 jika Tempo Penuh" />
                    </div>
                    <div>
                      <label className="pos-label">Jatuh Tempo (Jika Hutang)</label>
                      <input type="date" className="pos-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                    </div>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 14 }}>Daftar Kain / Roll Dipesan</strong>
                <button type="button" className="pos-btn pos-btn-sm pos-btn-primary" onClick={() => setItems((prev) => [...prev, { variant_id: '', roll_lengths: '', qty: '', dye_lot: '', cost_per_unit: '' }])}>
                  <Plus size={14} /> Tambah Baris Kain
                </button>
              </div>

              {items.map((it, idx) => {
                const prod = products.find((p) => String(p.id) === String(it.variant_id));
                const isBulk = prod?.tracking_type === 'bulk';
                return (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: canViewCost ? '2fr 2fr 120px 150px auto' : '2fr 2fr 140px auto', gap: 8, alignItems: 'end', padding: 10, background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div>
                      <label className="pos-label">Kain &amp; Warna</label>
                      <select className="pos-select" value={it.variant_id} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, variant_id: e.target.value } : x)))} required>
                        <option value="">-- Pilih Kain --</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.base_uom})</option>)}
                      </select>
                    </div>
                    {isBulk ? (
                      <div>
                        <label className="pos-label">Berat Pesan (Kg)</label>
                        <input type="number" step="any" className="pos-input" placeholder="12.5" value={it.qty} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))} required />
                      </div>
                    ) : (
                      <div>
                        <label className="pos-label">Panjang Tiap Roll ({prod?.base_uom || 'yd'}, pisah koma/spasi)</label>
                        <input className="pos-input" placeholder="60, 58.5, 61, 59.5, 60" value={it.roll_lengths} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, roll_lengths: e.target.value } : x)))} required />
                      </div>
                    )}
                    <div>
                      <label className="pos-label">Kode Lot / Batch</label>
                      <input className="pos-input" placeholder="LOT-01" value={it.dye_lot} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, dye_lot: e.target.value } : x)))} />
                    </div>
                    {canViewCost && (
                      <div>
                        <label className="pos-label">Harga Beli / {prod?.base_uom || 'sat'}</label>
                        <CurrencyInput className="pos-input" placeholder="16.500" value={it.cost_per_unit} onValueChange={(raw) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, cost_per_unit: raw } : x)))} />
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

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <button type="submit" disabled={submitting} className="pos-btn pos-btn-primary" style={{ height: 44 }}>
                  <CheckCircle2 size={16} /> {submitting ? 'Menyimpan PO...' : 'Simpan PO Pembelian (Belum Masuk Gudang)'}
                </button>
                {canViewCost && poEstimatedTotal > 0 && (
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#016368' }}>
                    Estimasi Total PO: {formatIDR(poEstimatedTotal)}
                  </div>
                )}
              </div>
            </form>
          )}

          {/* TAB 2: GOODS RECEIPT (PENDING POs) */}
          {tab === 'receive' && (
            <div className="pos-card">
              <strong style={{ fontSize: 15, display: 'block', marginBottom: 10 }}>
                Daftar PO Menunggu / Sebagian Diterima ({pendingCount})
              </strong>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                <div className="pos-search-box" style={{ flex: 1, minWidth: 200, maxWidth: 340 }}>
                  <Search size={14} className="pos-search-icon" />
                  <input className="pos-search-input" placeholder="Cari no. PO, supplier, surat jalan..." value={poSearch} onChange={(e) => setPoSearch(e.target.value)} />
                </div>
                <input type="date" className="pos-input" style={{ width: 140 }} value={poFromDate} onChange={(e) => setPoFromDate(e.target.value)} />
                <span style={{ fontSize: 12, color: '#64748B' }}>s/d</span>
                <input type="date" className="pos-input" style={{ width: 140 }} value={poToDate} onChange={(e) => setPoToDate(e.target.value)} />
                {(poSearch || poFromDate || poToDate) && (
                  <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setPoSearch(''); setPoFromDate(''); setPoToDate(''); }}>Reset</button>
                )}
              </div>
              <div className="pos-table-wrap">
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th>No. PO &amp; Tanggal</th>
                      <th>Supplier &amp; Ref</th>
                      <th>Item Dipesan</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>Total PO</th>}
                      <th style={{ textAlign: 'right' }}>Aksi Penerimaan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.length === 0 ? (
                      <tr>
                        <td colSpan={canViewCost ? 5 : 4} style={{ textAlign: 'center', padding: 28, color: '#64748B' }}>
                          Tidak ada PO yang menunggu penerimaan barang.
                        </td>
                      </tr>
                    ) : (
                      purchases.map((po) => (
                        <tr key={po.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{po.purchase_number}</div>
                            <div style={{ fontSize: 11.5, color: '#64748B' }}>{formatDateTime(po.created_at)}</div>
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{po.supplier_name}</div>
                            <div style={{ fontSize: 11.5, color: '#64748B' }}>{po.invoice_ref || '-'}</div>
                          </td>
                          <td style={{ fontSize: 12 }}>
                            {(po.lines || []).map((l) => (
                              <div key={l.id}>
                                {l.variant_name}: <strong>{l.roll_count > 0 ? `${l.roll_count} roll (` : ''}{l.total_qty} {l.uom}{l.roll_count > 0 ? ')' : ''}</strong>
                                {Number(l.received_qty || 0) > 0 && (
                                  <span style={{ color: '#016368', marginLeft: 4 }}>
                                    (Sudah terima: {l.received_qty} {l.uom})
                                  </span>
                                )}
                              </div>
                            ))}
                            {po.receive_status === 'partial' && (
                              <span className="pos-badge pos-badge-teal" style={{ marginTop: 4 }}>SEBAGIAN DITERIMA</span>
                            )}
                          </td>
                          {canViewCost && (
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatIDR(po.total_amount)}</td>
                          )}
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: 5 }}>
                              <button type="button" className="pos-btn pos-btn-sm pos-btn-teal" onClick={() => openReceiveModal(po)}>
                                <PackageCheck size={14} /> {po.receive_status === 'partial' ? 'Terima Susulan' : 'Terima'}
                              </button>
                              {po.receive_status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    className="pos-btn pos-btn-sm"
                                    title="Edit PO"
                                    onClick={() => setEditPo({ id: po.id, purchase_number: po.purchase_number, supplier_id: po.supplier_id || '', invoice_ref: po.invoice_ref || '', due_date: po.due_date || '', notes: po.notes || '' })}
                                  >
                                    <Edit3 size={13} /> Edit
                                  </button>
                                  <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} title="Batal / Hapus PO" onClick={() => handleDeletePo(po)}>
                                    <Trash2 size={13} /> Batal
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination page={poPage} pageSize={poPageSize} total={poTotal} onPageChange={setPoPage} onPageSizeChange={setPoPageSize} />
            </div>
          )}

          {/* TAB 3: HISTORY & AP */}
          {tab === 'history' && (
            <div className="pos-card">
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                <div className="pos-search-box" style={{ flex: 1, minWidth: 200, maxWidth: 340 }}>
                  <Search size={14} className="pos-search-icon" />
                  <input className="pos-search-input" placeholder="Cari no. PO, supplier, surat jalan..." value={poSearch} onChange={(e) => setPoSearch(e.target.value)} />
                </div>
                <input type="date" className="pos-input" style={{ width: 140 }} value={poFromDate} onChange={(e) => setPoFromDate(e.target.value)} />
                <span style={{ fontSize: 12, color: '#64748B' }}>s/d</span>
                <input type="date" className="pos-input" style={{ width: 140 }} value={poToDate} onChange={(e) => setPoToDate(e.target.value)} />
                {(poSearch || poFromDate || poToDate) && (
                  <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setPoSearch(''); setPoFromDate(''); setPoToDate(''); }}>Reset</button>
                )}
              </div>
              <div className="pos-table-wrap">
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th>No. PO &amp; Tanggal</th>
                      <th>Supplier &amp; Ref</th>
                      <th>Ringkasan Item</th>
                      <th>Penerimaan</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>Total / Dibayar / Sisa AP</th>}
                      <th>Pembayaran</th>
                      <th style={{ textAlign: 'right' }}>Aksi</th>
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
                            <div key={l.id}>
                              {l.variant_name}: <strong>{l.roll_count > 0 ? `${l.roll_count} roll (` : ''}{l.total_qty} {l.uom}{l.roll_count > 0 ? ')' : ''}</strong>
                              {po.receive_status === 'received' && Number(l.received_qty) > 0 && Number(l.received_qty) !== Number(l.total_qty) && (
                                <span style={{ color: '#016368' }}> (Diterima: {l.received_qty} {l.uom})</span>
                              )}
                            </div>
                          ))}
                        </td>
                        <td>
                          {po.receive_status === 'received' ? (
                            <div>
                              <span className="pos-badge pos-badge-success"><PackageCheck size={11} /> Diterima</span>
                              {po.received_at && <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>{formatDateTime(po.received_at)}</div>}
                            </div>
                          ) : po.receive_status === 'partial' ? (
                            <div>
                              <span className="pos-badge pos-badge-teal"><PackageCheck size={11} /> Sebagian</span>
                              {po.received_at && <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>{formatDateTime(po.received_at)}</div>}
                            </div>
                          ) : (
                            <span className="pos-badge pos-badge-warn"><Clock size={11} /> Menunggu</span>
                          )}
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
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 5 }}>
                            <button type="button" className="pos-btn pos-btn-sm" onClick={() => openDetailPo(po)}>
                              <Eye size={13} /> Detail
                            </button>
                            {po.receive_status !== 'received' && (
                              <button type="button" className="pos-btn pos-btn-sm pos-btn-primary" onClick={() => openReceiveModal(po)}>
                                <PackageCheck size={13} /> {po.receive_status === 'partial' ? 'Susulan' : 'Terima'}
                              </button>
                            )}
                            {po.receive_status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  className="pos-btn pos-btn-sm"
                                  onClick={() => setEditPo({ id: po.id, purchase_number: po.purchase_number, supplier_id: po.supplier_id || '', invoice_ref: po.invoice_ref || '', due_date: po.due_date || '', notes: po.notes || '' })}
                                >
                                  <Edit3 size={13} /> Edit
                                </button>
                                <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => handleDeletePo(po)}>
                                  <Trash2 size={13} /> Batal
                                </button>
                              </>
                            )}
                            {canViewCost && Number(po.due_amount) > 0 && (
                              <button type="button" className="pos-btn pos-btn-sm pos-btn-teal" onClick={() => { setPayPo(po); setApAmount(String(po.due_amount)); }}>
                                <Banknote size={13} /> Bayar Hutang
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={poPage} pageSize={poPageSize} total={poTotal} onPageChange={setPoPage} onPageSizeChange={setPoPageSize} />
            </div>
          )}

          {/* TAB 4: SUPPLIERS */}
          {tab === 'suppliers' && (
            <div className="pos-two-col">
              <form className="pos-card" onSubmit={handleAddSupplier} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong style={{ fontSize: 15 }}>Tambah Supplier Baru</strong>
                <div><label className="pos-label">Nama Supplier</label><input className="pos-input" value={supName} onChange={(e) => setSupName(e.target.value)} required /></div>
                <div><label className="pos-label">No. Telp / WA</label><input className="pos-input" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} /></div>
                <div><label className="pos-label">Alamat</label><input className="pos-input" value={supAddr} onChange={(e) => setSupAddr(e.target.value)} /></div>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan Supplier</button>
              </form>
              <div className="pos-card">
                <table className="pos-table">
                  <thead><tr><th>Kode</th><th>Nama Supplier</th><th>Telp</th><th>Alamat</th><th style={{ textAlign: 'right' }}>Aksi</th></tr></thead>
                  <tbody>
                    {pagedSuppliers.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{s.code}</td>
                        <td style={{ fontWeight: 700 }}>{s.name}</td>
                        <td>{s.phone || '-'}</td>
                        <td>{s.address || '-'}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 5 }}>
                            <button type="button" className="pos-btn pos-btn-sm" onClick={() => setEditSup({ id: s.id, code: s.code, name: s.name, phone: s.phone || '', address: s.address || '' })}>
                              <Edit3 size={13} /> Edit
                            </button>
                            <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => handleDeleteSupplier(s)}>
                              <Trash2 size={13} /> Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination page={supPage} pageSize={supPageSize} total={suppliers.length} onPageChange={setSupPage} onPageSizeChange={setSupPageSize} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* GOODS RECEIPT VERIFICATION MODAL */}
      {receivePo && (
        <div className="pos-modal-backdrop" onClick={() => !receiving && setReceivePo(null)}>
          <div className="pos-modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Konfirmasi Penerimaan Barang — {receivePo.purchase_number}</span>
              <button type="button" onClick={() => !receiving && setReceivePo(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleConfirmReceive}>
              <div className="pos-modal-body">
                <div style={{ fontSize: 13, color: '#475569' }}>
                  Supplier: <strong>{receivePo.supplier_name}</strong> · Mendukung <strong>penerimaan sebagian (parsial)</strong>. Isi panjang roll / berat yang tiba pada kiriman kali ini saja (kosongkan baris yang belum tiba).
                </div>

                {receiveLines.map((l, idx) => (
                  <div key={l.line_id} className="pos-card" style={{ background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <strong style={{ fontSize: 13.5 }}>{l.variant_name}</strong>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <span className="pos-badge pos-badge-neutral">
                          Pesan: {l.planned_qty} {l.uom}
                        </span>
                        {l.already_received_qty > 0 && (
                          <span className="pos-badge pos-badge-success">
                            Sudah Terima: {l.already_received_qty} {l.uom}
                          </span>
                        )}
                        <span className="pos-badge pos-badge-warn">
                          Sisa: {l.remaining_qty} {l.uom}
                        </span>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: canViewCost ? '2fr 1fr 140px' : '2fr 1fr', gap: 8 }}>
                      {l.is_bulk ? (
                        <div>
                          <label className="pos-label">Berat Tiba Hari Ini (Kg, kosong = belum tiba)</label>
                          <input
                            type="number"
                            step="any"
                            className="pos-input"
                            placeholder="0"
                            value={l.qty}
                            onChange={(e) => setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))}
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="pos-label">Panjang Roll Tiba Hari Ini ({l.uom}, kosong = belum tiba)</label>
                          <input
                            className="pos-input"
                            placeholder="Contoh: 60, 58.5 (kosong jika belum datang)"
                            value={l.roll_lengths}
                            onChange={(e) => setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, roll_lengths: e.target.value } : x)))}
                          />
                        </div>
                      )}
                      <div>
                        <label className="pos-label">Kode Lot / Batch</label>
                        <input
                          className="pos-input"
                          value={l.dye_lot}
                          onChange={(e) => setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, dye_lot: e.target.value } : x)))}
                        />
                      </div>
                      {canViewCost && (
                        <div>
                          <label className="pos-label">Harga Beli / {l.uom}</label>
                          <CurrencyInput
                            className="pos-input"
                            placeholder="16.500"
                            value={l.cost_per_unit}
                            onValueChange={(raw) => setReceiveLines((prev) => prev.map((x, i) => (i === idx ? { ...x, cost_per_unit: raw } : x)))}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', color: '#5B3B53' }}>
                  <input type="checkbox" checked={markComplete} onChange={(e) => setMarkComplete(e.target.checked)} />
                  Tandai PO Selesai setelah penerimaan ini (tidak ada kiriman susulan lagi)
                </label>

                <div>
                  <label className="pos-label">Catatan Penerimaan (Opsional)</label>
                  <input className="pos-input" placeholder="Contoh: Semua roll kondisi baik, diterima via ekspedisi" value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} />
                </div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" disabled={receiving} onClick={() => setReceivePo(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-teal" disabled={receiving}>
                  <PackageCheck size={15} /> {receiving ? 'Memproses...' : 'Konfirmasi Terima & Masuk Gudang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AP PAYMENT MODAL */}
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
                <div><label className="pos-label">Nominal Bayar (Rp)</label><CurrencyInput className="pos-input" value={apAmount} onValueChange={setApAmount} required /></div>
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

      {/* PO DETAIL & REPRINT BARCODE ROLLS MODAL */}
      {detailPo && (
        <div className="pos-modal-backdrop" onClick={() => setDetailPo(null)}>
          <div className="pos-modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Detail PO — {detailPo.purchase_number}</span>
              <button type="button" onClick={() => setDetailPo(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div className="pos-modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
                <div>Supplier: <strong>{detailPo.supplier_name}</strong></div>
                <div>No. Ref / SJ: <strong>{detailPo.invoice_ref || '-'}</strong></div>
                <div>Dibuat: <strong>{formatDateTime(detailPo.created_at)}</strong> ({detailPo.created_by_name})</div>
                <div>Penerimaan: <strong>{detailPo.receive_status === 'received' ? `Diterima (${detailPo.received_by_name || '-'})` : 'Menunggu Penerimaan'}</strong></div>
              </div>
              {detailPo.notes && <div style={{ fontSize: 12.5, color: '#475569' }}>Catatan: {detailPo.notes}</div>}

              <div>
                <strong style={{ fontSize: 13.5, display: 'block', marginBottom: 6 }}>Item PO</strong>
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th>Kain</th>
                      <th>Lot</th>
                      <th style={{ textAlign: 'right' }}>Pesan</th>
                      <th style={{ textAlign: 'right' }}>Diterima</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>Subtotal</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(detailPo.lines || []).map((l) => (
                      <tr key={l.id}>
                        <td style={{ fontWeight: 600 }}>{l.variant_name}</td>
                        <td>{l.dye_lot || '-'}</td>
                        <td style={{ textAlign: 'right' }}>{l.total_qty} {l.uom}</td>
                        <td style={{ textAlign: 'right' }}>{l.received_qty || 0} {l.uom}</td>
                        {canViewCost && <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatIDR(l.subtotal)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {detailRolls.length > 0 && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong style={{ fontSize: 13.5 }}>Roll Fisik dari PO Ini ({detailRolls.length} roll)</strong>
                    <button type="button" className="pos-btn pos-btn-sm pos-btn-teal" onClick={() => setPrintRolls(detailRolls)}>
                      <Tag size={13} /> Cetak Semua Label Barcode ({detailRolls.length})
                    </button>
                  </div>
                  <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8 }}>
                    <table className="pos-table">
                      <thead><tr><th>Kode Roll</th><th>Kain</th><th style={{ textAlign: 'right' }}>Awal → Sisa</th><th>Status</th></tr></thead>
                      <tbody>
                        {detailRolls.map((r) => (
                          <tr key={r.id}>
                            <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{r.roll_code}</td>
                            <td>{r.variant_name}</td>
                            <td style={{ textAlign: 'right' }}>{r.initial_qty} → {r.remaining_qty} {r.uom}</td>
                            <td><span className="pos-badge pos-badge-neutral">{r.status}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            <div className="pos-modal-footer">
              <button type="button" className="pos-btn pos-btn-primary" onClick={() => setDetailPo(null)}>Tutup</button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PENDING PO MODAL */}
      {editPo && (
        <div className="pos-modal-backdrop" onClick={() => setEditPo(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Edit PO — {editPo.purchase_number}</span>
              <button type="button" onClick={() => setEditPo(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveEditPo}>
              <div className="pos-modal-body">
                <div>
                  <label className="pos-label">Supplier</label>
                  <select className="pos-select" value={editPo.supplier_id} onChange={(e) => setEditPo({ ...editPo, supplier_id: e.target.value })}>
                    <option value="">-- Pilih Supplier --</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div><label className="pos-label">No. Surat Jalan / Invoice Supplier</label><input className="pos-input" value={editPo.invoice_ref} onChange={(e) => setEditPo({ ...editPo, invoice_ref: e.target.value })} /></div>
                <div><label className="pos-label">Jatuh Tempo</label><input type="date" className="pos-input" value={editPo.due_date} onChange={(e) => setEditPo({ ...editPo, due_date: e.target.value })} /></div>
                <div><label className="pos-label">Catatan PO</label><textarea className="pos-textarea" rows={2} value={editPo.notes} onChange={(e) => setEditPo({ ...editPo, notes: e.target.value })} /></div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setEditPo(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan PO</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT SUPPLIER MODAL */}
      {editSup && (
        <div className="pos-modal-backdrop" onClick={() => setEditSup(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Edit Supplier — {editSup.code}</span>
              <button type="button" onClick={() => setEditSup(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleUpdateSupplier}>
              <div className="pos-modal-body">
                <div><label className="pos-label">Nama Supplier</label><input className="pos-input" value={editSup.name} onChange={(e) => setEditSup({ ...editSup, name: e.target.value })} required /></div>
                <div><label className="pos-label">No. Telp / WA</label><input className="pos-input" value={editSup.phone} onChange={(e) => setEditSup({ ...editSup, phone: e.target.value })} /></div>
                <div><label className="pos-label">Alamat</label><input className="pos-input" value={editSup.address} onChange={(e) => setEditSup({ ...editSup, address: e.target.value })} /></div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setEditSup(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan Perubahan</button>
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
