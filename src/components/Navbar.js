'use client';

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
  Users
} from 'lucide-react';
import { saveOutletId } from '@/lib/clientUtils';
import { useSession } from '@/components/SessionProvider';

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

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    session.clearSession();
    router.replace('/login');
  }

  return (
    <header className="pos-navbar">
      <div className="pos-nav-left">
        <Link href="/" className="pos-brand">
          <span>{isSuper ? 'KSS RETAIL' : (currentOutlet?.name || 'KSS RETAIL')}</span>
          <span className="pos-brand-badge">POS</span>
        </Link>

        {isSuper && outlets.length > 0 ? (
          <select
            className="pos-outlet-select"
            value={selectedOutletId || currentOutlet?.id || ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              saveOutletId(id);
              session.setSelectedOutletId(id);
              if (onOutletChange) onOutletChange(id);
            }}
          >
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                [{o.code}] {o.name}
              </option>
            ))}
          </select>
        ) : (
          currentOutlet && (
            <span className="pos-outlet-pill">[{currentOutlet.code}]</span>
          )
        )}
      </div>

      <nav className="pos-nav-center">
        <Link href="/" className={`pos-nav-link ${pathname === '/' ? 'active' : ''}`}>
          <ShoppingCart size={14} /> Kasir
        </Link>
        <Link href="/orders" className={`pos-nav-link ${pathname.startsWith('/orders') ? 'active' : ''}`}>
          <ReceiptText size={14} /> Order & Piutang
        </Link>
        <Link href="/customers" className={`pos-nav-link ${pathname.startsWith('/customers') ? 'active' : ''}`}>
          <Users size={14} /> Pelanggan
        </Link>
        {isManager && (
          <>
            <Link href="/inventory" className={`pos-nav-link ${pathname.startsWith('/inventory') ? 'active' : ''}`}>
              <Layers size={14} /> Kain & Roll
            </Link>
            <Link href="/purchases" className={`pos-nav-link ${pathname.startsWith('/purchases') ? 'active' : ''}`}>
              <Truck size={14} /> Pembelian
            </Link>
          </>
        )}
        <Link href="/cash" className={`pos-nav-link ${pathname.startsWith('/cash') ? 'active' : ''}`}>
          <Wallet size={14} /> {isSuper ? 'Kas Besar & Kecil' : 'Kas Kecil'}
        </Link>
        {isManager && (
          <>
            <Link href="/transfers" className={`pos-nav-link ${pathname.startsWith('/transfers') ? 'active' : ''}`}>
              <ArrowLeftRight size={14} /> Transfer
            </Link>
            <Link href="/reports" className={`pos-nav-link ${pathname.startsWith('/reports') ? 'active' : ''}`}>
              <BarChart3 size={14} /> Laporan
            </Link>
          </>
        )}
        {isSuper && (
          <Link href="/admin" className={`pos-nav-link ${pathname.startsWith('/admin') ? 'active' : ''}`}>
            <Settings size={14} /> Admin
          </Link>
        )}
      </nav>

      <div className="pos-nav-right">
        {onShiftClick && (
          <button
            type="button"
            onClick={onShiftClick}
            className={`pos-nav-btn ${activeShift ? 'shift-open' : 'shift-closed'}`}
          >
            <Clock size={13} />
            {activeShift ? 'Shift Aktif' : 'Buka Shift'}
          </button>
        )}
        {user && (
          <span className="pos-outlet-pill" title={`${user.email} (${user.role})`}>
            {user.name}
          </span>
        )}
        <button type="button" onClick={handleLogout} className="pos-nav-btn" title="Keluar">
          <LogOut size={13} />
        </button>
      </div>
    </header>
  );
}
