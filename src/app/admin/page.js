'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Edit3, X, Store, Users, Power } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';

const EMPTY_OUTLET = {
  id: null,
  code: '',
  name: '',
  address: '',
  phone: '',
  receipt_header: '',
  receipt_footer: 'Terima kasih telah berbelanja!',
  tax_enabled: false,
  tax_rate: 11,
  tax_mode: 'exclusive',
  max_cashier_discount_pct: 10,
  allow_cashier_price_edit: false,
  is_main_warehouse: false,
  is_active: true
};

const EMPTY_USER = {
  id: null,
  name: '',
  email: '',
  password: '',
  role: 'cashier',
  outlet_id: '',
  is_active: true
};

export default function AdminPage() {
  const router = useRouter();
  const { user, selectedOutletId, setSelectedOutletId, loadingSession, refreshSession } = useSession();
  const [tab, setTab] = useState('outlets');

  const [outlets, setOutlets] = useState([]);
  const [users, setUsers] = useState([]);
  const [outletPage, setOutletPage] = useState(1);
  const [userPage, setUserPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [outletModal, setOutletModal] = useState(false);
  const [outletForm, setOutletForm] = useState(EMPTY_OUTLET);

  const [userModal, setUserModal] = useState(false);
  const [userForm, setUserForm] = useState(EMPTY_USER);

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  const loadAll = useCallback(async () => {
    const [oRes, uRes] = await Promise.all([fetch('/api/outlets'), fetch('/api/users')]);
    if (oRes.ok) { const d = await oRes.json(); setOutlets(d.outlets || []); }
    if (uRes.ok) { const d = await uRes.json(); setUsers(d.users || []); }
  }, []);

  useEffect(() => {
    if (loadingSession) return;
    if (!user) return;
    if (user.role !== 'super_admin') { router.replace('/'); return; }
    loadAll();
  }, [user, loadingSession, router, loadAll]);

  const pagedOutlets = useMemo(() => {
    const start = (outletPage - 1) * pageSize;
    return outlets.slice(start, start + pageSize);
  }, [outlets, outletPage, pageSize]);

  const pagedUsers = useMemo(() => {
    const start = (userPage - 1) * pageSize;
    return users.slice(start, start + pageSize);
  }, [users, userPage, pageSize]);

  async function saveOutlet(e) {
    e.preventDefault();
    const method = outletForm.id ? 'PATCH' : 'POST';
    const res = await fetch('/api/outlets', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(outletForm)
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast('Pengaturan toko disimpan!', 'success');
    setOutletModal(false);
    loadAll();
    refreshSession();
  }

  async function saveUser(e) {
    e.preventDefault();
    const method = userForm.id ? 'PATCH' : 'POST';
    const payload = { ...userForm };
    if (userForm.id && !payload.password) delete payload.password;
    const res = await fetch('/api/users', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast('User disimpan!', 'success');
    setUserModal(false);
    loadAll();
  }

  async function toggleOutletActive(o) {
    const next = !o.is_active;
    if (!window.confirm(`${next ? 'Aktifkan' : 'Nonaktifkan'} toko "[${o.code}] ${o.name}"?`)) return;
    const res = await fetch('/api/outlets', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: o.id, is_active: next })
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast(`Toko ${next ? 'diaktifkan' : 'dinonaktifkan'}!`, 'success');
    loadAll();
    refreshSession();
  }

  async function toggleUserActive(u) {
    if (Number(u.id) === Number(user?.id)) {
      showToast('Tidak dapat menonaktifkan akun yang sedang dipakai login.', 'error');
      return;
    }
    const next = !u.is_active;
    if (!window.confirm(`${next ? 'Aktifkan' : 'Nonaktifkan'} user "${u.name}" (${u.email})?`)) return;
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, is_active: next })
    });
    const d = await res.json();
    if (!res.ok) { showToast(d.error, 'error'); return; }
    showToast(`User ${next ? 'diaktifkan' : 'dinonaktifkan'}!`, 'success');
    loadAll();
  }

  return (
    <div className="pos-app">
      <Navbar user={user} outlets={outlets} selectedOutletId={selectedOutletId} onOutletChange={setSelectedOutletId} />

      <div className="pos-page-scroll">
        <div className="pos-page-inner">
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Admin KSS Retail Store — Toko, PPN &amp; User</h1>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748B' }}>
              Atur profil toko, toggle PPN, header/footer struk, dan kelola akun user (1 User = 1 Toko, HPP khusus Super Admin).
            </p>
          </div>

          <div className="pos-tabs">
            <button type="button" className={`pos-tab-btn ${tab === 'outlets' ? 'active' : ''}`} onClick={() => setTab('outlets')}>
              <Store size={14} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} /> Toko &amp; Pengaturan PPN ({outlets.length})
            </button>
            <button type="button" className={`pos-tab-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
              <Users size={14} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} /> User &amp; Role ({users.length})
            </button>
          </div>

          {tab === 'outlets' && (
            <div className="pos-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                <strong>Daftar Toko / Gudang</strong>
                <button type="button" className="pos-btn pos-btn-primary" onClick={() => { setOutletForm(EMPTY_OUTLET); setOutletModal(true); }}>
                  <Plus size={14} /> Tambah Toko
                </button>
              </div>
              <table className="pos-table">
                <thead><tr><th>Kode &amp; Nama</th><th>Alamat &amp; Telp</th><th>PPN</th><th>Aturan Kasir</th><th>Status</th><th style={{ textAlign: 'right' }}>Aksi</th></tr></thead>
                <tbody>
                  {pagedOutlets.map((o) => (
                    <tr key={o.id}>
                      <td><strong>[{o.code}] {o.name}</strong></td>
                      <td style={{ fontSize: 12 }}>{o.address || '-'} {o.phone ? `· ${o.phone}` : ''}</td>
                      <td>
                        <span className={`pos-badge ${o.tax_enabled ? 'pos-badge-teal' : 'pos-badge-neutral'}`}>
                          {o.tax_enabled ? `PPN ${o.tax_rate}% (${o.tax_mode})` : 'PPN OFF'}
                        </span>
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        <div>Max Disc: <strong>{Number(o.max_cashier_discount_pct ?? 10)}%</strong></div>
                        <div style={{ color: '#64748B' }}>Edit Harga: {o.allow_cashier_price_edit ? 'Boleh' : 'Terkunci'}</div>
                      </td>
                      <td><span className={`pos-badge ${o.is_active ? 'pos-badge-success' : 'pos-badge-danger'}`}>{o.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 5 }}>
                          <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setOutletForm(o); setOutletModal(true); }}>
                            <Edit3 size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            className="pos-btn pos-btn-sm"
                            style={{ color: o.is_active ? '#B91C1C' : '#15803D' }}
                            onClick={() => toggleOutletActive(o)}
                          >
                            <Power size={13} /> {o.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={outletPage} pageSize={pageSize} total={outlets.length} onPageChange={setOutletPage} onPageSizeChange={setPageSize} />
            </div>
          )}

          {tab === 'users' && (
            <div className="pos-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                <strong>Daftar User (1 User = 1 Toko)</strong>
                <button type="button" className="pos-btn pos-btn-primary" onClick={() => { setUserForm({ ...EMPTY_USER, outlet_id: outlets[0]?.id || '' }); setUserModal(true); }}>
                  <Plus size={14} /> Tambah User
                </button>
              </div>
              <table className="pos-table">
                <thead><tr><th>Nama &amp; Email</th><th>Role</th><th>Toko</th><th>Status</th><th style={{ textAlign: 'right' }}>Aksi</th></tr></thead>
                <tbody>
                  {pagedUsers.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.name}</strong><div style={{ fontSize: 12, color: '#64748B' }}>{u.email}</div></td>
                      <td><span className="pos-badge pos-badge-purple">{u.role}</span></td>
                      <td>{u.outlet ? `[${u.outlet.code}] ${u.outlet.name}` : 'Semua Toko'}</td>
                      <td><span className={`pos-badge ${u.is_active ? 'pos-badge-success' : 'pos-badge-danger'}`}>{u.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 5 }}>
                          <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setUserForm({ ...u, password: '', outlet_id: u.outlet_id || '' }); setUserModal(true); }}>
                            <Edit3 size={13} /> Edit
                          </button>
                          {Number(u.id) !== Number(user?.id) && (
                            <button
                              type="button"
                              className="pos-btn pos-btn-sm"
                              style={{ color: u.is_active ? '#B91C1C' : '#15803D' }}
                              onClick={() => toggleUserActive(u)}
                            >
                              <Power size={13} /> {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={userPage} pageSize={pageSize} total={users.length} onPageChange={setUserPage} onPageSizeChange={setPageSize} />
            </div>
          )}
        </div>
      </div>

      {/* OUTLET MODAL */}
      {outletModal && (
        <div className="pos-modal-backdrop" onClick={() => setOutletModal(false)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>{outletForm.id ? 'Edit Pengaturan Toko' : 'Tambah Toko Baru'}</span>
              <button type="button" onClick={() => setOutletModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={saveOutlet}>
              <div className="pos-modal-body">
                <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 10 }}>
                  <div><label className="pos-label">Kode</label><input className="pos-input" value={outletForm.code} onChange={(e) => setOutletForm({ ...outletForm, code: e.target.value.toUpperCase() })} required /></div>
                  <div><label className="pos-label">Nama Toko</label><input className="pos-input" value={outletForm.name} onChange={(e) => setOutletForm({ ...outletForm, name: e.target.value })} required /></div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
                  <div><label className="pos-label">Alamat (Struk)</label><input className="pos-input" value={outletForm.address} onChange={(e) => setOutletForm({ ...outletForm, address: e.target.value })} /></div>
                  <div><label className="pos-label">No. Telp / WA (Struk)</label><input className="pos-input" value={outletForm.phone} onChange={(e) => setOutletForm({ ...outletForm, phone: e.target.value })} /></div>
                </div>
                <div><label className="pos-label">Header Struk Thermal</label><textarea className="pos-textarea" rows={2} value={outletForm.receipt_header} onChange={(e) => setOutletForm({ ...outletForm, receipt_header: e.target.value })} /></div>
                <div><label className="pos-label">Footer Struk Thermal</label><input className="pos-input" value={outletForm.receipt_footer} onChange={(e) => setOutletForm({ ...outletForm, receipt_footer: e.target.value })} /></div>
                <div className="pos-card" style={{ background: '#F8FAFC' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={Boolean(outletForm.tax_enabled)} onChange={(e) => setOutletForm({ ...outletForm, tax_enabled: e.target.checked })} />
                    Aktifkan Pajak PPN di Kasir Toko Ini
                  </label>
                  {outletForm.tax_enabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
                      <div><label className="pos-label">Tarif PPN (%)</label><input type="number" step="any" className="pos-input" value={outletForm.tax_rate} onChange={(e) => setOutletForm({ ...outletForm, tax_rate: Number(e.target.value) })} /></div>
                      <div>
                        <label className="pos-label">Mode PPN</label>
                        <select className="pos-select" value={outletForm.tax_mode} onChange={(e) => setOutletForm({ ...outletForm, tax_mode: e.target.value })}>
                          <option value="exclusive">Exclude (Tambah di atas harga)</option>
                          <option value="inclusive">Include (Sudah termasuk harga)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
                <div className="pos-card" style={{ background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>Kontrol Kasir (Diskon &amp; Harga)</strong>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'center' }}>
                    <div>
                      <label className="pos-label">Batas Maksimal Diskon Kasir (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        className="pos-input"
                        value={outletForm.max_cashier_discount_pct ?? 10}
                        onChange={(e) => setOutletForm({ ...outletForm, max_cashier_discount_pct: Number(e.target.value) })}
                      />
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 12.5, cursor: 'pointer', marginTop: 14 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(outletForm.allow_cashier_price_edit)}
                        onChange={(e) => setOutletForm({ ...outletForm, allow_cashier_price_edit: e.target.checked })}
                      />
                      Izinkan Kasir Ubah Harga
                    </label>
                  </div>
                </div>
                {outletForm.id && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={Boolean(outletForm.is_active)} onChange={(e) => setOutletForm({ ...outletForm, is_active: e.target.checked })} />
                    Toko Aktif
                  </label>
                )}
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setOutletModal(false)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan Toko</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* USER MODAL */}
      {userModal && (
        <div className="pos-modal-backdrop" onClick={() => setUserModal(false)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>{userForm.id ? 'Edit User' : 'Tambah User Baru'}</span>
              <button type="button" onClick={() => setUserModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={saveUser}>
              <div className="pos-modal-body">
                <div><label className="pos-label">Nama Lengkap</label><input className="pos-input" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} required /></div>
                <div><label className="pos-label">Email Login</label><input type="email" className="pos-input" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} disabled={Boolean(userForm.id)} required /></div>
                <div><label className="pos-label">Password {userForm.id ? '(kosongkan jika tidak diubah)' : ''}</label><input type="password" className="pos-input" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} required={!userForm.id} /></div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="pos-label">Role</label>
                    <select className="pos-select" value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>
                      <option value="cashier">Kasir (Tanpa HPP)</option>
                      <option value="store_manager">Kepala Toko (Tanpa HPP)</option>
                      <option value="super_admin">Owner / Super Admin (Full HPP)</option>
                    </select>
                  </div>
                  <div>
                    <label className="pos-label">Toko {userForm.role !== 'super_admin' ? '(Wajib 1 Toko)' : '(Opsional)'}</label>
                    <select className="pos-select" value={userForm.outlet_id} onChange={(e) => setUserForm({ ...userForm, outlet_id: e.target.value })} required={userForm.role !== 'super_admin'}>
                      <option value="">{userForm.role === 'super_admin' ? '-- Semua Toko --' : '-- Pilih 1 Toko --'}</option>
                      {outlets.map((o) => <option key={o.id} value={o.id}>[{o.code}] {o.name}</option>)}
                    </select>
                  </div>
                </div>
                {userForm.id && Number(userForm.id) !== Number(user?.id) && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={Boolean(userForm.is_active)} onChange={(e) => setUserForm({ ...userForm, is_active: e.target.checked })} />
                    Akun User Aktif
                  </label>
                )}
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setUserModal(false)}>Batal</button>
                <button type="submit" className="pos-btn pos-btn-primary">Simpan User</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
