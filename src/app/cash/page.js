'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Wallet, ArrowDownCircle, ArrowUpCircle, Building2 } from 'lucide-react';
import Navbar from '@/components/Navbar';
import { formatIDR, formatDateTime, getSavedOutletId, saveOutletId } from '@/lib/clientUtils';

const EXPENSE_CATEGORIES = [
  'Plastik & Packing',
  'Makan / Minum Karyawan',
  'Listrik / Air / Internet',
  'Ongkir / Ekspedisi',
  'ATK & Perlengkapan Toko',
  'Gaji / Lembur Harian',
  'Sewa / Kebersihan / Keamanan',
  'Lainnya'
];

export default function CashPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [outlets, setOutlets] = useState([]);
  const [selectedOutletId, setSelectedOutletId] = useState(null);

  const [transactions, setTransactions] = useState([]);
  const [pettyBalance, setPettyBalance] = useState(0);

  const [txType, setTxType] = useState('expense');
  const [fundingSource, setFundingSource] = useState('cash_drawer');
  const [category, setCategory] = useState('Plastik & Packing');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [receiptImage, setReceiptImage] = useState('');
  const [saving, setSaving] = useState(false);

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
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

  const loadTx = useCallback(async (outletId) => {
    if (!outletId) return;
    const res = await fetch(`/api/cash-transactions?outlet_id=${outletId}`);
    if (res.ok) {
      const d = await res.json();
      setTransactions(d.transactions || []);
      setPettyBalance(Number(d.petty_cash_balance || 0));
    }
  }, []);

  useEffect(() => {
    if (selectedOutletId) loadTx(selectedOutletId);
  }, [selectedOutletId, loadTx]);

  function handlePhotoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setReceiptImage(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e) {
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
      loadTx(selectedOutletId);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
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
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Kas Kecil, Pengeluaran Toko &amp; Setoran Harian</h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
                Pengeluaran dari Laci Kasir otomatis mengurangi kas tutup shift; Kas Kecil &amp; Bank langsung tercatat di Laba Bersih toko.
              </p>
            </div>
            <div className="pos-card" style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <Wallet size={22} color="#714B67" />
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>SALDO KAS KECIL TOKO</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: '#016368' }}>{formatIDR(pettyBalance)}</div>
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '380px 1fr', gap: 16 }}>
            <form className="pos-card" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <strong style={{ fontSize: 15 }}>Catat Transaksi Kas</strong>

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
                <input type="number" className="pos-input" value={amount} onChange={(e) => setAmount(e.target.value)} min={1} required />
              </div>

              <div>
                <label className="pos-label">Keterangan</label>
                <textarea className="pos-textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Contoh: Beli plastik kresek 2 pak / Setoran tunai ke BCA" required />
              </div>

              <div>
                <label className="pos-label">Foto Nota / Bukti Transfer (Opsional)</label>
                <input type="file" accept="image/*" onChange={handlePhotoUpload} style={{ fontSize: 12 }} />
              </div>

              <button type="submit" disabled={saving} className="pos-btn pos-btn-teal" style={{ height: 42 }}>
                {saving ? 'Menyimpan...' : 'Simpan Transaksi Kas'}
              </button>
            </form>

            <div className="pos-card">
              <strong style={{ fontSize: 15, display: 'block', marginBottom: 10 }}>Riwayat Kas &amp; Pengeluaran</strong>
              <div className="pos-table-wrap">
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th>Waktu</th>
                      <th>Jenis &amp; Sumber</th>
                      <th>Kategori &amp; Keterangan</th>
                      <th style={{ textAlign: 'right' }}>Nominal</th>
                      <th>Oleh</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#64748B' }}>Belum ada catatan kas.</td></tr>
                    ) : (
                      transactions.map((t) => (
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
                            {t.receipt_image && (
                              <a href={t.receipt_image} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: '#017E84' }}>Lihat Nota</a>
                            )}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 800, color: t.tx_type === 'petty_topup' ? '#15803D' : '#B91C1C' }}>
                            {formatIDR(t.amount)}
                          </td>
                          <td style={{ fontSize: 12 }}>{t.user_name}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
