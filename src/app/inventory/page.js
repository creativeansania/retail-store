'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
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
  Edit3,
  Store,
  Trash2
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import BarcodeLabelModal from '@/components/BarcodeLabelModal';
import CurrencyInput from '@/components/CurrencyInput';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';
import { formatIDR, formatDateTime, exportJsonToExcel } from '@/lib/clientUtils';
import { convertUnitPrice, roundUp100 } from '@/lib/fabricMath';

const ROLL_STATUS = {
  sealed: { label: 'Utuh', cls: 'pos-badge-success' },
  opened: { label: 'Terbuka', cls: 'pos-badge-warn' },
  remnant: { label: 'Sisa Pendek', cls: 'pos-badge-danger' },
  empty: { label: 'Habis', cls: 'pos-badge-neutral' },
  downgraded_bs: { label: 'Jadi BS', cls: 'pos-badge-purple' },
  returned_supplier: { label: 'Retur Sup', cls: 'pos-badge-danger' },
  in_transit: { label: 'Transit', cls: 'pos-badge-teal' }
};

function PriceConversionHint({ price, baseUom }) {
  const num = Number(price || 0);
  const otherUom = baseUom === 'meter' ? 'yard' : 'meter';
  const otherLabel = otherUom === 'meter' ? 'Meter' : 'Yard';
  if (!num || num <= 0) {
    return <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 3 }}>Otomatis / {otherLabel}: Rp 0</div>;
  }
  const roundedBase = roundUp100(num);
  const converted = convertUnitPrice(roundedBase, baseUom, otherUom);
  return (
    <div style={{ fontSize: 11.5, color: '#016368', fontWeight: 600, marginTop: 3 }}>
      → Otomatis / {otherLabel}: <strong>{formatIDR(converted)}</strong>
      {roundedBase !== num ? ` (dasar dibulatkan ke ${formatIDR(roundedBase)})` : ''}
    </div>
  );
}

export default function InventoryPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();
  const [tab, setTab] = useState('products'); // 'products' | 'rolls' | 'movements'

  const [products, setProducts] = useState([]);
  const [rolls, setRolls] = useState([]);
  const [rollsTotal, setRollsTotal] = useState(0);
  const [movements, setMovements] = useState([]);
  const [movementsTotal, setMovementsTotal] = useState(0);
  const [canViewCost, setCanViewCost] = useState(false);
  const [search, setSearch] = useState('');
  const [rollSearch, setRollSearch] = useState('');
  const [rollStatusFilter, setRollStatusFilter] = useState('active');

  // Pagination states per tab
  const [prodPage, setProdPage] = useState(1);
  const [prodPageSize, setProdPageSize] = useState(20);
  const [rollPage, setRollPage] = useState(1);
  const [rollPageSize, setRollPageSize] = useState(25);
  const [movPage, setMovPage] = useState(1);
  const [movPageSize, setMovPageSize] = useState(25);

  // Add Article Modal (single-unit price input -> auto converts companion unit + roundUp100!)
  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    article_name: '',
    category: 'Kain Roll',
    tracking_type: 'roll',
    base_uom: 'yard',
    colors: '',
    retail_price: '',
    wholesale_min_qty: '10',
    wholesale_price: '',
    roll_price: '',
    bulk_price_kg: '45000',
    avg_cost: ''
  });

  // Edit Price Modal (supports per-store prices for super_admin!)
  const [editPriceItem, setEditPriceItem] = useState(null);
  const [editOutletTabId, setEditOutletTabId] = useState(null);
  const [editOutletPrices, setEditOutletPrices] = useState({});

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

  const currentOutlet = useMemo(
    () => outlets.find((o) => Number(o.id) === Number(selectedOutletId)) || user?.outlet || null,
    [outlets, selectedOutletId, user]
  );

  const loadProducts = useCallback(async (outletId, isSuper = false) => {
    if (!outletId) return;
    const res = await fetch(`/api/products?outlet_id=${outletId}${isSuper ? '&include_all_outlets=1' : ''}`);
    if (res.ok) {
      const d = await res.json();
      setProducts(d.items || []);
      setCanViewCost(Boolean(d.can_view_cost));
    }
  }, []);

  const loadRolls = useCallback(async (outletId, statusFilter = 'active', p = 1, ps = 25, q = '') => {
    if (!outletId) return;
    const qs = new URLSearchParams({
      outlet_id: String(outletId),
      status: statusFilter,
      page: String(p),
      page_size: String(ps)
    });
    if (q.trim()) qs.set('search', q.trim());
    const res = await fetch(`/api/rolls?${qs.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setRolls(d.rolls || []);
      setRollsTotal(Number(d.total || 0));
      setCanViewCost(Boolean(d.can_view_cost));
    }
  }, []);

  const loadMovements = useCallback(async (outletId, p = 1, ps = 25) => {
    if (!outletId) return;
    const res = await fetch(`/api/stock-movements?outlet_id=${outletId}&page=${p}&page_size=${ps}`);
    if (res.ok) {
      const d = await res.json();
      setMovements(d.movements || []);
      setMovementsTotal(Number(d.total || 0));
    }
  }, []);

  const refreshActiveTab = useCallback(() => {
    if (!selectedOutletId || !user) return;
    const isSuper = user.role === 'super_admin';
    if (tab === 'products') loadProducts(selectedOutletId, isSuper);
    else if (tab === 'rolls') loadRolls(selectedOutletId, rollStatusFilter, rollPage, rollPageSize, rollSearch);
    else if (tab === 'movements') loadMovements(selectedOutletId, movPage, movPageSize);
  }, [selectedOutletId, user, tab, rollStatusFilter, rollPage, rollPageSize, rollSearch, movPage, movPageSize, loadProducts, loadRolls, loadMovements]);

  useEffect(() => { setProdPage(1); }, [selectedOutletId, search]);
  useEffect(() => { setRollPage(1); }, [selectedOutletId, rollStatusFilter, rollSearch]);
  useEffect(() => { setMovPage(1); }, [selectedOutletId]);

  // Lazy-load ONLY the active tab (cuts initial network load by 3x!)
  useEffect(() => {
    if (!selectedOutletId || !user) return;
    if (tab === 'products') {
      loadProducts(selectedOutletId, user.role === 'super_admin');
    } else if (tab === 'rolls') {
      const t = setTimeout(() => {
        loadRolls(selectedOutletId, rollStatusFilter, rollPage, rollPageSize, rollSearch);
      }, rollSearch ? 220 : 0);
      return () => clearTimeout(t);
    } else if (tab === 'movements') {
      loadMovements(selectedOutletId, movPage, movPageSize);
    }
  }, [selectedOutletId, user, tab, rollStatusFilter, rollPage, rollPageSize, rollSearch, movPage, movPageSize, loadProducts, loadRolls, loadMovements]);

  async function handleAddArticle(e) {
    e.preventDefault();
    const res = await fetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outlet_id: selectedOutletId,
        article_name: addForm.article_name,
        category: addForm.category,
        tracking_type: addForm.tracking_type,
        base_uom: addForm.base_uom,
        colors: addForm.colors,
        retail_price: Number(addForm.retail_price || 0),
        wholesale_min_qty: Number(addForm.wholesale_min_qty || 10),
        wholesale_price: Number(addForm.wholesale_price || 0),
        roll_price: Number(addForm.roll_price || 0),
        bulk_price_kg: Number(addForm.bulk_price_kg || 0),
        avg_cost: addForm.avg_cost !== '' ? Number(addForm.avg_cost) : undefined
      })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast(`Berhasil menambahkan ${(data.variants || []).length} warna kain!`, 'success');
    setShowAddModal(false);
    setAddForm({ ...addForm, article_name: '', colors: '', retail_price: '', wholesale_price: '', roll_price: '', avg_cost: '' });
    refreshActiveTab();
  }

  function openEditPriceModal(p) {
    const isMeter = p.base_uom === 'meter';
    const extractSingle = (pr) => ({
      retail_price: String(isMeter ? (pr?.retail_price_meter || '') : (pr?.retail_price_yard || '')),
      wholesale_min_qty: String(pr?.wholesale_min_qty ?? 10),
      wholesale_price: String(isMeter ? (pr?.wholesale_price_meter || '') : (pr?.wholesale_price_yard || '')),
      roll_price: String(isMeter ? (pr?.roll_price_meter || '') : (pr?.roll_price_yard || '')),
      bulk_price_kg: String(pr?.bulk_price_kg || ''),
      avg_cost: String(pr?.avg_cost ?? '')
    });

    const isSuper = user?.role === 'super_admin';
    const perOutlet = {};
    if (isSuper && outlets.length > 0) {
      for (const o of outlets) {
        const pr = p.outlet_prices?.[o.id] || (Number(o.id) === Number(selectedOutletId) ? p.pricing : null);
        perOutlet[o.id] = extractSingle(pr);
      }
      setEditOutletTabId(Number(selectedOutletId) || outlets[0].id);
    } else {
      perOutlet[selectedOutletId] = extractSingle(p.pricing);
      setEditOutletTabId(Number(selectedOutletId));
    }

    setEditOutletPrices(perOutlet);
    setEditPriceItem({
      variant_id: p.id,
      full_name: p.full_name,
      color_name: p.color_name || '',
      barcode: p.barcode || '',
      tracking_type: p.tracking_type,
      base_uom: p.base_uom || 'yard'
    });
  }

  async function handleDeleteVariant(p) {
    if (!window.confirm(`Hapus / nonaktifkan kain "${p.full_name}"?`)) return;
    const res = await fetch(`/api/products?variant_id=${p.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast(data.soft_deleted ? 'Kain dinonaktifkan (riwayat transaksi tetap aman).' : 'Kain dihapus permanen!', 'success');
    refreshActiveTab();
  }

  function updateEditOutletField(outletId, field, value) {
    setEditOutletPrices((prev) => ({
      ...prev,
      [outletId]: {
        ...(prev[outletId] || {}),
        [field]: value
      }
    }));
  }

  async function handleSaveEditPrice(e) {
    e.preventDefault();
    if (!editPriceItem) return;

    const isSuper = user?.role === 'super_admin';
    let payload;

    if (isSuper && outlets.length > 0) {
      payload = {
        variant_id: editPriceItem.variant_id,
        full_name: editPriceItem.full_name,
        color_name: editPriceItem.color_name,
        barcode: editPriceItem.barcode,
        outlet_id: selectedOutletId,
        outlet_prices: outlets.map((o) => {
          const row = editOutletPrices[o.id] || {};
          return {
            outlet_id: o.id,
            retail_price: Number(row.retail_price || 0),
            wholesale_min_qty: Number(row.wholesale_min_qty || 10),
            wholesale_price: Number(row.wholesale_price || 0),
            roll_price: Number(row.roll_price || 0),
            bulk_price_kg: Number(row.bulk_price_kg || 0),
            avg_cost: row.avg_cost !== '' ? Number(row.avg_cost) : undefined
          };
        })
      };
    } else {
      const row = editOutletPrices[selectedOutletId] || {};
      payload = {
        variant_id: editPriceItem.variant_id,
        full_name: editPriceItem.full_name,
        color_name: editPriceItem.color_name,
        barcode: editPriceItem.barcode,
        outlet_id: selectedOutletId,
        retail_price: Number(row.retail_price || 0),
        wholesale_min_qty: Number(row.wholesale_min_qty || 10),
        wholesale_price: Number(row.wholesale_price || 0),
        roll_price: Number(row.roll_price || 0),
        bulk_price_kg: Number(row.bulk_price_kg || 0),
        avg_cost: canViewCost && row.avg_cost !== '' ? Number(row.avg_cost) : undefined
      };
    }

    const res = await fetch('/api/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error, 'error'); return; }
    showToast('Harga per toko & konversi otomatis berhasil disimpan!', 'success');
    setEditPriceItem(null);
    refreshActiveTab();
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
              harga_ecer: 26000,
              min_grosir: 10,
              harga_grosir: 24000,
              harga_roll: 22000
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
      refreshActiveTab();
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
    refreshActiveTab();
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => (p.full_name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q));
  }, [products, search]);

  const pagedProducts = useMemo(() => {
    const start = (prodPage - 1) * prodPageSize;
    return filteredProducts.slice(start, start + prodPageSize);
  }, [filteredProducts, prodPage, prodPageSize]);

  const activeEditRow = editOutletTabId ? (editOutletPrices[editOutletTabId] || {}) : {};
  const addBaseLabel = addForm.base_uom === 'meter' ? 'Meter' : 'Yard';
  const editBaseLabel = editPriceItem?.base_uom === 'meter' ? 'Meter' : 'Yard';

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Master Kain, Roll/Lot, Barcode &amp; Stok</h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
                Harga diisi 1 satuan saja (Yard atau Meter) → satuan lainnya otomatis dikonversi &amp; round up Rp 100. Harga masing-masing toko bisa berbeda.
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
              Stok per Roll &amp; Barcode {rollsTotal > 0 ? `(${rollsTotal})` : ''}
            </button>
            <button type="button" className={`pos-tab-btn ${tab === 'movements' ? 'active' : ''}`} onClick={() => setTab('movements')}>
              Kartu Stok / Mutasi {movementsTotal > 0 ? `(${movementsTotal})` : ''}
            </button>
          </div>

          {/* TAB 1: PRODUCTS */}
          {tab === 'products' && (
            <div className="pos-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
                <div className="pos-search-box" style={{ maxWidth: 400 }}>
                  <Search size={15} className="pos-search-icon" />
                  <input className="pos-search-input" placeholder="Cari artikel, warna, atau SKU..." value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                {currentOutlet && (
                  <span className="pos-badge pos-badge-purple" style={{ padding: '6px 10px', fontSize: 12 }}>
                    <Store size={13} /> Harga &amp; Stok Toko: [{currentOutlet.code}] {currentOutlet.name}
                  </span>
                )}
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
                      {canViewCost && <th style={{ textAlign: 'right' }}>HPP (Avg)</th>}
                      <th style={{ textAlign: 'right' }}>Stok Tersedia</th>
                      <th style={{ textAlign: 'right' }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedProducts.map((p) => (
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
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 5 }}>
                            <button
                              type="button"
                              className="pos-btn pos-btn-sm"
                              onClick={() => openEditPriceModal(p)}
                            >
                              <Edit3 size={13} /> {user?.role === 'super_admin' ? 'Edit & Harga' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              className="pos-btn pos-btn-sm"
                              style={{ color: '#B91C1C' }}
                              title="Nonaktifkan / Hapus Kain"
                              onClick={() => handleDeleteVariant(p)}
                            >
                              <Trash2 size={13} /> Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={prodPage}
                pageSize={prodPageSize}
                total={filteredProducts.length}
                onPageChange={setProdPage}
                onPageSizeChange={setProdPageSize}
              />
            </div>
          )}

          {/* TAB 2: ROLLS & BARCODE LABEL PRINTING */}
          {tab === 'rolls' && (
            <div className="pos-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
                  <div className="pos-search-box" style={{ maxWidth: 340 }}>
                    <Search size={15} className="pos-search-icon" />
                    <input className="pos-search-input" placeholder="Cari kode roll, kode lot, nama kain..." value={rollSearch} onChange={(e) => setRollSearch(e.target.value)} />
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
                          checked={rolls.length > 0 && selectedRollIds.length === rolls.length}
                          onChange={(e) => setSelectedRollIds(e.target.checked ? rolls.map((r) => r.id) : [])}
                        />
                      </th>
                      <th>Kode / Barcode Roll</th>
                      <th>Kain &amp; Warna</th>
                      <th>Kode Lot</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Awal → Sisa</th>
                      {canViewCost && <th style={{ textAlign: 'right' }}>Harga Beli Roll</th>}
                      <th style={{ textAlign: 'right' }}>Aksi Khusus Kain</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rolls.map((r) => {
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
              <Pagination
                page={rollPage}
                pageSize={rollPageSize}
                total={rollsTotal}
                onPageChange={setRollPage}
                onPageSizeChange={setRollPageSize}
                pageSizeOptions={[15, 25, 50, 100]}
              />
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
              <Pagination
                page={movPage}
                pageSize={movPageSize}
                total={movementsTotal}
                onPageChange={setMovPage}
                onPageSizeChange={setMovPageSize}
                pageSizeOptions={[15, 25, 50, 100]}
              />
            </div>
          )}
        </div>
      </div>

      {/* ADD ARTICLE & BULK COLORS MODAL (Single-UoM price input + auto-conversion!) */}
      {showAddModal && (
        <div className="pos-modal-backdrop" onClick={() => setShowAddModal(false)}>
          <div className="pos-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Tambah Artikel Kain — {currentOutlet ? `[${currentOutlet.code}] ${currentOutlet.name}` : ''}</span>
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
                    <label className="pos-label">Satuan Dasar Stok &amp; Harga</label>
                    <select className="pos-select" value={addForm.base_uom} onChange={(e) => setAddForm({ ...addForm, base_uom: e.target.value })} disabled={addForm.tracking_type === 'bulk'}>
                      <option value="yard">Yard (Meter otomatis konversi)</option>
                      <option value="meter">Meter (Yard otomatis konversi)</option>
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
                    <CurrencyInput className="pos-input" value={addForm.bulk_price_kg} onValueChange={(raw) => setAddForm({ ...addForm, bulk_price_kg: raw })} />
                  </div>
                ) : (
                  <div className="pos-card" style={{ background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>
                      Isi harga per <strong>{addBaseLabel}</strong> saja — harga per <strong>{addForm.base_uom === 'meter' ? 'Yard' : 'Meter'}</strong> otomatis dihitung &amp; round up Rp 100.
                    </div>
                    <div>
                      <label className="pos-label">Harga Ecer / {addBaseLabel} (Rp)</label>
                      <CurrencyInput className="pos-input" value={addForm.retail_price} onValueChange={(raw) => setAddForm({ ...addForm, retail_price: raw })} placeholder="26.000" />
                      <PriceConversionHint price={addForm.retail_price} baseUom={addForm.base_uom} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 10 }}>
                      <div>
                        <label className="pos-label">Min Grosir ({addForm.base_uom})</label>
                        <input type="number" className="pos-input" value={addForm.wholesale_min_qty} onChange={(e) => setAddForm({ ...addForm, wholesale_min_qty: e.target.value })} />
                      </div>
                      <div>
                        <label className="pos-label">Harga Grosir / {addBaseLabel} (Rp)</label>
                        <CurrencyInput className="pos-input" value={addForm.wholesale_price} onValueChange={(raw) => setAddForm({ ...addForm, wholesale_price: raw })} placeholder="24.000" />
                        <PriceConversionHint price={addForm.wholesale_price} baseUom={addForm.base_uom} />
                      </div>
                    </div>
                    <div>
                      <label className="pos-label">Harga Full Roll / {addBaseLabel} (Rp)</label>
                      <CurrencyInput className="pos-input" value={addForm.roll_price} onValueChange={(raw) => setAddForm({ ...addForm, roll_price: raw })} placeholder="22.000" />
                      <PriceConversionHint price={addForm.roll_price} baseUom={addForm.base_uom} />
                    </div>
                  </div>
                )}

                {canViewCost && (
                  <div>
                    <label className="pos-label">HPP Awal / {addForm.tracking_type === 'bulk' ? 'Kg' : addBaseLabel} (Khusus Owner — Metode Average)</label>
                    <CurrencyInput className="pos-input" value={addForm.avg_cost} onValueChange={(raw) => setAddForm({ ...addForm, avg_cost: raw })} placeholder="16.500" />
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

      {/* EDIT PRICE MODAL (Single-UoM + Multi-Store Price Support!) */}
      {editPriceItem && (
        <div className="pos-modal-backdrop" onClick={() => setEditPriceItem(null)}>
          <div className="pos-modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Atur Harga per Toko — {editPriceItem.full_name}</span>
              <button type="button" onClick={() => setEditPriceItem(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveEditPrice}>
              <div className="pos-modal-body">
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8 }}>
                  <div>
                    <label className="pos-label">Nama Kain &amp; Warna</label>
                    <input className="pos-input" value={editPriceItem.full_name} onChange={(e) => setEditPriceItem({ ...editPriceItem, full_name: e.target.value })} required />
                  </div>
                  <div>
                    <label className="pos-label">Warna</label>
                    <input className="pos-input" value={editPriceItem.color_name || ''} onChange={(e) => setEditPriceItem({ ...editPriceItem, color_name: e.target.value })} />
                  </div>
                  <div>
                    <label className="pos-label">Barcode SKU</label>
                    <input className="pos-input" value={editPriceItem.barcode || ''} onChange={(e) => setEditPriceItem({ ...editPriceItem, barcode: e.target.value })} />
                  </div>
                </div>
                {user?.role === 'super_admin' && outlets.length > 0 ? (
                  <div>
                    <label className="pos-label">Pilih Toko (Harga tiap toko bisa berbeda)</label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {outlets.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          className={`pos-btn pos-btn-sm ${Number(editOutletTabId) === Number(o.id) ? 'pos-btn-primary' : ''}`}
                          onClick={() => setEditOutletTabId(o.id)}
                        >
                          <Store size={12} /> [{o.code}] {o.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#5B3B53', background: '#F3EDF1', padding: '7px 10px', borderRadius: 6 }}>
                    Harga Khusus Toko: {currentOutlet ? `[${currentOutlet.code}] ${currentOutlet.name}` : '-'}
                  </div>
                )}

                {editPriceItem.tracking_type === 'bulk' ? (
                  <div>
                    <label className="pos-label">Harga Jual per Kg (Rp)</label>
                    <CurrencyInput
                      className="pos-input"
                      value={activeEditRow.bulk_price_kg || ''}
                      onValueChange={(raw) => updateEditOutletField(editOutletTabId, 'bulk_price_kg', raw)}
                    />
                  </div>
                ) : (
                  <div className="pos-card" style={{ background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>
                      Satuan dasar kain ini: <strong>{editBaseLabel.toUpperCase()}</strong>. Cukup isi harga per {editBaseLabel}, harga per {editPriceItem.base_uom === 'meter' ? 'Yard' : 'Meter'} otomatis dikonversi &amp; round up Rp 100.
                    </div>
                    <div>
                      <label className="pos-label">Harga Ecer / {editBaseLabel} (Rp)</label>
                      <CurrencyInput
                        className="pos-input"
                        value={activeEditRow.retail_price || ''}
                        onValueChange={(raw) => updateEditOutletField(editOutletTabId, 'retail_price', raw)}
                      />
                      <PriceConversionHint price={activeEditRow.retail_price} baseUom={editPriceItem.base_uom} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '105px 1fr', gap: 10 }}>
                      <div>
                        <label className="pos-label">Min Grosir</label>
                        <input
                          type="number"
                          className="pos-input"
                          value={activeEditRow.wholesale_min_qty ?? '10'}
                          onChange={(e) => updateEditOutletField(editOutletTabId, 'wholesale_min_qty', e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="pos-label">Harga Grosir / {editBaseLabel} (Rp)</label>
                        <CurrencyInput
                          className="pos-input"
                          value={activeEditRow.wholesale_price || ''}
                          onValueChange={(raw) => updateEditOutletField(editOutletTabId, 'wholesale_price', raw)}
                        />
                        <PriceConversionHint price={activeEditRow.wholesale_price} baseUom={editPriceItem.base_uom} />
                      </div>
                    </div>
                    <div>
                      <label className="pos-label">Harga Full Roll / {editBaseLabel} (Rp)</label>
                      <CurrencyInput
                        className="pos-input"
                        value={activeEditRow.roll_price || ''}
                        onValueChange={(raw) => updateEditOutletField(editOutletTabId, 'roll_price', raw)}
                      />
                      <PriceConversionHint price={activeEditRow.roll_price} baseUom={editPriceItem.base_uom} />
                    </div>
                  </div>
                )}

                {canViewCost && (
                  <div>
                    <label className="pos-label">HPP Average / {editPriceItem.tracking_type === 'bulk' ? 'Kg' : editBaseLabel} (Owner)</label>
                    <CurrencyInput
                      className="pos-input"
                      value={activeEditRow.avg_cost || ''}
                      onValueChange={(raw) => updateEditOutletField(editOutletTabId, 'avg_cost', raw)}
                    />
                  </div>
                )}
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setEditPriceItem(null)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">
                  {user?.role === 'super_admin' && outlets.length > 1 ? 'Simpan Harga Semua Toko' : 'Simpan Perubahan'}
                </button>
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
