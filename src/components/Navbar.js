'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ShoppingCart,
  Layers,
  Truck,
  ReceiptText,
  Wallet,
  ArrowLeftRight,
  BarChart3,
  Settings,
  Clock,
  LogOut,
  Users,
  ChevronDown,
  Menu,
  X,
  Store,
  Briefcase,
  Package,
  Coins
} from 'lucide-react';
import { saveOutletId } from '@/lib/clientUtils';
import { useSession } from '@/components/SessionProvider';

const ROLE_LABEL = {
  super_admin: 'Owner / Super Admin',
  store_manager: 'Kepala Toko',
  cashier: 'Kasir'
};

export default function Navbar({
  user: propUser,
  outlets: propOutlets,
  selectedOutletId: propOutletId,
  onOutletChange,
  activeShift,
  onShiftClick
}) {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  const user = propUser ?? session.user;
  const outlets = propOutlets && propOutlets.length > 0 ? propOutlets : session.outlets;
  const selectedOutletId = propOutletId ?? session.selectedOutletId;
  const role = user?.role || 'cashier';
  const isSuper = role === 'super_admin';
  const isManager = role === 'super_admin' || role === 'store_manager';
  const currentOutlet = outlets.find((o) => Number(o.id) === Number(selectedOutletId)) || user?.outlet;

  const [openMenu, setOpenMenu] = useState(null); // 'sales' | 'warehouse' | 'finance' | 'user' | null
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef(null);

  // Close dropdowns on route change, outside click, or Escape
  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleOutside(e) {
      if (navRef.current && !navRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    session.clearSession();
    router.replace('/login');
  }

  function handleOutletSwitch(id) {
    saveOutletId(id);
    session.setSelectedOutletId(id);
    if (onOutletChange) onOutletChange(id);
  }

  const salesItems = [
    { href: '/orders', label: 'Order & Piutang', desc: 'Riwayat nota, cicilan AR, retur & void', icon: ReceiptText },
    { href: '/customers', label: 'Pelanggan & Limit', desc: 'Master pelanggan & batas piutang', icon: Users }
  ];

  const warehouseItems = [
    { href: '/inventory', label: 'Master Kain & Roll', desc: 'Artikel, harga per toko, roll & barcode', icon: Layers },
    { href: '/purchases', label: 'Pembelian & PO', desc: 'Buat PO, penerimaan parsial & supplier', icon: Truck },
    { href: '/transfers', label: 'Transfer Antar Toko', desc: 'Kirim & terima roll antar cabang', icon: ArrowLeftRight }
  ];

  const financeItems = [
    {
      href: '/cash',
      label: isSuper ? 'Kas Besar & Kecil' : 'Kas Kecil & Biaya',
      desc: isSuper ? 'Gaji karyawan, kas besar, kas kecil & setoran' : 'Pengeluaran harian, kas kecil & setoran',
      icon: Wallet
    },
    ...(isManager
      ? [{ href: '/reports', label: 'Laporan Keuangan', desc: 'Omzet, HPP Average, laba bersih & Excel', icon: BarChart3 }]
      : [])
  ];

  const isSalesActive = pathname.startsWith('/orders') || pathname.startsWith('/customers');
  const isWarehouseActive = pathname.startsWith('/inventory') || pathname.startsWith('/purchases') || pathname.startsWith('/transfers');
  const isFinanceActive = pathname.startsWith('/cash') || pathname.startsWith('/reports');

  const shortUserName = (user?.name || 'User').split(/\s+/)[0];
  const userInitial = shortUserName.slice(0, 1).toUpperCase();

  function renderDropdown(key, label, IconComp, isActive, items) {
    const isOpen = openMenu === key;
    return (
      <div className="pos-nav-drop-wrap">
        <button
          type="button"
          className={`pos-nav-link ${isActive || isOpen ? 'active' : ''}`}
          onClick={() => setOpenMenu(isOpen ? null : key)}
          aria-expanded={isOpen}
        >
          <IconComp size={14} />
          <span>{label}</span>
          <ChevronDown size={13} style={{ opacity: 0.8, transform: isOpen ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s' }} />
        </button>

        {isOpen && (
          <div className="pos-nav-dropdown">
            {items.map((item) => {
              const SubIcon = item.icon;
              const subActive = pathname.startsWith(item.href);
              return (
                <Link key={item.href} href={item.href} className={`pos-nav-drop-item ${subActive ? 'active' : ''}`}>
                  <span className="pos-nav-drop-icon"><SubIcon size={16} /></span>
                  <span>
                    <span className="pos-nav-drop-title">{item.label}</span>
                    <span className="pos-nav-drop-desc">{item.desc}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <header className="pos-navbar" ref={navRef}>
      {/* LEFT: Brand + Compact Outlet Switcher */}
      <div className="pos-nav-left">
        <button
          type="button"
          className="pos-nav-hamburger"
          aria-label="Buka Menu"
          onClick={() => setMobileOpen((v) => !v)}
        >
          {mobileOpen ? <X size={18} /> : <Menu size={18} />}
        </button>

        <Link href="/" className="pos-brand">
          <span>KSS</span>
          <span className="pos-brand-badge">POS</span>
        </Link>

        {isSuper && outlets.length > 0 ? (
          <select
            className="pos-outlet-select"
            value={selectedOutletId || currentOutlet?.id || ''}
            onChange={(e) => handleOutletSwitch(Number(e.target.value))}
            title={currentOutlet ? `[${currentOutlet.code}] ${currentOutlet.name}` : 'Pilih Toko'}
          >
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                [{o.code}] {o.name}
              </option>
            ))}
          </select>
        ) : (
          currentOutlet && (
            <span className="pos-outlet-pill" title={currentOutlet.name}>
              <Store size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
              [{currentOutlet.code}]
            </span>
          )
        )}
      </div>

      {/* CENTER: Spacious Grouped Navigation (Desktop) */}
      <nav className="pos-nav-center">
        <Link href="/" className={`pos-nav-link ${pathname === '/' ? 'active' : ''}`}>
          <ShoppingCart size={14} /> Kasir
        </Link>

        {isManager ? (
          <>
            {renderDropdown('sales', 'Penjualan', Briefcase, isSalesActive, salesItems)}
            {renderDropdown('warehouse', 'Gudang', Package, isWarehouseActive, warehouseItems)}
            {renderDropdown('finance', 'Keuangan', Coins, isFinanceActive, financeItems)}
          </>
        ) : (
          <>
            <Link href="/orders" className={`pos-nav-link ${pathname.startsWith('/orders') ? 'active' : ''}`}>
              <ReceiptText size={14} /> Order &amp; Piutang
            </Link>
            <Link href="/customers" className={`pos-nav-link ${pathname.startsWith('/customers') ? 'active' : ''}`}>
              <Users size={14} /> Pelanggan
            </Link>
            <Link href="/cash" className={`pos-nav-link ${pathname.startsWith('/cash') ? 'active' : ''}`}>
              <Wallet size={14} /> Kas Kecil
            </Link>
          </>
        )}

        {isSuper && (
          <Link href="/admin" className={`pos-nav-link ${pathname.startsWith('/admin') ? 'active' : ''}`}>
            <Settings size={14} /> Admin
          </Link>
        )}
      </nav>

      {/* RIGHT: Shift Status + Clean User Dropdown */}
      <div className="pos-nav-right">
        {onShiftClick && (
          <button
            type="button"
            onClick={onShiftClick}
            className={`pos-nav-btn ${activeShift ? 'shift-open' : 'shift-closed'}`}
          >
            <Clock size={13} />
            <span>{activeShift ? 'Shift Aktif' : 'Buka Shift'}</span>
          </button>
        )}

        {user && (
          <div className="pos-nav-drop-wrap">
            <button
              type="button"
              className={`pos-nav-user-btn ${openMenu === 'user' ? 'active' : ''}`}
              onClick={() => setOpenMenu(openMenu === 'user' ? null : 'user')}
            >
              <span className="pos-nav-avatar">{userInitial}</span>
              <span className="pos-nav-username">{shortUserName}</span>
              <ChevronDown size={12} style={{ opacity: 0.8 }} />
            </button>

            {openMenu === 'user' && (
              <div className="pos-nav-dropdown pos-nav-dropdown-right" style={{ minWidth: 230 }}>
                <div style={{ padding: '10px 12px', borderBottom: '1px solid #E2E8F0' }}>
                  <div style={{ fontWeight: 800, fontSize: 13.5, color: '#0F172A' }}>{user.name}</div>
                  <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 1 }}>{user.email}</div>
                  <span className="pos-badge pos-badge-purple" style={{ marginTop: 6 }}>
                    {ROLE_LABEL[user.role] || user.role}
                  </span>
                </div>
                <button type="button" className="pos-nav-drop-logout" onClick={handleLogout}>
                  <LogOut size={15} /> Keluar dari Aplikasi
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MOBILE / TABLET SLIDE-DOWN DRAWER */}
      {mobileOpen && (
        <div className="pos-mobile-drawer">
          <div className="pos-mobile-section">
            <Link href="/" className={`pos-mobile-link ${pathname === '/' ? 'active' : ''}`}>
              <ShoppingCart size={16} /> Kasir POS
            </Link>
          </div>

          <div className="pos-mobile-section">
            <div className="pos-mobile-heading">Penjualan</div>
            {salesItems.map((item) => {
              const SubIcon = item.icon;
              return (
                <Link key={item.href} href={item.href} className={`pos-mobile-link ${pathname.startsWith(item.href) ? 'active' : ''}`}>
                  <SubIcon size={16} /> {item.label}
                </Link>
              );
            })}
          </div>

          {isManager && (
            <div className="pos-mobile-section">
              <div className="pos-mobile-heading">Gudang &amp; Stok</div>
              {warehouseItems.map((item) => {
                const SubIcon = item.icon;
                return (
                  <Link key={item.href} href={item.href} className={`pos-mobile-link ${pathname.startsWith(item.href) ? 'active' : ''}`}>
                    <SubIcon size={16} /> {item.label}
                  </Link>
                );
              })}
            </div>
          )}

          <div className="pos-mobile-section">
            <div className="pos-mobile-heading">Keuangan</div>
            {financeItems.map((item) => {
              const SubIcon = item.icon;
              return (
                <Link key={item.href} href={item.href} className={`pos-mobile-link ${pathname.startsWith(item.href) ? 'active' : ''}`}>
                  <SubIcon size={16} /> {item.label}
                </Link>
              );
            })}
          </div>

          {isSuper && (
            <div className="pos-mobile-section">
              <div className="pos-mobile-heading">Pengaturan</div>
              <Link href="/admin" className={`pos-mobile-link ${pathname.startsWith('/admin') ? 'active' : ''}`}>
                <Settings size={16} /> Admin (Toko &amp; User)
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
