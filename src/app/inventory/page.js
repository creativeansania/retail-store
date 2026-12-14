'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Upload,
  Download,
  Tag,
  Scissors,
  Scale,
  ClipboardCheck,
  Undo2,
  Search,
  X,
  Edit3
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import BarcodeLabelModal from '@/components/BarcodeLabelModal';
import { formatIDR, formatDateTime, getSavedOutletId, saveOutletId, exportJsonToExcel } from '@/lib/clientUtils';

const ROLL_STATUS = {
  sealed: { label: 'Utuh', cls: 'pos-badge-success' },
  opened: { label: 'Terbuka', cls: 'pos-badge-warn' },
  remnant: { label: 'Sisa Pendek', cls: 'pos-badge-danger' },
  empty: { label: 'Habis', cls: 'pos-badge-neutral' },
  downgraded_bs: { label: 'Jadi BS', cls: 'pos-badge-purple' },
  returned_supplier: { label: 'Retur Sup', cls: 'pos-badge-danger' },
  in_transit: { label: 'Transit', cls: 'pos-badge-teal' }
};

export default function InventoryPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [outlets, setOutlets] = useState([]);
  const [selectedOutletId, setSelectedOutletId] = useState(null);
  const [tab, setTab] = useState('products'); // 'products' | 'rolls' | 'movements'

  const [products, setProducts] = useState([]);
  const [rolls, setRolls] = useState([]);
  const [movements, setMovements] = useState([]);
  const [canViewCost, setCanViewCost] = useState(false);
  const [search, setSearch] = useState('');
  const [rollStatusFilter, setRollStatusFilter] = useState('active');

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    article_name: '',
    category: 'Kain Roll',
    tracking_type: 'roll',
    base_uom: 'yard',
    colors: '',
    retail_price_yard: '',
    retail_price_meter: '',
    wholesale_min_qty: '10',
    wholesale_price_yard: '',
    wholesale_price_meter: '',
    roll_price_yard: '',
    roll_price_meter: '',
    bulk_price_kg: '45000',
    avg_cost: ''
  });
  const [editPriceItem, setEditPriceItem] = useState(null);
  const [printRolls, setPrintRolls] = useState([]);
  const [selectedRollIds, setSelectedRollIds] = useState([]);

  // Roll action modal (writeoff / downgrade_bs / opname / return_supplier)
  const [rollActionModal, setRollActionModal] = useState(null);
  const [actionQty, setActionQty] = useState('');
  const [actionNotes, setActionNotes] = useState('');

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    async function init() {
      const res = await fetch('/api/auth/me');
      if (res.status === 401) { router.replace('/login'); return; }
      const data = await res.json();
      setUser(data.user);
      setOutlets(data.outlets || []);
      const saved = getSavedOutletId();
      let id = data.user?.outlet_id || null;
      if (data.user?.role === 'super_admin' && data.outlets?.length) {
        id = data.outlets.find((o) => Number(o.id) === Number(saved))?.id || data.outlets[0].id;
      }
      if (id) { setSelectedOutletId(id); saveOutletId(id); }
    }
    init();
  }, [router]);

  const loadAll = useCallback(async (outletId, statusFilter = 'active') => {
    if (!outletId) return;
    const [pRes, rRes, mRes] = await Promise.all([
      fetch(`/api/products?outlet_id=${outletId}`),
      fetch(`/api/rolls?outlet_id=${outletId}&status=${statusFilter}`),
      fetch(`/api/stock-movements?outlet_id=${outletId}`)
    ]);
    if (pRes.ok) {
      const d = await pRes.json();
      setProducts(d.items || []);
      setCanViewCost(Boolean(d.can_view_cost));
    }
    if (rRes.ok) {
      const d = await rRes.json();
      setRolls(d.rolls || []);
    }
    if (mRes.ok) {
      const d = await mRes.json();
      setMovements(d.movements || []);
    }
  }, []);

  useEffect(() => {
    if (selectedOutletId) loadAll(selectedOutletId, rollStatusFilter);
  }, [selectedOutletId, rollStatusFilter, loadAll]);

  async function handleAddArticle(e) {
    e.preventDefault();
    const res = await fetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...addForm, outlet_id: selectedOutletId })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast(`Berhasil menambahkan ${(data.variants || []).length} warna kain!`, 'success');
    setShowAddModal(false);
    setAddForm({ ...addForm, article_name: '', colors: '' });
    loadAll(selectedOutletId, rollStatusFilter);
  }

  async function handleSaveEditPrice(e) {
    e.preventDefault();
    const res = await fetch('/api/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...editPriceItem, outlet_id: selectedOutletId })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Harga & data kain diperbarui!', 'success');
    setEditPriceItem(null);
    loadAll(selectedOutletId, rollStatusFilter);
  }

  async function handleDownloadTemplate() {
    await exportJsonToExcel(
      [
        {
          name: 'Stok_Awal_Kain',
          rows: [
            {
              artikel: 'Voal Ultrafine',
              warna: 'Navy',
              kategori: 'Voal',
              satuan: 'yard',
              panjang_roll: '60, 58.5, 61',
              dye_lot: 'LOT-A01',
              hpp: 16500,
              harga_ecer_yard: 26000,
              harga_ecer_meter: 28500,
              min_grosir: 10,
              harga_grosir_yard: 24000,
              harga_grosir_meter: 26500,
              harga_roll_yard: 22000,
              harga_roll_meter: 24000
            },
            {
              artikel: 'Kain BS Kiloan',
              warna: 'Campur',
              kategori: 'BS Kiloan',
              satuan: 'kg',
              stok_awal: 12.5,
              hpp: 25000,
              harga_kg: 45000
            }
          ]
        }
      ],
      'Template_Import_Stok_Awal_KSS.xlsx'
    );
  }

  async function handleExcelUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws);
      const res = await fetch('/api/products/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outlet_id: selectedOutletId, rows })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast(`Import selesai: ${data.variants_processed} warna, ${data.rolls_created} roll dibuat!`, 'success');
      loadAll(selectedOutletId, rollStatusFilter);
    } catch (err) {
      showToast('Gagal import Excel: ' + err.message, 'error');
    } finally {
      e.target.value = '';
    }
  }

  async function handleExecuteRollAction(e) {
    e.preventDefault();
    if (!rollActionModal) return;
    const { type, roll } = rollActionModal;
    const payload = {
      action: type,
      outlet_id: selectedOutletId,
      roll_id: roll.id,
      notes: actionNotes,
      reason: actionNotes
    };
    if (type === 'downgrade_bs') payload.bs_kg = Number(actionQty || 0);
    if (type === 'opname') payload.counted_qty = Number(actionQty || 0);

    const res = await fetch('/api/rolls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Aksi roll berhasil dicatat!', 'success');
    setRollActionModal(null);
    setActionQty('');
    setActionNotes('');
    loadAll(selectedOutletId, rollStatusFilter);
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => (p.full_name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q));
  }, [products, search]);

  const filteredRolls = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rolls;
    return rolls.filter(
      (r) =>
        (r.roll_code || '').toLowerCase().includes(q) ||
        (r.dye_lot || '').toLowerCase().includes(q) ||
        (r.variant?.full_name || '').toLowerCase().includes(q)
    );
  }, [rolls, search]);

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Master Kain, Roll/Lot, Barcode &amp; Stok</h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
                Kelola artikel &amp; warna kain, harga Yard &amp; Meter, cetak stiker barcode roll, tutup roll (susut potong), downgrade ke BS (Kg), &amp; opname.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="pos-btn" onClick={handleDownloadTemplate}>
                <Download size={14} /> Template Excel
              </button>
              <label className="pos-btn" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Import Stok Awal Excel
                <input type="file" accept=".xlsx,.xls,.csv" onChange={handleExcelUpload} style={{ display: 'none' }} />
              </label>
              <button type="button" className="pos-btn pos-btn-primary" onClick={() => setShowAddModal(true)}>
                <Plus size={15} /> Tambah Artikel / Warna
              </button>
            </div>
          </div>

          <div className="pos-tabs">
            <button type="button" className={`pos-tab-btn ${tab === 'products' ? 'active' : ''}`} onClick={() => setTab('products')}>
              Daftar Kain &amp; Harga ({products.length})
            </button>
            <button type="button" className={`pos-tab-btn ${tab === 'rolls' ? 'active' : ''}`} onClick={() => setTab('rolls')}>
              Stok per Roll &amp; Barcode ({rolls.length})
            </button>
            <button type="button" className={`pos-tab-btn ${tab === 'movements' ? 'active' : ''}`} onClick={() => setTab('movements')}>
              Kartu Stok / Mutasi ({movements.length})
            </button>
          </div>

          {/* TAB 1: PRODUCTS */}
          {tab === 'products' && (
            <div className="pos-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, gap: 10 }}>
                <div className="pos-search-box" style={{ maxWidth: 400 }}>
                  <Search size={15} className="pos-search-icon" />
                  <input className="pos-search-input" placeholder="Cari artikel, warna, atau SKU..." value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
              </div>
              <div className="pos-table-wrap">
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th>SKU &amp; Kain</th>
                      <th>Tipe / Satuan</th>
                      <th style={{ textAlign: 'right' }}>Ecer (Yd / M)</th>
                      <th style={{ textAlign: 'right' }}>Grosir (≥Min)</th>
                      <th style={{ textAlign: 'right' }}>Full Roll (Yd / M)</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>HPP</th>}
                      <th style={{ textAlign: 'right' }}>Stok Tersedia</th>
                      <th style={{ textAlign: 'right' }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{p.full_name}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B', fontFamily: 'monospace' }}>{p.sku} · {p.category}</div>
                        </td>
                        <td>
                          <span className={`pos-badge ${p.tracking_type === 'bulk' ? 'pos-badge-purple' : 'pos-badge-teal'}`}>
                            {p.tracking_type === 'bulk' ? 'BS (kg)' : `Roll (${p.base_uom})`}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', fontSize: 12 }}>
                          {p.tracking_type === 'bulk'
                            ? `${formatIDR(p.pricing?.bulk_price_kg)} / kg`
                            : `${formatIDR(p.pricing?.retail_price_yard)} / ${formatIDR(p.pricing?.retail_price_meter)}`}
                        </td>
                        <td style={{ textAlign: 'right', fontSize: 12 }}>
                          {p.tracking_type === 'bulk'
                            ? '-'
                            : `${formatIDR(p.pricing?.wholesale_price_yard)} / ${formatIDR(p.pricing?.wholesale_price_meter)} (≥${p.pricing?.wholesale_min_qty})`}
                        </td>
                        <td style={{ textAlign: 'right', fontSize: 12 }}>
                          {p.tracking_type === 'bulk'
                            ? '-'
                            : `${formatIDR(p.pricing?.roll_price_yard)} / ${formatIDR(p.pricing?.roll_price_meter)}`}
                        </td>
                        {canViewCost && <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatIDR(p.pricing?.avg_cost)}</td>}
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>
                          {p.tracking_type === 'bulk'
                            ? `${p.available_qty} kg`
                            : `${p.roll_count} Roll (${p.available_qty} ${p.base_uom})`}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="pos-btn pos-btn-sm"
                            onClick={() =>
                              setEditPriceItem({
                                variant_id: p.id,
                                full_name: p.full_name,
                                tracking_type: p.tracking_type,
                                ...p.pricing
                              })
                            }
                          >
                            <Edit3 size={13} /> Harga
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: ROLLS & BARCODE LABEL PRINTING */}
          {tab === 'rolls' && (
            <div className="pos-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
                  <div className="pos-search-box" style={{ maxWidth: 340 }}>
                    <Search size={15} className="pos-search-icon" />
                    <input className="pos-search-input" placeholder="Cari kode roll, dye lot, nama kain..." value={search} onChange={(e) => setSearch(e.target.value)} />
                  </div>
                  <select className="pos-select" style={{ width: 170 }} value={rollStatusFilter} onChange={(e) => setRollStatusFilter(e.target.value)}>
                    <option value="active">Aktif (Utuh/Buka/Sisa)</option>
                    <option value="sealed">Utuh Saja</option>
                    <option value="opened">Terbuka Saja</option>
                    <option value="remnant">Sisa Pendek</option>
                    <option value="empty">Habis</option>
                    <option value="all">Semua Status</option>
                  </select>
                </div>
                {selectedRollIds.length > 0 && (
                  <button
                    type="button"
                    className="pos-btn pos-btn-teal"
                    onClick={() => setPrintRolls(rolls.filter((r) => selectedRollIds.includes(r.id)))}
                  >
                    <Tag size={14} /> Cetak {selectedRollIds.length} Label Barcode
                  </button>
                )}
              </div>

              <div className="pos-table-wrap">
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }}>
                        <input
                          type="checkbox"
                          checked={filteredRolls.length > 0 && selectedRollIds.length === filteredRolls.length}
                          onChange={(e) => setSelectedRollIds(e.target.checked ? filteredRolls.map((r) => r.id) : [])}
                        />
                      </th>
                      <th>Kode / Barcode Roll</th>
                      <th>Kain &amp; Warna</th>
                      <th>Dye Lot</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Awal → Sisa</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>HPP/Sat</th>}
                      <th style={{ textAlign: 'right' }}>Aksi Khusus Kain</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRolls.map((r) => {
                      const st = ROLL_STATUS[r.status] || { label: r.status, cls: 'pos-badge-neutral' };
                      const isActive = ['sealed', 'opened', 'remnant'].includes(r.status);
                      return (
                        <tr key={r.id}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedRollIds.includes(r.id)}
                              onChange={(e) =>
                                setSelectedRollIds((prev) =>
                                  e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                                )
                              }
                            />
                          </td>
                          <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{r.roll_code}</td>
                          <td style={{ fontWeight: 600 }}>{r.variant?.full_name || '-'}</td>
                          <td>{r.dye_lot || '-'}</td>
                          <td><span className={`pos-badge ${st.cls}`}>{st.label}</span></td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>
                            {r.initial_qty} → <span style={{ color: '#016368' }}>{r.remaining_qty} {r.uom}</span>
                          </td>
                          {canViewCost && <td style={{ textAlign: 'right' }}>{formatIDR(r.cost_per_unit)}</td>}
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button type="button" className="pos-btn pos-btn-sm" title="Cetak Stiker Barcode" onClick={() => setPrintRolls([r])}>
                                <Tag size={12} /> Label
                              </button>
                              {isActive && (
                                <>
                                  <button type="button" className="pos-btn pos-btn-sm" title="Stock Opname" onClick={() => { setRollActionModal({ type: 'opname', roll: r }); setActionQty(String(r.remaining_qty)); }}>
                                    <ClipboardCheck size={12} /> Opname
                                  </button>
                                  <button type="button" className="pos-btn pos-btn-sm" title="Tutup Roll (Susut Potong)" onClick={() => { setRollActionModal({ type: 'writeoff', roll: r }); setActionNotes('Susut potong ujung roll'); }}>
                                    <Scissors size={12} /> Tutup
                                  </button>
                                  <button type="button" className="pos-btn pos-btn-sm" title="Downgrade ke BS (Kg)" onClick={() => { setRollActionModal({ type: 'downgrade_bs', roll: r }); setActionQty('0.5'); }}>
                                    <Scale size={12} /> BS
                                  </button>
                                  <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} title="Retur Roll ke Supplier" onClick={() => { setRollActionModal({ type: 'return_supplier', roll: r }); setActionNotes('Cacat dari supplier'); }}>
                                    <Undo2 size={12} /> Retur
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: STOCK CARD */}
          {tab === 'movements' && (
            <div className="pos-card">
              <div className="pos-table-wrap">
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th>Waktu</th>
                      <th>Tipe Mutasi</th>
                      <th>Kain / Roll</th>
                      <th style={{ textAlign: 'right' }}>Perubahan</th>
                      <th style={{ textAlign: 'right' }}>Saldo Akhir</th>
                      <th>Ref &amp; Catatan</th>
                      <th>Oleh</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((m) => (
                      <tr key={m.id}>
                        <td style={{ fontSize: 12 }}>{formatDateTime(m.created_at)}</td>
                        <td><span className="pos-badge pos-badge-neutral">{m.movement_type}</span></td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{m.variant?.full_name || '-'}</div>
                          {m.roll_code && <div style={{ fontSize: 11, fontFamily: 'monospace', color: '#64748B' }}>{m.roll_code}</div>}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: Number(m.qty_change) >= 0 ? '#15803D' : '#B91C1C' }}>
                          {Number(m.qty_change) >= 0 ? '+' : ''}{m.qty_change} {m.uom}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{m.qty_after} {m.uom}</td>
                        <td style={{ fontSize: 12 }}>{m.reference} {m.notes ? `· ${m.notes}` : ''}</td>
                        <td style={{ fontSize: 12 }}>{m.created_by_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ADD ARTICLE & BULK COLORS MODAL */}
      {showAddModal && (
        <div className="pos-modal-backdrop" onClick={() => setShowAddModal(false)}>
          <div className="pos-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Tambah Artikel Kain &amp; Banyak Warna Sekaligus</span>
              <button type="button" onClick={() => setShowAddModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleAddArticle}>
              <div className="pos-modal-body">
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
                  <div>
                    <label className="pos-label">Nama Artikel Kain</label>
                    <input className="pos-input" placeholder="Contoh: Voal Ultrafine" value={addForm.article_name} onChange={(e) => setAddForm({ ...addForm, article_name: e.target.value })} required />
                  </div>
                  <div>
                    <label className="pos-label">Kategori</label>
                    <input className="pos-input" value={addForm.category} onChange={(e) => setAddForm({ ...addForm, category: e.target.value })} />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="pos-label">Tipe Tracking</label>
                    <select className="pos-select" value={addForm.tracking_type} onChange={(e) => setAddForm({ ...addForm, tracking_type: e.target.value, base_uom: e.target.value === 'bulk' ? 'kg' : 'yard' })}>
                      <option value="roll">Kain Roll / Lot (Yard / Meter)</option>
                      <option value="bulk">Kain BS / Kiloan (Kg)</option>
                    </select>
                  </div>
                  <div>
                    <label className="pos-label">Satuan Dasar Stok</label>
                    <select className="pos-select" value={addForm.base_uom} onChange={(e) => setAddForm({ ...addForm, base_uom: e.target.value })} disabled={addForm.tracking_type === 'bulk'}>
                      <option value="yard">Yard</option>
                      <option value="meter">Meter</option>
                      {addForm.tracking_type === 'bulk' && <option value="kg">Kg</option>}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="pos-label">Daftar Warna (pisahkan koma atau enter — bisa input puluhan warna sekaligus!)</label>
                  <textarea className="pos-textarea" rows={2} placeholder="Hitam, Navy, Cream Muda, Dusty Pink, Milo, Sage" value={addForm.colors} onChange={(e) => setAddForm({ ...addForm, colors: e.target.value })} required />
                </div>

                {addForm.tracking_type === 'bulk' ? (
                  <div>
                    <label className="pos-label">Harga Jual per Kg (Rp)</label>
                    <input type="number" className="pos-input" value={addForm.bulk_price_kg} onChange={(e) => setAddForm({ ...addForm, bulk_price_kg: e.target.value })} />
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div><label className="pos-label">Harga Ecer / Yard</label><input type="number" className="pos-input" value={addForm.retail_price_yard} onChange={(e) => setAddForm({ ...addForm, retail_price_yard: e.target.value })} /></div>
                      <div><label className="pos-label">Harga Ecer / Meter</label><input type="number" className="pos-input" value={addForm.retail_price_meter} onChange={(e) => setAddForm({ ...addForm, retail_price_meter: e.target.value })} /></div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr 1fr', gap: 10 }}>
                      <div><label className="pos-label">Min Grosir</label><input type="number" className="pos-input" value={addForm.wholesale_min_qty} onChange={(e) => setAddForm({ ...addForm, wholesale_min_qty: e.target.value })} /></div>
                      <div><label className="pos-label">Harga Grosir / Yard</label><input type="number" className="pos-input" value={addForm.wholesale_price_yard} onChange={(e) => setAddForm({ ...addForm, wholesale_price_yard: e.target.value })} /></div>
                      <div><label className="pos-label">Harga Grosir / Meter</label><input type="number" className="pos-input" value={addForm.wholesale_price_meter} onChange={(e) => setAddForm({ ...addForm, wholesale_price_meter: e.target.value })} /></div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div><label className="pos-label">Harga Full Roll / Yard</label><input type="number" className="pos-input" value={addForm.roll_price_yard} onChange={(e) => setAddForm({ ...addForm, roll_price_yard: e.target.value })} /></div>
                      <div><label className="pos-label">Harga Full Roll / Meter</label><input type="number" className="pos-input" value={addForm.roll_price_meter} onChange={(e) => setAddForm({ ...addForm, roll_price_meter: e.target.value })} /></div>
                    </div>
                  </>
                )}
                {canViewCost && (
                  <div>
                    <label className="pos-label">HPP Default (Khusus Owner)</label>
                    <input type="number" className="pos-input" value={addForm.avg_cost} onChange={(e) => setAddForm({ ...addForm, avg_cost: e.target.value })} />
                  </div>
                )}
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setShowAddModal(false)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan Artikel &amp; Warna</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT PRICE MODAL */}
      {editPriceItem && (
        <div className="pos-modal-backdrop" onClick={() => setEditPriceItem(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Edit Harga — {editPriceItem.full_name}</span>
              <button type="button" onClick={() => setEditPriceItem(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveEditPrice}>
              <div className="pos-modal-body">
                {editPriceItem.tracking_type === 'bulk' ? (
                  <div><label className="pos-label">Harga Jual per Kg</label><input type="number" className="pos-input" value={editPriceItem.bulk_price_kg} onChange={(e) => setEditPriceItem({ ...editPriceItem, bulk_price_kg: e.target.value })} /></div>
                ) : (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div><label className="pos-label">Ecer / Yard</label><input type="number" className="pos-input" value={editPriceItem.retail_price_yard} onChange={(e) => setEditPriceItem({ ...editPriceItem, retail_price_yard: e.target.value })} /></div>
                      <div><label className="pos-label">Ecer / Meter</label><input type="number" className="pos-input" value={editPriceItem.retail_price_meter} onChange={(e) => setEditPriceItem({ ...editPriceItem, retail_price_meter: e.target.value })} /></div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr', gap: 10 }}>
                      <div><label className="pos-label">Min Grosir</label><input type="number" className="pos-input" value={editPriceItem.wholesale_min_qty} onChange={(e) => setEditPriceItem({ ...editPriceItem, wholesale_min_qty: e.target.value })} /></div>
                      <div><label className="pos-label">Grosir / Yard</label><input type="number" className="pos-input" value={editPriceItem.wholesale_price_yard} onChange={(e) => setEditPriceItem({ ...editPriceItem, wholesale_price_yard: e.target.value })} /></div>
                      <div><label className="pos-label">Grosir / Meter</label><input type="number" className="pos-input" value={editPriceItem.wholesale_price_meter} onChange={(e) => setEditPriceItem({ ...editPriceItem, wholesale_price_meter: e.target.value })} /></div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div><label className="pos-label">Full Roll / Yard</label><input type="number" className="pos-input" value={editPriceItem.roll_price_yard} onChange={(e) => setEditPriceItem({ ...editPriceItem, roll_price_yard: e.target.value })} /></div>
                      <div><label className="pos-label">Full Roll / Meter</label><input type="number" className="pos-input" value={editPriceItem.roll_price_meter} onChange={(e) => setEditPriceItem({ ...editPriceItem, roll_price_meter: e.target.value })} /></div>
                    </div>
                  </>
                )}
                {canViewCost && (
                  <div><label className="pos-label">HPP (Owner)</label><input type="number" className="pos-input" value={editPriceItem.avg_cost || 0} onChange={(e) => setEditPriceItem({ ...editPriceItem, avg_cost: e.target.value })} /></div>
                )}
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setEditPriceItem(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ROLL SPECIAL ACTION MODAL */}
      {rollActionModal && (
        <div className="pos-modal-backdrop" onClick={() => setRollActionModal(null)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>
                {rollActionModal.type === 'writeoff' && 'Tutup / Habiskan Roll (Susut Potong)'}
                {rollActionModal.type === 'downgrade_bs' && 'Downgrade Sisa Roll ke BS (Kg)'}
                {rollActionModal.type === 'opname' && 'Stock Opname Fisik Roll'}
                {rollActionModal.type === 'return_supplier' && 'Retur Roll Cacat ke Supplier'}
              </span>
              <button type="button" onClick={() => setRollActionModal(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleExecuteRollAction}>
              <div className="pos-modal-body">
                <div style={{ fontSize: 13 }}>
                  Roll: <strong>{rollActionModal.roll.roll_code}</strong> ({rollActionModal.roll.variant?.full_name}) — Sisa saat ini: <strong>{rollActionModal.roll.remaining_qty} {rollActionModal.roll.uom}</strong>
                </div>
                {rollActionModal.type === 'opname' && (
                  <div>
                    <label className="pos-label">Panjang Fisik Hasil Ukur ({rollActionModal.roll.uom})</label>
                    <input type="number" step="any" className="pos-input" value={actionQty} onChange={(e) => setActionQty(e.target.value)} required />
                  </div>
                )}
                {rollActionModal.type === 'downgrade_bs' && (
                  <div>
                    <label className="pos-label">Berat Timbangan BS Masuk (Kg)</label>
                    <input type="number" step="any" className="pos-input" value={actionQty} onChange={(e) => setActionQty(e.target.value)} required />
                  </div>
                )}
                <div>
                  <label className="pos-label">Catatan / Alasan</label>
                  <input type="text" className="pos-input" value={actionNotes} onChange={(e) => setActionNotes(e.target.value)} required />
                </div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setRollActionModal(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-teal">Konfirmasi</button>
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
