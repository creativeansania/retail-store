'use client';

import { useState, useEffect, useCallback } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import Navbar from '@/components/Navbar';
import { useSession } from '@/components/SessionProvider';
import { formatIDR, formatDate, exportJsonToExcel } from '@/lib/clientUtils';

export default function ReportsPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();

  const now = new Date();
  const [fromDate, setFromDate] = useState(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(now.toISOString().slice(0, 10));
  const [allOutletsMode, setAllOutletsMode] = useState(false);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    if (!selectedOutletId && !allOutletsMode) return;
    setLoading(true);
    try {
      const targetOutlet = user?.role === 'super_admin' && allOutletsMode ? 'all' : selectedOutletId;
      const res = await fetch(`/api/reports?outlet_id=${targetOutlet}&from=${fromDate}&to=${toDate}`);
      if (res.ok) setReport(await res.json());
    } finally {
      setLoading(false);
    }
  }, [selectedOutletId, allOutletsMode, user?.role, fromDate, toDate]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  async function handleExportExcel() {
    if (!report) return;
    const s = report.summary || {};
    const summaryRows = [
      { Metrik: 'Periode', Nilai: `${report.period.from} s/d ${report.period.to}` },
      { Metrik: 'Jumlah Transaksi', Nilai: s.order_count },
      { Metrik: 'Omzet Kotor', Nilai: s.total_revenue },
      { Metrik: 'Retur / Refund', Nilai: s.total_refunds },
      { Metrik: 'Omzet Bersih', Nilai: s.net_revenue },
      { Metrik: 'Total Pengeluaran Toko', Nilai: s.total_expenses },
      { Metrik: 'Total Setoran Kas', Nilai: s.total_deposits },
      { Metrik: 'Piutang Pelanggan Terbuka (AR)', Nilai: s.total_ar }
    ];
    if (report.can_view_cost) {
      summaryRows.push(
        { Metrik: 'Pengeluaran Kas Besar (Gaji dll)', Nilai: s.main_cash_expenses || 0 },
        { Metrik: 'HPP Kain Terjual (Average)', Nilai: s.total_hpp },
        { Metrik: 'Laba Kotor', Nilai: s.gross_profit },
        { Metrik: 'Biaya Susut Potong (Tutup Roll)', Nilai: s.writeoff_cost },
        { Metrik: 'LABA BERSIH', Nilai: s.net_profit },
        { Metrik: 'Nilai Aset Stok Saat Ini (Average)', Nilai: s.inventory_asset_value },
        { Metrik: 'Hutang Supplier Terbuka (AP)', Nilai: s.total_ap }
      );
    }

    await exportJsonToExcel(
      [
        { name: 'Ringkasan_Laba_Rugi', rows: summaryRows },
        { name: 'Kain_Terlaris', rows: report.top_fabrics || [] },
        { name: 'Piutang_Pelanggan_AR', rows: report.open_ar || [] },
        ...(report.can_view_cost ? [{ name: 'Hutang_Supplier_AP', rows: report.open_ap || [] }] : [])
      ],
      `Laporan_KSS_Retail_${allOutletsMode ? 'SEMUA_TOKO_' : ''}${fromDate}_${toDate}.xlsx`
    );
  }

  const s = report?.summary || {};
  const inv = report?.inventory || {};
  const pb = report?.payment_breakdown || {};
  const showCost = Boolean(report?.can_view_cost);

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
                Dashboard &amp; Laporan Keuangan {allOutletsMode && user?.role === 'super_admin' ? '— Semua Toko (Gabungan)' : 'Toko'}
              </h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
                {showCost
                  ? 'Akses Owner: Menampilkan Omzet, HPP, Laba Kotor, Susut Potong, Laba Bersih, Nilai Aset Stok, AP & AR.'
                  : 'Akses Kepala Toko: Menampilkan Omzet, Pengeluaran, Stok Roll & Piutang (HPP & Laba khusus Owner).'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {user?.role === 'super_admin' && (
                <div style={{ display: 'inline-flex', gap: 4, background: '#E2E8F0', padding: 3, borderRadius: 8 }}>
                  <button
                    type="button"
                    className={`pos-btn pos-btn-sm ${!allOutletsMode ? 'pos-btn-primary' : ''}`}
                    onClick={() => setAllOutletsMode(false)}
                  >
                    Toko Aktif
                  </button>
                  <button
                    type="button"
                    className={`pos-btn pos-btn-sm ${allOutletsMode ? 'pos-btn-primary' : ''}`}
                    onClick={() => setAllOutletsMode(true)}
                  >
                    Semua Toko
                  </button>
                </div>
              )}
              <input type="date" className="pos-input" style={{ width: 145 }} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <span>s/d</span>
              <input type="date" className="pos-input" style={{ width: 150 }} value={toDate} onChange={(e) => setToDate(e.target.value)} />
              <button type="button" className="pos-btn" onClick={loadReport}><RefreshCw size={14} /> Muat</button>
              <button type="button" className="pos-btn pos-btn-teal" onClick={handleExportExcel}><Download size={14} /> Export Excel</button>
            </div>
          </div>

          {loading ? (
            <div className="pos-card">Memuat laporan...</div>
          ) : (
            <>
              {/* KPI CARDS */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                <div className="pos-card">
                  <div style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>OMZET BERSIH ({s.order_count || 0} Nota)</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#016368', marginTop: 4 }}>{formatIDR(s.net_revenue)}</div>
                </div>
                {showCost && (
                  <>
                    <div className="pos-card">
                      <div style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>LABA KOTOR (OMZET − HPP AVG)</div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: '#15803D', marginTop: 4 }}>{formatIDR(s.gross_profit)}</div>
                      <div style={{ fontSize: 11.5, color: '#64748B' }}>HPP (Average): {formatIDR(s.total_hpp)}</div>
                    </div>
                    <div className="pos-card" style={{ borderLeft: '4px solid #714B67' }}>
                      <div style={{ fontSize: 12, color: '#714B67', fontWeight: 800 }}>LABA BERSIH TOKO</div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: Number(s.net_profit) >= 0 ? '#15803D' : '#B91C1C', marginTop: 4 }}>{formatIDR(s.net_profit)}</div>
                      <div style={{ fontSize: 11.5, color: '#64748B' }}>Susut Potong: {formatIDR(s.writeoff_cost)}</div>
                    </div>
                  </>
                )}
                <div className="pos-card">
                  <div style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>
                    {showCost ? 'TOTAL PENGELUARAN (TOKO + KAS BESAR)' : 'PENGELUARAN TOKO'}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#B91C1C', marginTop: 4 }}>{formatIDR(s.total_expenses)}</div>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>
                    {showCost
                      ? `Toko: ${formatIDR(s.store_expenses)} · Kas Besar: ${formatIDR(s.main_cash_expenses)}`
                      : `Setoran Kas: ${formatIDR(s.total_deposits)}`}
                  </div>
                </div>
                <div className="pos-card">
                  <div style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>STOK ROLL &amp; BS</div>
                  <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{inv.total_rolls || 0} Roll ({inv.total_roll_qty || 0})</div>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>
                    Utuh: {inv.sealed_rolls} · Buka: {inv.opened_rolls} · Sisa: {inv.remnant_rolls} · BS: {inv.total_bulk_kg} kg
                  </div>
                  {showCost && <div style={{ fontSize: 12, fontWeight: 700, color: '#714B67', marginTop: 3 }}>Aset: {formatIDR(s.inventory_asset_value)}</div>}
                </div>
                <div className="pos-card">
                  <div style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>PIUTANG (AR) {showCost ? '/ HUTANG (AP)' : ''}</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#B45309', marginTop: 4 }}>AR: {formatIDR(s.total_ar)}</div>
                  {showCost && <div style={{ fontSize: 14, fontWeight: 700, color: '#B91C1C' }}>AP: {formatIDR(s.total_ap)}</div>}
                </div>
              </div>

              {/* PAYMENT BREAKDOWN + TOP FABRICS */}
              <div className="pos-two-col">
                <div className="pos-card">
                  <strong style={{ fontSize: 14.5, display: 'block', marginBottom: 10 }}>Rekap Metode Pembayaran</strong>
                  {['cash', 'qris', 'transfer', 'edc'].map((m) => (
                    <div key={m} className="pos-summary-row" style={{ fontSize: 13.5, padding: '6px 0', borderBottom: '1px solid #F1F5F9' }}>
                      <span style={{ textTransform: 'uppercase', fontWeight: 700 }}>{m}</span>
                      <strong>{formatIDR(pb[m])}</strong>
                    </div>
                  ))}
                  <strong style={{ fontSize: 14, display: 'block', margin: '14px 0 8px' }}>Biaya per Kategori</strong>
                  {Object.entries(report?.expense_by_category || {}).map(([cat, val]) => (
                    <div key={cat} className="pos-summary-row" style={{ fontSize: 12.5, padding: '4px 0' }}>
                      <span>{cat}</span><strong>{formatIDR(val)}</strong>
                    </div>
                  ))}
                </div>

                <div className="pos-card">
                  <strong style={{ fontSize: 14.5, display: 'block', marginBottom: 10 }}>Kain Terlaris (Top 15)</strong>
                  <table className="pos-table">
                    <thead>
                      <tr>
                        <th>Nama Kain &amp; Warna</th>
                        <th style={{ textAlign: 'right' }}>Qty Terjual</th>
                        <th style={{ textAlign: 'right' }}>Omzet</th>
                        {showCost && <th style={{ textAlign: 'right' }}>Laba Kotor</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(report?.top_fabrics || []).map((f, i) => (
                        <tr key={i}>
                          <td style={{ fontWeight: 600 }}>{f.name}</td>
                          <td style={{ textAlign: 'right' }}>{f.qty} {f.uom}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatIDR(f.revenue)}</td>
                          {showCost && <td style={{ textAlign: 'right', fontWeight: 700, color: '#15803D' }}>{formatIDR(f.profit)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* OPEN AR & AP TABLES */}
              <div className={showCost ? 'pos-two-col-eq' : undefined} style={!showCost ? { display: 'grid', gridTemplateColumns: '1fr', gap: 16 } : undefined}>
                <div className="pos-card">
                  <strong style={{ fontSize: 14.5, display: 'block', marginBottom: 8 }}>Piutang Pelanggan Terbuka (AR)</strong>
                  <table className="pos-table">
                    <thead><tr><th>Nota</th><th>Pelanggan</th><th>Jatuh Tempo</th><th style={{ textAlign: 'right' }}>Sisa Piutang</th></tr></thead>
                    <tbody>
                      {(report?.open_ar || []).map((a) => (
                        <tr key={a.id}>
                          <td style={{ fontWeight: 700 }}>{a.order_number}</td>
                          <td>{a.customer_name} {a.customer_phone ? `(${a.customer_phone})` : ''}</td>
                          <td>{formatDate(a.due_date)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 800, color: '#B45309' }}>{formatIDR(a.due_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {showCost && (
                  <div className="pos-card">
                    <strong style={{ fontSize: 14.5, display: 'block', marginBottom: 8 }}>Hutang Supplier Terbuka (AP)</strong>
                    <table className="pos-table">
                      <thead><tr><th>No. PO</th><th>Supplier</th><th>Jatuh Tempo</th><th style={{ textAlign: 'right' }}>Sisa Hutang</th></tr></thead>
                      <tbody>
                        {(report?.open_ap || []).map((a) => (
                          <tr key={a.id}>
                            <td style={{ fontWeight: 700 }}>{a.purchase_number}</td>
                            <td>{a.supplier_name}</td>
                            <td>{formatDate(a.due_date)}</td>
                            <td style={{ textAlign: 'right', fontWeight: 800, color: '#B91C1C' }}>{formatIDR(a.due_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
