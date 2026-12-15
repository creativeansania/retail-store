'use client';

import { useState, useEffect, useCallback } from 'react';
import { Wallet, ArrowDownCircle, ArrowUpCircle, Building2, ShieldCheck, X, Edit3, Trash2, Search } from 'lucide-react';
import Navbar from '@/components/Navbar';
import CurrencyInput from '@/components/CurrencyInput';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';
import { formatIDR, formatDateTime } from '@/lib/clientUtils';

const EXPENSE_CATEGORIES = [
  'Plastik & Packing',
  'Makan / Minum Karyawan',
  'Listrik / Air / Internet',
  'Ongkir / Ekspedisi',
  'ATK & Perlengkapan Toko',
  'Kebersihan / Keamanan',
  'Lainnya'
];

const MAIN_CASH_CATEGORIES = [
  'Gaji Karyawan',
  'THR / Bonus Karyawan',
  'Sewa Ruko / Toko',
  'Pembelian Aset / Renovasi',
  'Pajak & Perizinan',
  'Listrik / Internet / Utilitas Besar',
  'Operasional Besar Lainnya',
  'Lainnya'
];

export default function CashPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();
  const [tab, setTab] = useState('petty'); // 'petty' | 'main' (main is super_admin only)

  const [transactions, setTransactions] = useState([]);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [pettyBalance, setPettyBalance] = useState(0);
  const [mainCashBalance, setMainCashBalance] = useState(0);
  const [canManageMainCash, setCanManageMainCash] = useState(false);

  // Kas Kecil / Operasional Toko form
  const [txType, setTxType] = useState('expense');
  const [fundingSource, setFundingSource] = useState('cash_drawer');
  const [category, setCategory] = useState('Plastik & Packing');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [receiptImage, setReceiptImage] = useState('');
  const [saving, setSaving] = useState(false);

  // Kas Besar (Super Admin Only) form
  const [mainTxType, setMainTxType] = useState('expense'); // 'expense' | 'main_cash_topup' | 'petty_topup'
  const [mainCategory, setMainCategory] = useState('Gaji Karyawan');
  const [mainAmount, setMainAmount] = useState('');
  const [mainDescription, setMainDescription] = useState('');
  const [mainReceiptImage, setMainReceiptImage] = useState('');
  const [savingMain, setSavingMain] = useState(false);
  const [previewReceipt, setPreviewReceipt] = useState(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [editTx, setEditTx] = useState(null);

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  }, []);

  const loadTx = useCallback(async (outletId, activeTab = 'petty', p = 1, ps = 20, q = '', from = '', to = '') => {
    if (!outletId) return;
    const scope = activeTab === 'main' ? 'main' : 'petty';
    const qs = new URLSearchParams({
      outlet_id: String(outletId),
      scope,
      page: String(p),
      page_size: String(ps)
    });
    if (q.trim()) qs.set('search', q.trim());
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const res = await fetch(`/api/cash-transactions?${qs.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setTransactions(d.transactions || []);
      setTotal(Number(d.total || 0));
      setPettyBalance(Number(d.petty_cash_balance || 0));
      setMainCashBalance(Number(d.main_cash_balance || 0));
      setCanManageMainCash(Boolean(d.can_manage_main_cash));
    }
  }, []);

  useEffect(() => {
    setPage(1);
  }, [selectedOutletId, tab, search, fromDate, toDate]);

  useEffect(() => {
    if (!selectedOutletId) return;
    const t = setTimeout(() => {
      loadTx(selectedOutletId, tab, page, pageSize, search, fromDate, toDate);
    }, search ? 220 : 0);
    return () => clearTimeout(t);
  }, [selectedOutletId, tab, page, pageSize, search, fromDate, toDate, loadTx]);

  // Compress receipt photos to max 800px JPEG (~30-60KB) so Supabase 500MB DB & Vercel 4.5MB limit stay safe
  function handlePhotoUpload(e, setter) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 800;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.55);
        setter(compressed);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  async function openReceipt(txId) {
    setLoadingReceipt(true);
    try {
      const res = await fetch(`/api/cash-transactions/${txId}/receipt`);
      const d = await res.json();
      if (!res.ok || !d.receipt_image) {
        showToast(d.error || 'Nota tidak tersedia.', 'error');
        return;
      }
      setPreviewReceipt(d.receipt_image);
    } finally {
      setLoadingReceipt(false);
    }
  }

  async function handleSaveEditTx(e) {
    e.preventDefault();
    if (!editTx) return;
    const res = await fetch('/api/cash-transactions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: editTx.id,
        category: editTx.category,
        amount: Number(editTx.amount),
        description: editTx.description
      })
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast('Transaksi kas diperbarui & saldo disesuaikan!', 'success');
    setEditTx(null);
    loadTx(selectedOutletId, tab, page, pageSize, search, fromDate, toDate);
  }

  async function handleDeleteTx(t) {
    if (!window.confirm(`Hapus transaksi kas "${t.category}" sebesar ${formatIDR(t.amount)}? Saldo kas akan disesuaikan otomatis.`)) return;
    const res = await fetch(`/api/cash-transactions?id=${t.id}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast('Transaksi kas dihapus & saldo dikembalikan!', 'success');
    loadTx(selectedOutletId, tab, page, pageSize, search, fromDate, toDate);
  }

  async function handleSubmitPetty(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/cash-transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outlet_id: selectedOutletId,
          tx_type: txType,
          funding_source: txType === 'petty_topup' ? 'bank' : fundingSource,
          category: txType === 'expense' ? category : txType === 'deposit_bank' ? 'Setoran Kas Harian' : 'Top-Up Kas Kecil',
          amount: Number(amount),
          description,
          receipt_image: receiptImage || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('Transaksi kas berhasil dicatat!', 'success');
      setAmount('');
      setDescription('');
      setReceiptImage('');
      loadTx(selectedOutletId, tab, page, pageSize, search, fromDate, toDate);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitMain(e) {
    e.preventDefault();
    setSavingMain(true);
    try {
      const res = await fetch('/api/cash-transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outlet_id: selectedOutletId,
          tx_type: mainTxType,
          funding_source: 'main_cash',
          category:
            mainTxType === 'main_cash_topup'
              ? 'Top-Up Kas Besar'
              : mainTxType === 'petty_topup'
              ? 'Transfer Kas Besar → Kas Kecil'
              : mainCategory,
          amount: Number(mainAmount),
          description: mainDescription,
          receipt_image: mainReceiptImage || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast('Transaksi Kas Besar berhasil dicatat!', 'success');
      setMainAmount('');
      setMainDescription('');
      setMainReceiptImage('');
      loadTx(selectedOutletId, tab, page, pageSize, search, fromDate, toDate);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingMain(false);
    }
  }

  const isManager = user && ['super_admin', 'store_manager'].includes(user.role);
  const pettyTransactions = tab === 'petty' ? transactions : [];
  const mainTransactions = tab === 'main' ? transactions : [];

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
                {canManageMainCash ? 'Kas Besar (Super Admin) & Kas Kecil Toko' : 'Kas Kecil, Pengeluaran Toko & Setoran Harian'}
              </h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
                {canManageMainCash
                  ? 'Kelola Kas Besar (Gaji Karyawan, Sewa, dll — khusus Super Admin) serta Kas Kecil & pengeluaran harian toko.'
                  : 'Pengeluaran dari Laci Kasir otomatis mengurangi kas tutup shift; Kas Kecil & Bank langsung tercatat di Laba Bersih toko.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div className="pos-card" style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <Wallet size={22} color="#016368" />
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>SALDO KAS KECIL TOKO</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#016368' }}>{formatIDR(pettyBalance)}</div>
                </div>
              </div>
              {canManageMainCash && (
                <div className="pos-card" style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10, borderLeft: '4px solid #714B67' }}>
                  <ShieldCheck size={22} color="#714B67" />
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#714B67' }}>SALDO KAS BESAR (SUPER ADMIN)</div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: '#5B3B53' }}>{formatIDR(mainCashBalance)}</div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {canManageMainCash && (
            <div className="pos-tabs">
              <button type="button" className={`pos-tab-btn ${tab === 'petty' ? 'active' : ''}`} onClick={() => setTab('petty')}>
                Kas Kecil &amp; Operasional Toko
              </button>
              <button type="button" className={`pos-tab-btn ${tab === 'main' ? 'active' : ''}`} onClick={() => setTab('main')}>
                Kas Besar — Gaji &amp; Biaya Besar
              </button>
            </div>
          )}

          {/* TAB 1: KAS KECIL & OPERASIONAL TOKO */}
          {tab === 'petty' && (
            <div className="pos-two-col">
              <form className="pos-card" onSubmit={handleSubmitPetty} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                <strong style={{ fontSize: 15 }}>Catat Transaksi Kas Toko</strong>

                <div>
                  <label className="pos-label">Jenis Transaksi</label>
                  <select className="pos-select" value={txType} onChange={(e) => setTxType(e.target.value)}>
                    <option value="expense">Pengeluaran / Biaya Toko</option>
                    {isManager && <option value="deposit_bank">Setoran Kas Harian (Laci → Bank/Owner)</option>}
                    {isManager && <option value="petty_topup">Top-Up Saldo Kas Kecil (dari Pusat)</option>}
                  </select>
                </div>

                {txType === 'expense' && (
                  <>
                    <div>
                      <label className="pos-label">Sumber Dana</label>
                      <select className="pos-select" value={fundingSource} onChange={(e) => setFundingSource(e.target.value)}>
                        <option value="cash_drawer">Laci Kasir (Shift Aktif)</option>
                        {isManager && <option value="petty_cash">Dompet Kas Kecil Toko</option>}
                        {isManager && <option value="bank">Transfer Bank Toko</option>}
                      </select>
                    </div>
                    <div>
                      <label className="pos-label">Kategori Biaya</label>
                      <select className="pos-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                        {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </>
                )}

                <div>
                  <label className="pos-label">Nominal (Rp)</label>
                  <CurrencyInput className="pos-input" value={amount} onValueChange={setAmount} placeholder="50.000" required />
                </div>

                <div>
                  <label className="pos-label">Keterangan</label>
                  <textarea className="pos-textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Contoh: Beli plastik kresek 2 pak / Setoran tunai ke BCA" required />
                </div>

                <div>
                  <label className="pos-label">Foto Nota / Bukti Transfer (Opsional)</label>
                  <input type="file" accept="image/*" onChange={(e) => handlePhotoUpload(e, setReceiptImage)} style={{ fontSize: 12 }} />
                </div>

                <button type="submit" disabled={saving} className="pos-btn pos-btn-teal" style={{ height: 42 }}>
                  {saving ? 'Menyimpan...' : 'Simpan Transaksi Kas'}
                </button>
              </form>

              <div className="pos-card">
                <strong style={{ fontSize: 15, display: 'block', marginBottom: 10 }}>Riwayat Kas Kecil &amp; Pengeluaran Toko</strong>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                  <div className="pos-search-box" style={{ flex: 1, minWidth: 180 }}>
                    <Search size={14} className="pos-search-icon" />
                    <input className="pos-search-input" placeholder="Cari kategori, keterangan, user..." value={search} onChange={(e) => setSearch(e.target.value)} />
                  </div>
                  <input type="date" className="pos-input" style={{ width: 138 }} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                  <span style={{ fontSize: 11.5, color: '#64748B' }}>s/d</span>
                  <input type="date" className="pos-input" style={{ width: 138 }} value={toDate} onChange={(e) => setToDate(e.target.value)} />
                  {(search || fromDate || toDate) && (
                    <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setSearch(''); setFromDate(''); setToDate(''); }}>Reset</button>
                  )}
                </div>
                <div className="pos-table-wrap">
                  <table className="pos-table">
                    <thead>
                      <tr>
                        <th>Waktu</th>
                        <th>Jenis &amp; Sumber</th>
                        <th>Kategori &amp; Keterangan</th>
                        <th style={{ textAlign: 'right' }}>Nominal</th>
                        <th>Oleh</th>
                        {isManager && <th style={{ textAlign: 'right' }}>Aksi</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {pettyTransactions.length === 0 ? (
                        <tr><td colSpan={isManager ? 6 : 5} style={{ textAlign: 'center', padding: 24, color: '#64748B' }}>Belum ada catatan kas toko.</td></tr>
                      ) : (
                        pettyTransactions.map((t) => (
                          <tr key={t.id}>
                            <td style={{ fontSize: 12 }}>{formatDateTime(t.created_at)}</td>
                            <td>
                              <span className={`pos-badge ${t.tx_type === 'petty_topup' ? 'pos-badge-success' : t.tx_type === 'deposit_bank' ? 'pos-badge-teal' : 'pos-badge-danger'}`}>
                                {t.tx_type === 'expense' && <ArrowUpCircle size={11} />}
                                {t.tx_type === 'petty_topup' && <ArrowDownCircle size={11} />}
                                {t.tx_type === 'deposit_bank' && <Building2 size={11} />}
                                {t.tx_type}
                              </span>
                              <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>{t.funding_source}</div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 700 }}>{t.category}</div>
                              <div style={{ fontSize: 12, color: '#475569' }}>{t.description}</div>
                              {t.has_receipt && (
                                <button
                                  type="button"
                                  disabled={loadingReceipt}
                                  onClick={() => openReceipt(t.id)}
                                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 11.5, color: '#017E84', textDecoration: 'underline', marginTop: 2 }}
                                >
                                  Lihat Nota
                                </button>
                              )}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 800, color: t.tx_type === 'petty_topup' ? '#15803D' : '#B91C1C' }}>
                              {formatIDR(t.amount)}
                            </td>
                            <td style={{ fontSize: 12 }}>{t.user_name}</td>
                            {isManager && (
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'inline-flex', gap: 4 }}>
                                  <button type="button" className="pos-btn pos-btn-sm" onClick={() => setEditTx({ id: t.id, category: t.category, amount: String(t.amount), description: t.description || '' })}>
                                    <Edit3 size={12} /> Edit
                                  </button>
                                  <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => handleDeleteTx(t)}>
                                    <Trash2 size={12} /> Hapus
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />
              </div>
            </div>
          )}

          {/* TAB 2: KAS BESAR (SUPER ADMIN ONLY) */}
          {tab === 'main' && canManageMainCash && (
            <div className="pos-two-col">
              <form className="pos-card" onSubmit={handleSubmitMain} style={{ display: 'flex', flexDirection: 'column', gap: 11, borderTop: '3px solid #714B67' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldCheck size={17} color="#714B67" />
                  <strong style={{ fontSize: 15, color: '#5B3B53' }}>Input Kas Besar (Khusus Super Admin)</strong>
                </div>
                <div style={{ fontSize: 12, color: '#64748B' }}>
                  Digunakan untuk Gaji Karyawan, Sewa, Renovasi, dan biaya besar lainnya. Tidak terlihat oleh Kepala Toko maupun Kasir.
                </div>

                <div>
                  <label className="pos-label">Jenis Transaksi Kas Besar</label>
                  <select className="pos-select" value={mainTxType} onChange={(e) => setMainTxType(e.target.value)}>
                    <option value="expense">Pengeluaran Kas Besar (Gaji, Sewa, dll)</option>
                    <option value="main_cash_topup">Top-Up / Tambah Saldo Kas Besar</option>
                    <option value="petty_topup">Transfer dari Kas Besar → Kas Kecil Toko</option>
                  </select>
                </div>

                {mainTxType === 'expense' && (
                  <div>
                    <label className="pos-label">Kategori Kas Besar</label>
                    <select className="pos-select" value={mainCategory} onChange={(e) => setMainCategory(e.target.value)}>
                      {MAIN_CASH_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                )}

                <div>
                  <label className="pos-label">Nominal (Rp)</label>
                  <CurrencyInput className="pos-input" value={mainAmount} onValueChange={setMainAmount} placeholder="5.000.000" required />
                </div>

                <div>
                  <label className="pos-label">Keterangan</label>
                  <textarea className="pos-textarea" rows={2} value={mainDescription} onChange={(e) => setMainDescription(e.target.value)} placeholder="Contoh: Gaji karyawan bulan Desember / Tambah modal kas besar" required />
                </div>

                <div>
                  <label className="pos-label">Foto Bukti / Slip (Opsional)</label>
                  <input type="file" accept="image/*" onChange={(e) => handlePhotoUpload(e, setMainReceiptImage)} style={{ fontSize: 12 }} />
                </div>

                <button type="submit" disabled={savingMain} className="pos-btn pos-btn-primary" style={{ height: 42 }}>
                  {savingMain ? 'Menyimpan...' : 'Simpan Transaksi Kas Besar'}
                </button>
              </form>

              <div className="pos-card">
                <strong style={{ fontSize: 15, display: 'block', marginBottom: 10 }}>Riwayat Kas Besar (Gaji &amp; Biaya Besar)</strong>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                  <div className="pos-search-box" style={{ flex: 1, minWidth: 180 }}>
                    <Search size={14} className="pos-search-icon" />
                    <input className="pos-search-input" placeholder="Cari kategori, keterangan, user..." value={search} onChange={(e) => setSearch(e.target.value)} />
                  </div>
                  <input type="date" className="pos-input" style={{ width: 138 }} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                  <span style={{ fontSize: 11.5, color: '#64748B' }}>s/d</span>
                  <input type="date" className="pos-input" style={{ width: 138 }} value={toDate} onChange={(e) => setToDate(e.target.value)} />
                  {(search || fromDate || toDate) && (
                    <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setSearch(''); setFromDate(''); setToDate(''); }}>Reset</button>
                  )}
                </div>
                <div className="pos-table-wrap">
                  <table className="pos-table">
                    <thead>
                      <tr>
                        <th>Waktu</th>
                        <th>Jenis</th>
                        <th>Kategori &amp; Keterangan</th>
                        <th style={{ textAlign: 'right' }}>Nominal</th>
                        <th>Oleh</th>
                        <th style={{ textAlign: 'right' }}>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mainTransactions.length === 0 ? (
                        <tr><td colSpan={6} style={{ textAlign: 'center', padding: 24, color: '#64748B' }}>Belum ada transaksi Kas Besar.</td></tr>
                      ) : (
                        mainTransactions.map((t) => {
                          const isIn = t.tx_type === 'main_cash_topup';
                          return (
                            <tr key={t.id}>
                              <td style={{ fontSize: 12 }}>{formatDateTime(t.created_at)}</td>
                              <td>
                                <span className={`pos-badge ${isIn ? 'pos-badge-success' : t.tx_type === 'petty_topup' ? 'pos-badge-teal' : 'pos-badge-danger'}`}>
                                  {isIn ? <ArrowDownCircle size={11} /> : <ArrowUpCircle size={11} />}
                                  {isIn ? 'Top-Up Kas Besar' : t.tx_type === 'petty_topup' ? 'Ke Kas Kecil' : 'Pengeluaran'}
                                </span>
                              </td>
                              <td>
                                <div style={{ fontWeight: 700 }}>{t.category}</div>
                                <div style={{ fontSize: 12, color: '#475569' }}>{t.description}</div>
                                {t.has_receipt && (
                                  <button
                                    type="button"
                                    disabled={loadingReceipt}
                                    onClick={() => openReceipt(t.id)}
                                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 11.5, color: '#017E84', textDecoration: 'underline', marginTop: 2 }}
                                  >
                                    Lihat Bukti
                                  </button>
                                )}
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: 800, color: isIn ? '#15803D' : '#B91C1C' }}>
                                {isIn ? '+' : '-'}{formatIDR(t.amount)}
                              </td>
                              <td style={{ fontSize: 12 }}>{t.user_name}</td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'inline-flex', gap: 4 }}>
                                  <button type="button" className="pos-btn pos-btn-sm" onClick={() => setEditTx({ id: t.id, category: t.category, amount: String(t.amount), description: t.description || '' })}>
                                    <Edit3 size={12} /> Edit
                                  </button>
                                  <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => handleDeleteTx(t)}>
                                    <Trash2 size={12} /> Hapus
                                  </button>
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
          )}
        </div>
      </div>

      {editTx && (
        <div className="pos-modal-backdrop" onClick={() => setEditTx(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Edit Transaksi Kas</span>
              <button type="button" onClick={() => setEditTx(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveEditTx}>
              <div className="pos-modal-body">
                <div><label className="pos-label">Kategori</label><input className="pos-input" value={editTx.category} onChange={(e) => setEditTx({ ...editTx, category: e.target.value })} required /></div>
                <div><label className="pos-label">Nominal (Rp)</label><CurrencyInput className="pos-input" value={editTx.amount} onValueChange={(raw) => setEditTx({ ...editTx, amount: raw })} required /></div>
                <div><label className="pos-label">Keterangan</label><textarea className="pos-textarea" rows={2} value={editTx.description} onChange={(e) => setEditTx({ ...editTx, description: e.target.value })} required /></div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setEditTx(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {previewReceipt && (
        <div className="pos-modal-backdrop" onClick={() => setPreviewReceipt(null)}>
          <div className="pos-modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Foto Nota / Bukti Transaksi</span>
              <button type="button" onClick={() => setPreviewReceipt(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div className="pos-modal-body" style={{ alignItems: 'center' }}>
              <img src={previewReceipt} alt="Bukti Nota" style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 8 }} />
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
