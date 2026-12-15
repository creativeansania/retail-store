'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Search,
  ScanBarcode,
  ShoppingBag,
  User,
  Trash2,
  CreditCard,
  ArrowLeft,
  CheckCircle2,
  Delete,
  Plus,
  X,
  AlertTriangle,
  Layers,
  PauseCircle,
  PlayCircle,
  Lock
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import ThermalReceiptModal from '@/components/ThermalReceiptModal';
import ShiftReceiptModal from '@/components/ShiftReceiptModal';
import CurrencyInput from '@/components/CurrencyInput';
import Pagination from '@/components/Pagination';
import { useSession } from '@/components/SessionProvider';
import {
  formatIDR,
  playBeep
} from '@/lib/clientUtils';
import {
  convertLength,
  resolveUnitPrice,
  computeLineTotals,
  computeTax,
  round2,
  round3
} from '@/lib/fabricMath';

const STATUS_ROLL_LABEL = {
  sealed: { text: 'Utuh', cls: 'pos-badge-success' },
  opened: { text: 'Terbuka', cls: 'pos-badge-warn' },
  remnant: { text: 'Sisa', cls: 'pos-badge-danger' }
};

function lineTotal(l) {
  return computeLineTotals(l.sold_qty, l.unit_price, l.discount_pct);
}

export default function CashierPage() {
  const { user, outlets, selectedOutletId, setSelectedOutletId } = useSession();

  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeShift, setActiveShift] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('Semua');
  const [catalogPage, setCatalogPage] = useState(1);
  const catalogPageSize = 24;

  // Cart & Odoo Numpad
  const [cart, setCart] = useState([]);
  const [selectedKey, setSelectedKey] = useState(null);
  const [numpadMode, setNumpadMode] = useState('qty'); // 'qty' | 'disc' | 'price'
  const [numpadBuf, setNumpadBuf] = useState('');

  // Roll Picker Modal (supports single cut OR multi-select Full Roll!)
  const [rollModalVariant, setRollModalVariant] = useState(null);
  const [selectedRollIds, setSelectedRollIds] = useState([]);
  const [cutRoll, setCutRoll] = useState(null);
  const [cutQty, setCutQty] = useState('1');
  const [cutUom, setCutUom] = useState('meter');

  // Customer modal
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [showCustModal, setShowCustModal] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [editCustMode, setEditCustMode] = useState(false);

  // Payment Screen Overlay (Split Payment + DP/Piutang)
  const [showPayment, setShowPayment] = useState(false);
  const [payments, setPayments] = useState([{ payment_method: 'cash', amount: '', payment_ref: '' }]);
  const [allowCredit, setAllowCredit] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);

  // Shift Modal & Closed Shift Receipt
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [openingCash, setOpeningCash] = useState('0');
  const [countedCash, setCountedCash] = useState('0');
  const [shiftNotes, setShiftNotes] = useState('');
  const [savingShift, setSavingShift] = useState(false);
  const [closedShiftReceipt, setClosedShiftReceipt] = useState(null);

  // Hold / Parkir Carts (#2)
  const [heldCarts, setHeldCarts] = useState([]);
  const [showHoldModal, setShowHoldModal] = useState(false);
  const hydratedCartOutletRef = useRef(null);

  const [toast, setToast] = useState(null);
  const toastRef = useRef(null);
  const scanBufRef = useRef('');
  const scanTimeRef = useRef(0);

  const showToast = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
    if (toastRef.current) clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const currentOutlet = useMemo(
    () => outlets.find((o) => Number(o.id) === Number(selectedOutletId)) || user?.outlet || null,
    [outlets, selectedOutletId, user]
  );

  // Load customers once when user is ready
  useEffect(() => {
    if (!user) return;
    fetch('/api/customers')
      .then((r) => (r.ok ? r.json() : null))
      .then((cd) => {
        if (cd) setCustomers(cd.customers || []);
      })
      .catch(() => {});
  }, [user]);

  const loadOutletData = useCallback(async (outletId) => {
    if (!outletId) return;
    setLoading(true);
    try {
      const [pRes, sRes] = await Promise.all([
        fetch(`/api/products?outlet_id=${outletId}&in_stock_only=1`),
        fetch(`/api/shifts?outlet_id=${outletId}`)
      ]);
      if (pRes.ok) {
        const pd = await pRes.json();
        setProducts(pd.items || []);
      }
      if (sRes.ok) {
        const sd = await sRes.json();
        setActiveShift(sd.activeShift || null);
        if (sd.activeShift?.liveSummary) {
          setCountedCash(String(Math.round(sd.activeShift.liveSummary.expected_cash || 0)));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedOutletId) return;
    // Restore saved cart & held carts from localStorage for this outlet (#2)
    hydratedCartOutletRef.current = null;
    try {
      const savedDraft = window.localStorage.getItem(`kss_pos_cart_${selectedOutletId}`);
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        setCart(Array.isArray(parsed.cart) ? parsed.cart : []);
        setSelectedKey(parsed.cart?.[0]?.key || null);
        setSelectedCustomerId(parsed.selectedCustomerId || '');
        setCustomerName(parsed.customerName || 'Walk-in Customer');
        setCustomerPhone(parsed.customerPhone || '');
        setOrderNotes(parsed.orderNotes || '');
      } else {
        setCart([]);
        setSelectedKey(null);
      }
      const savedHolds = window.localStorage.getItem(`kss_pos_holds_${selectedOutletId}`);
      setHeldCarts(savedHolds ? JSON.parse(savedHolds) : []);
    } catch {
      setCart([]);
      setSelectedKey(null);
      setHeldCarts([]);
    }
    hydratedCartOutletRef.current = selectedOutletId;
    loadOutletData(selectedOutletId);
  }, [selectedOutletId, loadOutletData]);

  // Persist active cart automatically to localStorage (#2)
  useEffect(() => {
    if (!selectedOutletId || hydratedCartOutletRef.current !== selectedOutletId) return;
    try {
      window.localStorage.setItem(
        `kss_pos_cart_${selectedOutletId}`,
        JSON.stringify({ cart, selectedCustomerId, customerName, customerPhone, orderNotes })
      );
    } catch {
      // ignore quota errors
    }
  }, [selectedOutletId, cart, selectedCustomerId, customerName, customerPhone, orderNotes]);

  const saveHeldCarts = useCallback((outletId, list) => {
    setHeldCarts(list);
    try {
      window.localStorage.setItem(`kss_pos_holds_${outletId}`, JSON.stringify(list));
    } catch {
      // ignore
    }
  }, []);

  function handleHoldCurrentCart() {
    if (!selectedOutletId || cart.length === 0) return;
    const entry = {
      id: Date.now(),
      savedAt: new Date().toISOString(),
      customerId: selectedCustomerId,
      customerName: customerName || 'Walk-in Customer',
      customerPhone,
      orderNotes,
      cart,
      grandTotal: totals.grandTotal
    };
    const next = [entry, ...heldCarts].slice(0, 20);
    saveHeldCarts(selectedOutletId, next);
    setCart([]);
    setSelectedKey(null);
    setSelectedCustomerId('');
    setCustomerName('Walk-in Customer');
    setCustomerPhone('');
    setOrderNotes('');
    showToast(`Keranjang "${entry.customerName}" diparkir (${entry.cart.length} item).`, 'success');
  }

  function handleResumeHeldCart(entry) {
    if (!selectedOutletId) return;
    if (cart.length > 0 && !window.confirm('Keranjang aktif saat ini akan diganti dengan keranjang parkir. Lanjutkan?')) {
      return;
    }
    setCart(entry.cart || []);
    setSelectedKey(entry.cart?.[0]?.key || null);
    setSelectedCustomerId(entry.customerId || '');
    setCustomerName(entry.customerName || 'Walk-in Customer');
    setCustomerPhone(entry.customerPhone || '');
    setOrderNotes(entry.orderNotes || '');
    saveHeldCarts(selectedOutletId, heldCarts.filter((h) => h.id !== entry.id));
    setShowHoldModal(false);
    showToast(`Keranjang "${entry.customerName}" dilanjutkan!`, 'success');
  }

  function handleDeleteHeldCart(id) {
    if (!selectedOutletId) return;
    saveHeldCarts(selectedOutletId, heldCarts.filter((h) => h.id !== id));
  }

  // Helper: add roll or bulk line to cart
  const pushCartLine = useCallback((line) => {
    setCart((prev) => {
      const exists = prev.find((x) => x.key === line.key);
      if (exists) {
        if (line.sale_mode === 'full_roll') {
          showToast(`Roll ${line.roll_code} sudah ada di keranjang.`, 'error');
          return prev;
        }
        const nextQty = round3(exists.sold_qty + line.sold_qty);
        const nextBase = convertLength(nextQty, exists.sold_uom, exists.base_uom);
        if (exists.max_base_qty > 0 && nextBase > exists.max_base_qty + 0.001) {
          showToast(`Stok roll tersisa ${exists.max_base_qty} ${exists.base_uom}`, 'error');
          return prev;
        }
        return prev.map((x) => (x.key === line.key ? { ...x, sold_qty: nextQty } : x));
      }
      return [...prev, line];
    });
    setSelectedKey(line.key);
    setNumpadBuf('');
  }, [showToast]);

  // Scan barcode lookup (matches Roll Barcode OR Variant SKU/Barcode!)
  const handleBarcodeScan = useCallback((rawCode) => {
    const code = String(rawCode || '').trim().toLowerCase();
    if (!code) return false;

    for (const v of products) {
      const matchedRoll = (v.rolls || []).find(
        (r) => (r.barcode || '').toLowerCase() === code || (r.roll_code || '').toLowerCase() === code
      );
      if (matchedRoll) {
        playBeep('ok');
        setRollModalVariant(v);
        setCutRoll(matchedRoll);
        setSelectedRollIds([matchedRoll.id]);
        setCutUom(matchedRoll.uom);
        setCutQty('1');
        showToast(`Roll ditemukan: ${matchedRoll.roll_code} (${matchedRoll.remaining_qty} ${matchedRoll.uom})`, 'success');
        return true;
      }
      if ((v.barcode || '').toLowerCase() === code || (v.sku || '').toLowerCase() === code) {
        playBeep('ok');
        if (v.tracking_type === 'bulk') {
          const unitPrice = resolveUnitPrice(v.pricing, { saleMode: 'bulk', soldQty: 1, soldUom: 'kg' });
          pushCartLine({
            key: `bulk-${v.id}`,
            variant_id: v.id,
            roll_id: null,
            roll_code: '',
            dye_lot: '',
            sku: v.sku,
            product_name: v.full_name,
            sale_mode: 'bulk',
            sold_qty: 1,
            sold_uom: 'kg',
            base_uom: 'kg',
            max_base_qty: v.available_qty,
            unit_price: unitPrice,
            discount_pct: 0,
            pricing: v.pricing
          });
        } else {
          setRollModalVariant(v);
          setCutRoll(v.rolls?.[0] || null);
          setSelectedRollIds([]);
          setCutUom(v.base_uom || 'yard');
          setCutQty('1');
        }
        return true;
      }
    }

    playBeep('err');
    showToast(`Barcode "${rawCode}" tidak ditemukan di stok toko ini.`, 'error');
    return false;
  }, [products, pushCartLine, showToast]);

  // Global USB/Bluetooth HID Scanner listener
  useEffect(() => {
    function onKey(e) {
      if (showPayment || rollModalVariant || showCustModal || showShiftModal || completedOrder) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      const now = Date.now();
      if (now - scanTimeRef.current > 100) scanBufRef.current = '';
      scanTimeRef.current = now;

      if (e.key === 'Enter') {
        if (scanBufRef.current.length >= 3) {
          e.preventDefault();
          const code = scanBufRef.current;
          scanBufRef.current = '';
          handleBarcodeScan(code);
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        scanBufRef.current += e.key;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPayment, rollModalVariant, showCustModal, showShiftModal, completedOrder, handleBarcodeScan]);

  function openProductCard(v) {
    if (v.tracking_type === 'bulk') {
      const unitPrice = resolveUnitPrice(v.pricing, { saleMode: 'bulk', soldQty: 1, soldUom: 'kg' });
      pushCartLine({
        key: `bulk-${v.id}`,
        variant_id: v.id,
        roll_id: null,
        roll_code: '',
        dye_lot: '',
        sku: v.sku,
        product_name: v.full_name,
        sale_mode: 'bulk',
        sold_qty: 1,
        sold_uom: 'kg',
        base_uom: 'kg',
        max_base_qty: v.available_qty,
        unit_price: unitPrice,
        discount_pct: 0,
        pricing: v.pricing
      });
      return;
    }
    setRollModalVariant(v);
    setSelectedRollIds([]);
    setCutRoll(v.rolls?.[0] || null);
    setCutUom(v.base_uom || 'yard');
    setCutQty('1');
  }

  function handleAddFullRolls() {
    if (!rollModalVariant || selectedRollIds.length === 0) return;
    for (const rid of selectedRollIds) {
      const r = (rollModalVariant.rolls || []).find((x) => x.id === rid);
      if (!r) continue;
      const qty = Number(r.remaining_qty || 0);
      const unitPrice = resolveUnitPrice(rollModalVariant.pricing, {
        saleMode: 'full_roll',
        soldQty: qty,
        soldUom: r.uom
      });
      pushCartLine({
        key: `roll-full-${r.id}`,
        variant_id: rollModalVariant.id,
        roll_id: r.id,
        roll_code: r.roll_code,
        dye_lot: r.dye_lot || '',
        sku: rollModalVariant.sku,
        product_name: rollModalVariant.full_name,
        sale_mode: 'full_roll',
        sold_qty: qty,
        sold_uom: r.uom,
        base_uom: r.uom,
        max_base_qty: qty,
        unit_price: unitPrice,
        discount_pct: 0,
        pricing: rollModalVariant.pricing
      });
    }
    setRollModalVariant(null);
  }

  function handleAddCutFromRoll() {
    if (!rollModalVariant || !cutRoll) return;
    const qty = round3(Number(cutQty || 0));
    if (qty <= 0) {
      showToast('Masukkan panjang potong > 0', 'error');
      return;
    }
    const baseDeduct = convertLength(qty, cutUom, cutRoll.uom);
    if (baseDeduct > Number(cutRoll.remaining_qty || 0) + 0.001) {
      showToast(`Melebihi sisa roll (${cutRoll.remaining_qty} ${cutRoll.uom})`, 'error');
      return;
    }
    const minW = Number(rollModalVariant.pricing?.wholesale_min_qty || 10);
    const saleMode = qty >= minW && (rollModalVariant.pricing?.wholesale_price_yard > 0 || rollModalVariant.pricing?.wholesale_price_meter > 0)
      ? 'wholesale'
      : 'retail';
    const unitPrice = resolveUnitPrice(rollModalVariant.pricing, {
      saleMode,
      soldQty: qty,
      soldUom: cutUom
    });

    pushCartLine({
      key: `roll-cut-${cutRoll.id}-${cutUom}`,
      variant_id: rollModalVariant.id,
      roll_id: cutRoll.id,
      roll_code: cutRoll.roll_code,
      dye_lot: cutRoll.dye_lot || '',
      sku: rollModalVariant.sku,
      product_name: rollModalVariant.full_name,
      sale_mode: saleMode,
      sold_qty: qty,
      sold_uom: cutUom,
      base_uom: cutRoll.uom,
      max_base_qty: Number(cutRoll.remaining_qty || 0),
      unit_price: unitPrice,
      discount_pct: 0,
      pricing: rollModalVariant.pricing
    });
    setRollModalVariant(null);
  }

  // Numpad logic (supports decimal qty, % disc, free price edit)
  function handleNumpad(k) {
    if (!selectedKey) return;
    const line = cart.find((x) => x.key === selectedKey);
    if (!line) return;

    if (k === 'BACK') {
      if (numpadBuf.length > 1) {
        const nb = numpadBuf.slice(0, -1);
        setNumpadBuf(nb);
        applyLineEdit(line, Number(nb) || 0);
      } else if (numpadBuf.length === 1) {
        setNumpadBuf('');
        applyLineEdit(line, 0);
      } else if (numpadMode === 'qty') {
        setCart((prev) => {
          const next = prev.filter((x) => x.key !== selectedKey);
          setSelectedKey(next.length ? next[next.length - 1].key : null);
          return next;
        });
      } else {
        applyLineEdit(line, 0);
      }
      return;
    }

    if (k === '.' && numpadBuf.includes('.')) return;
    const nb = numpadBuf + k;
    setNumpadBuf(nb);
    if (nb === '.' || nb.endsWith('.')) return;
    const parsed = Number(nb);
    if (!Number.isNaN(parsed)) applyLineEdit(line, parsed);
  }

  function applyLineEdit(line, val) {
    setCart((prev) =>
      prev
        .map((x) => {
          if (x.key !== line.key) return x;
          if (numpadMode === 'qty') {
            if (x.sale_mode === 'full_roll') return x;
            const baseNeeded = convertLength(val, x.sold_uom, x.base_uom);
            if (x.max_base_qty > 0 && baseNeeded > x.max_base_qty + 0.001) {
              showToast(`Maksimal sisa roll: ${x.max_base_qty} ${x.base_uom}`, 'error');
              return x;
            }
            const minW = Number(x.pricing?.wholesale_min_qty || 0);
            const hasWPrice = Number(x.pricing?.wholesale_price_yard || 0) > 0 || Number(x.pricing?.wholesale_price_meter || 0) > 0;
            const nextSaleMode =
              x.sale_mode === 'bulk'
                ? 'bulk'
                : minW > 0 && hasWPrice && val >= minW
                ? 'wholesale'
                : 'retail';
            const nextPrice = resolveUnitPrice(x.pricing, {
              saleMode: nextSaleMode,
              soldQty: val,
              soldUom: x.sold_uom
            });
            return { ...x, sale_mode: nextSaleMode, sold_qty: val, unit_price: nextPrice || x.unit_price };
          }
          if (numpadMode === 'disc') {
            let nextDisc = Math.min(100, Math.max(0, val));
            if (user?.role === 'cashier') {
              const maxDisc = Number(currentOutlet?.max_cashier_discount_pct ?? 10);
              if (nextDisc > maxDisc) {
                showToast(`Maksimal diskon kasir adalah ${maxDisc}%`, 'error');
                nextDisc = maxDisc;
              }
            }
            return { ...x, discount_pct: nextDisc };
          }
          if (numpadMode === 'price') {
            if (user?.role === 'cashier' && !currentOutlet?.allow_cashier_price_edit) {
              showToast('Edit harga dikunci untuk kasir.', 'error');
              return x;
            }
            return { ...x, unit_price: Math.max(0, val) };
          }
          return x;
        })
        .filter((x) => x.sold_qty > 0 || numpadMode !== 'qty')
    );
  }

  function switchLineUom(line, nextUom) {
    if (line.sold_uom === nextUom || line.sale_mode === 'bulk') return;
    const nextQty = line.sale_mode === 'full_roll'
      ? convertLength(line.max_base_qty, line.base_uom, nextUom)
      : line.sold_qty;
    const nextPrice = resolveUnitPrice(line.pricing, {
      saleMode: line.sale_mode,
      soldQty: nextQty,
      soldUom: nextUom
    });
    setCart((prev) =>
      prev.map((x) =>
        x.key === line.key ? { ...x, sold_uom: nextUom, sold_qty: nextQty, unit_price: nextPrice || x.unit_price } : x
      )
    );
  }

  const categories = useMemo(() => {
    const s = new Set();
    for (const p of products) s.add(p.category || 'Kain Roll');
    return ['Semua', ...[...s].sort()];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCat !== 'Semua' && (p.category || 'Kain Roll') !== selectedCat) return false;
      if (!q) return true;
      return (
        (p.full_name || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.color_name || '').toLowerCase().includes(q) ||
        (p.rolls || []).some((r) => (r.roll_code || '').toLowerCase().includes(q) || (r.dye_lot || '').toLowerCase().includes(q))
      );
    });
  }, [products, selectedCat, searchQuery]);

  useEffect(() => {
    setCatalogPage(1);
  }, [searchQuery, selectedCat, selectedOutletId]);

  const pagedProducts = useMemo(() => {
    const start = (catalogPage - 1) * catalogPageSize;
    return filteredProducts.slice(start, start + catalogPageSize);
  }, [filteredProducts, catalogPage]);

  const totals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    for (const l of cart) {
      const t = lineTotal(l);
      subtotal += t.gross;
      discountTotal += t.disc;
    }
    const net = Math.max(0, subtotal - discountTotal);
    const { taxAmount, grandTotal } = computeTax(net, {
      taxEnabled: Boolean(currentOutlet?.tax_enabled),
      taxRate: Number(currentOutlet?.tax_rate || 11),
      taxMode: currentOutlet?.tax_mode || 'exclusive'
    });
    return { subtotal, discountTotal, taxAmount, grandTotal };
  }, [cart, currentOutlet]);

  function openPayment() {
    if (cart.length === 0) return;
    if (!activeShift) {
      showToast('Shift kasir belum dibuka! Buka shift terlebih dahulu sebelum pembayaran.', 'error');
      setShowShiftModal(true);
      return;
    }
    setPayments([{ payment_method: 'cash', amount: String(totals.grandTotal), payment_ref: '' }]);
    setAllowCredit(false);
    setDueDate('');
    setShowPayment(true);
  }

  const totalTendered = round2(payments.reduce((s, p) => s + Number(p.amount || 0), 0));
  const changeAmt = Math.max(0, round2(totalTendered - totals.grandTotal));
  const remainingAmt = Math.max(0, round2(totals.grandTotal - totalTendered));

  async function handleValidateOrder() {
    if (submitting) return;
    if (!allowCredit && remainingAmt > 0) {
      showToast('Nominal bayar masih kurang. Aktifkan DP / Tempo jika pelanggan hutang.', 'error');
      return;
    }
    if (allowCredit && customerName === 'Walk-in Customer') {
      showToast('Untuk transaksi DP / Piutang, pilih atau isi nama pelanggan terlebih dahulu.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outlet_id: selectedOutletId,
          shift_id: activeShift?.id || null,
          customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
          customer_name: customerName,
          customer_phone: customerPhone,
          notes: orderNotes,
          tax_enabled: Boolean(currentOutlet?.tax_enabled),
          allow_credit: allowCredit,
          due_date: allowCredit ? (dueDate || null) : null,
          payments: payments.map((p) => ({
            payment_method: p.payment_method,
            amount: Number(p.amount || 0),
            payment_ref: p.payment_ref || ''
          })),
          lines: cart
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan order.');

      setShowPayment(false);
      setCart([]);
      setSelectedKey(null);
      setSelectedCustomerId('');
      setCustomerName('Walk-in Customer');
      setCustomerPhone('');
      setOrderNotes('');
      setCompletedOrder(data.order);
      loadOutletData(selectedOutletId);
      showToast(`Order ${data.order.order_number} berhasil!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateCustomer(e) {
    e.preventDefault();
    if (!newCustName.trim()) return;
    if (editCustMode && selectedCustomerId) {
      const res = await fetch('/api/customers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: Number(selectedCustomerId), name: newCustName, phone: newCustPhone })
      });
      const data = await res.json();
      if (res.ok && data.customer) {
        setCustomers((prev) => prev.map((c) => (c.id === data.customer.id ? data.customer : c)));
        setCustomerName(data.customer.name);
        setCustomerPhone(data.customer.phone || '');
        setNewCustName('');
        setNewCustPhone('');
        setEditCustMode(false);
        showToast(`Pelanggan ${data.customer.name} diperbarui`, 'success');
      } else {
        showToast(data.error || 'Gagal memperbarui pelanggan', 'error');
      }
      return;
    }
    const res = await fetch('/api/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newCustName, phone: newCustPhone, customer_type: 'wholesale' })
    });
    const data = await res.json();
    if (res.ok && data.customer) {
      setCustomers((prev) => [...prev, data.customer]);
      setSelectedCustomerId(String(data.customer.id));
      setCustomerName(data.customer.name);
      setCustomerPhone(data.customer.phone || '');
      setNewCustName('');
      setNewCustPhone('');
      setShowCustModal(false);
      showToast(`Pelanggan ${data.customer.name} ditambahkan`, 'success');
    }
  }

  async function handleDeleteCustomer() {
    if (!selectedCustomerId) return;
    const c = customers.find((x) => String(x.id) === String(selectedCustomerId));
    if (!c) return;
    if (!window.confirm(`Hapus / nonaktifkan pelanggan "${c.name}"?`)) return;
    const res = await fetch(`/api/customers?id=${c.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Gagal menghapus pelanggan', 'error'); return; }
    setCustomers((prev) => prev.filter((x) => x.id !== c.id));
    setSelectedCustomerId('');
    setCustomerName('Walk-in Customer');
    setCustomerPhone('');
    setEditCustMode(false);
    setNewCustName('');
    setNewCustPhone('');
    showToast(`Pelanggan ${c.name} dihapus`, 'success');
  }

  async function handleShiftSubmit(e) {
    e.preventDefault();
    setSavingShift(true);
    try {
      const payload = activeShift
        ? { action: 'close', outlet_id: selectedOutletId, shift_id: activeShift.id, counted_cash: Number(countedCash || 0), notes: shiftNotes }
        : { action: 'open', outlet_id: selectedOutletId, opening_cash: Number(openingCash || 0), notes: shiftNotes };
      const res = await fetch('/api/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      showToast(activeShift ? 'Shift ditutup!' : 'Shift dibuka!', 'success');
      if (activeShift && data.shift) {
        setClosedShiftReceipt({
          shift: data.shift,
          summary: data.summary || activeShift.liveSummary,
          outlet: data.outlet || currentOutlet
        });
      }
      setShowShiftModal(false);
      setShiftNotes('');
      loadOutletData(selectedOutletId);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingShift(false);
    }
  }

  return (
    <div className="pos-app">
      <Navbar
        user={user}
        outlets={outlets}
        selectedOutletId={selectedOutletId}
        onOutletChange={setSelectedOutletId}
        activeShift={activeShift}
        onShiftClick={() => setShowShiftModal(true)}
      />

      <div className="pos-workspace">
        {/* LEFT PANE: Cart + Odoo Numpad */}
        <section className="pos-left-pane">
          {!activeShift && selectedOutletId && (
            <div className="pos-shift-alert">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <AlertTriangle size={14} /> Shift kasir belum dibuka
              </span>
              <button type="button" className="pos-btn pos-btn-sm pos-btn-primary" onClick={() => setShowShiftModal(true)}>
                Buka Shift
              </button>
            </div>
          )}

          <div className="pos-cart-list">
            {cart.length === 0 ? (
              <div className="pos-cart-empty">
                <ShoppingBag size={40} strokeWidth={1.5} style={{ opacity: 0.35 }} />
                <div style={{ fontWeight: 700, fontSize: 14.5 }}>Keranjang Kain Kosong</div>
                <div style={{ fontSize: 12.5 }}>Scan barcode roll atau klik kain di sebelah kanan</div>
              </div>
            ) : (
              cart.map((l) => {
                const t = lineTotal(l);
                const isSel = l.key === selectedKey;
                return (
                  <div
                    key={l.key}
                    className={`pos-cart-line ${isSel ? 'selected' : ''}`}
                    onClick={() => { setSelectedKey(l.key); setNumpadBuf(''); }}
                  >
                    <div className="pos-cart-line-top">
                      <span>{l.product_name}</span>
                      <span>{formatIDR(t.sub)}</span>
                    </div>
                    <div className="pos-cart-line-sub">
                      <span>
                        <strong>{l.sold_qty} {l.sold_uom}</strong> × {formatIDR(l.unit_price)}
                        {l.discount_pct > 0 && <span className="pos-badge pos-badge-warn" style={{ marginLeft: 5 }}>-{l.discount_pct}%</span>}
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {l.sale_mode === 'full_roll' && <span className="pos-badge pos-badge-purple">FULL ROLL</span>}
                        {l.sale_mode === 'wholesale' && <span className="pos-badge pos-badge-teal">GROSIR</span>}
                        {l.roll_code && <span style={{ fontFamily: 'monospace', fontSize: 11 }}>{l.roll_code}</span>}
                      </span>
                    </div>
                    {isSel && l.sale_mode !== 'bulk' && (
                      <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
                        <span style={{ fontSize: 11, color: '#475569', fontWeight: 600 }}>Satuan Jual:</span>
                        {['yard', 'meter'].map((u) => (
                          <button
                            key={u}
                            type="button"
                            className={`pos-btn pos-btn-sm ${l.sold_uom === u ? 'pos-btn-teal' : ''}`}
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => switchLineUom(l, u)}
                          >
                            {u.toUpperCase()}
                          </button>
                        ))}
                        {l.sold_uom !== l.base_uom && (
                          <span style={{ fontSize: 11, color: '#016368' }}>
                            (potong {convertLength(l.sold_qty, l.sold_uom, l.base_uom)} {l.base_uom})
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="pos-cart-summary">
            <div className="pos-summary-row"><span>Subtotal ({cart.length} baris)</span><span>{formatIDR(totals.subtotal)}</span></div>
            {totals.discountTotal > 0 && (
              <div className="pos-summary-row" style={{ color: '#B45309' }}><span>Diskon</span><span>-{formatIDR(totals.discountTotal)}</span></div>
            )}
            {currentOutlet?.tax_enabled && (
              <div className="pos-summary-row">
                <span>PPN {currentOutlet.tax_rate}% ({currentOutlet.tax_mode === 'inclusive' ? 'Incl' : 'Excl'})</span>
                <span>{formatIDR(totals.taxAmount)}</span>
              </div>
            )}
            <div className="pos-summary-total">
              <span>Total</span>
              <span style={{ color: '#016368' }}>{formatIDR(totals.grandTotal)}</span>
            </div>
          </div>

          <div className="pos-action-bar">
            <button type="button" className="pos-action-btn" onClick={() => setShowCustModal(true)}>
              <User size={14} /> {customerName}
            </button>
            <button type="button" className="pos-action-btn" disabled={!cart.length} onClick={handleHoldCurrentCart} title="Parkir / tahan keranjang ini">
              <PauseCircle size={14} /> Parkir
            </button>
            <button
              type="button"
              className="pos-action-btn"
              style={heldCarts.length > 0 ? { color: '#714B67', fontWeight: 800 } : undefined}
              onClick={() => setShowHoldModal(true)}
            >
              <PlayCircle size={14} /> Tahan ({heldCarts.length})
            </button>
            <button type="button" className="pos-action-btn" style={{ color: '#B91C1C' }} disabled={!cart.length} onClick={() => { setCart([]); setSelectedKey(null); }}>
              <Trash2 size={14} /> Batal
            </button>
          </div>

          <div className="pos-pad-container">
            <button type="button" className="pos-pay-cta" disabled={!cart.length} onClick={openPayment}>
              <CreditCard size={22} />
              <span>{activeShift ? 'Payment' : 'Buka Shift'}</span>
              <span style={{ fontSize: 11.5 }}>{formatIDR(totals.grandTotal)}</span>
            </button>

            <div className="pos-numpad">
              {['1', '2', '3'].map((k) => <button key={k} type="button" className="pos-key" onClick={() => handleNumpad(k)}>{k}</button>)}
              <button type="button" className={`pos-key pos-key-mode ${numpadMode === 'qty' ? 'active' : ''}`} onClick={() => { setNumpadMode('qty'); setNumpadBuf(''); }}>Qty</button>

              {['4', '5', '6'].map((k) => <button key={k} type="button" className="pos-key" onClick={() => handleNumpad(k)}>{k}</button>)}
              <button type="button" className={`pos-key pos-key-mode ${numpadMode === 'disc' ? 'active' : ''}`} onClick={() => { setNumpadMode('disc'); setNumpadBuf(''); }}>
                % Disc{user?.role === 'cashier' ? ` ≤${Number(currentOutlet?.max_cashier_discount_pct ?? 10)}%` : ''}
              </button>

              {['7', '8', '9'].map((k) => <button key={k} type="button" className="pos-key" onClick={() => handleNumpad(k)}>{k}</button>)}
              <button
                type="button"
                className={`pos-key pos-key-mode ${numpadMode === 'price' ? 'active' : ''}`}
                disabled={user?.role === 'cashier' && !currentOutlet?.allow_cashier_price_edit}
                title={user?.role === 'cashier' && !currentOutlet?.allow_cashier_price_edit ? 'Edit harga dikunci untuk kasir' : 'Ubah harga satuan'}
                onClick={() => { setNumpadMode('price'); setNumpadBuf(''); }}
              >
                {user?.role === 'cashier' && !currentOutlet?.allow_cashier_price_edit ? <><Lock size={12} /> Price</> : 'Price'}
              </button>

              <button type="button" className="pos-key" onClick={() => handleNumpad('00')}>00</button>
              <button type="button" className="pos-key" onClick={() => handleNumpad('0')}>0</button>
              <button type="button" className="pos-key" onClick={() => handleNumpad('.')}>.</button>
              <button type="button" className="pos-key" style={{ color: '#B91C1C' }} onClick={() => handleNumpad('BACK')}><Delete size={17} /></button>
            </div>
          </div>
        </section>

        {/* RIGHT PANE: Search/Barcode + Categories + Fabric Grid */}
        <section className="pos-right-pane">
          <div className="pos-catalog-header">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className="pos-search-box">
                <Search size={15} className="pos-search-icon" />
                <input
                  type="text"
                  className="pos-search-input"
                  placeholder="Scan barcode roll atau cari kain / warna / lot lalu Enter..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      e.preventDefault();
                      if (handleBarcodeScan(searchQuery)) setSearchQuery('');
                    }
                  }}
                />
              </div>
              <span className="pos-badge pos-badge-purple" style={{ padding: '7px 11px', fontSize: 12 }}>
                <ScanBarcode size={14} /> {filteredProducts.length} Warna Tersedia
              </span>
            </div>
            <div className="pos-categories">
              {categories.map((c) => (
                <button key={c} type="button" className={`pos-cat-pill ${selectedCat === c ? 'active' : ''}`} onClick={() => setSelectedCat(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="pos-cart-empty">Memuat stok kain toko...</div>
          ) : filteredProducts.length === 0 ? (
            <div className="pos-cart-empty">
              <Layers size={42} strokeWidth={1.4} style={{ opacity: 0.35 }} />
              <div style={{ fontWeight: 700 }}>Belum ada kain berstok di toko ini</div>
              <div style={{ fontSize: 12.5 }}>Input stok awal / barang masuk di menu <b>Kain &amp; Roll</b> atau <b>Pembelian</b>.</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <div className="pos-product-grid" style={{ flex: 1 }}>
                {pagedProducts.map((p) => {
                const isBulk = p.tracking_type === 'bulk';
                const priceYard = resolveUnitPrice(p.pricing, { saleMode: 'retail', soldUom: 'yard' });
                const priceMeter = resolveUnitPrice(p.pricing, { saleMode: 'retail', soldUom: 'meter' });
                return (
                  <button key={p.id} type="button" className="pos-product-card" onClick={() => openProductCard(p)}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <span className="pos-badge pos-badge-purple">{p.category}</span>
                      <span className="pos-badge pos-badge-success">
                        {isBulk ? `${p.available_qty} kg` : `${p.roll_count} Roll (${p.available_qty} ${p.base_uom})`}
                      </span>
                    </div>
                    <div style={{ fontWeight: 800, fontSize: 13.5, lineHeight: 1.25 }}>{p.full_name}</div>
                    <div style={{ fontSize: 11, color: '#64748B', fontFamily: 'monospace' }}>{p.sku}</div>
                    <div style={{ marginTop: 'auto', paddingTop: 6, borderTop: '1px dashed #E2E8F0', fontSize: 12, fontWeight: 700, color: '#016368' }}>
                      {isBulk ? (
                        <div>{formatIDR(p.pricing?.bulk_price_kg)} / kg</div>
                      ) : (
                        <>
                          <div>{formatIDR(priceYard)} / yd · {formatIDR(priceMeter)} / m</div>
                          {(p.pricing?.roll_price_yard > 0 || p.pricing?.roll_price_meter > 0) && (
                            <div style={{ fontSize: 11, color: '#714B67' }}>
                              Roll: {formatIDR(resolveUnitPrice(p.pricing, { saleMode: 'full_roll', soldUom: p.base_uom }))} / {p.base_uom}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
              </div>
              {filteredProducts.length > catalogPageSize && (
                <div style={{ padding: '0 14px 10px' }}>
                  <Pagination
                    page={catalogPage}
                    pageSize={catalogPageSize}
                    total={filteredProducts.length}
                    onPageChange={setCatalogPage}
                  />
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* ROLL PICKER MODAL (Multi-Select Full Roll OR Cut Ecer Yard/Meter) */}
      {rollModalVariant && (
        <div className="pos-modal-backdrop" onClick={() => setRollModalVariant(null)}>
          <div className="pos-modal" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Pilih Roll — {rollModalVariant.full_name}</span>
              <button type="button" onClick={() => setRollModalVariant(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div className="pos-modal-body">
              <div style={{ fontSize: 12.5, color: '#475569' }}>
                Centang 1 atau beberapa roll untuk <b>Jual Full Roll</b> sekaligus, atau klik 1 roll lalu masukkan panjang <b>Potong Eceran (Yard / Meter)</b>.
              </div>

              <div className="pos-table-wrap" style={{ maxHeight: 230, border: '1px solid #E2E8F0', borderRadius: 8 }}>
                <table className="pos-table">
                  <thead>
                    <tr>
                      <th style={{ width: 34 }}></th>
                      <th>Kode Roll</th>
                      <th>Kode Lot</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Sisa Panjang</th>
                      <th>Pilih Ecer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(rollModalVariant.rolls || []).map((r) => {
                      const st = STATUS_ROLL_LABEL[r.status] || { text: r.status, cls: 'pos-badge-neutral' };
                      const checked = selectedRollIds.includes(r.id);
                      const isCutTarget = cutRoll?.id === r.id;
                      return (
                        <tr key={r.id} style={{ background: isCutTarget ? '#E6F4F5' : undefined }}>
                          <td>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedRollIds((prev) =>
                                  e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                                );
                              }}
                            />
                          </td>
                          <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{r.roll_code}</td>
                          <td>{r.dye_lot || '-'}</td>
                          <td><span className={`pos-badge ${st.cls}`}>{st.text}</span></td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{r.remaining_qty} {r.uom}</td>
                          <td>
                            <button
                              type="button"
                              className={`pos-btn pos-btn-sm ${isCutTarget ? 'pos-btn-teal' : ''}`}
                              onClick={() => { setCutRoll(r); setCutUom(r.uom); }}
                            >
                              {isCutTarget ? 'Dipilih' : 'Potong'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {selectedRollIds.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, background: '#F3EDF1', borderRadius: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#5B3B53' }}>
                    {selectedRollIds.length} Roll dicentang untuk Jual Full Roll
                  </span>
                  <button type="button" className="pos-btn pos-btn-primary" onClick={handleAddFullRolls}>
                    + Tambah {selectedRollIds.length} Full Roll ke Keranjang
                  </button>
                </div>
              )}

              {cutRoll && (
                <div className="pos-card" style={{ background: '#F8FAFC' }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
                    Potong Eceran dari Roll <span style={{ fontFamily: 'monospace' }}>{cutRoll.roll_code}</span> (Sisa: {cutRoll.remaining_qty} {cutRoll.uom})
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px auto', gap: 8, alignItems: 'end' }}>
                    <div>
                      <label className="pos-label">Panjang Jual (Desimal OK)</label>
                      <input
                        type="number"
                        step="any"
                        className="pos-input"
                        value={cutQty}
                        onChange={(e) => setCutQty(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="pos-label">Satuan Jual</label>
                      <select className="pos-select" value={cutUom} onChange={(e) => setCutUom(e.target.value)}>
                        <option value="yard">Yard</option>
                        <option value="meter">Meter</option>
                      </select>
                    </div>
                    <button type="button" className="pos-btn pos-btn-teal" onClick={handleAddCutFromRoll}>
                      + Tambah Eceran
                    </button>
                  </div>
                  {cutUom !== cutRoll.uom && Number(cutQty) > 0 && (
                    <div style={{ marginTop: 6, fontSize: 12, color: '#016368', fontWeight: 600 }}>
                      Konversi otomatis: {cutQty} {cutUom} = memotong {convertLength(Number(cutQty), cutUom, cutRoll.uom)} {cutRoll.uom} dari roll.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PAYMENT SCREEN OVERLAY (Split Payment + DP / Tempo Piutang) */}
      {showPayment && (
        <div style={{ position: 'fixed', inset: '54px 0 0 0', zIndex: 45, background: '#F2F4F7', display: 'flex', flexDirection: 'column' }}>
          <div style={{ background: '#FFF', borderBottom: '1px solid #D8DCE3', padding: '10px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" className="pos-btn" onClick={() => setShowPayment(false)} disabled={submitting}>
              <ArrowLeft size={15} /> Kembali ke Kasir
            </button>
            <strong style={{ fontSize: 16 }}>Pembayaran — {currentOutlet?.name}</strong>
            <button type="button" className="pos-btn pos-btn-teal" disabled={submitting} onClick={handleValidateOrder}>
              <CheckCircle2 size={16} /> {submitting ? 'Memproses...' : 'Validate & Cetak Struk'}
            </button>
          </div>

          <div className="pos-pay-grid">
            <div className="pos-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: '#F8FAFC', border: '1px solid #D8DCE3', borderRadius: 10, padding: 14, textAlign: 'center' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>TOTAL TAGIHAN</div>
                <div style={{ fontSize: 34, fontWeight: 800, color: '#016368' }}>{formatIDR(totals.grandTotal)}</div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13.5 }}>Baris Pembayaran (Support Split Payment)</strong>
                <button
                  type="button"
                  className="pos-btn pos-btn-sm pos-btn-primary"
                  onClick={() => setPayments((prev) => [...prev, { payment_method: 'transfer', amount: String(remainingAmt || 0), payment_ref: '' }])}
                >
                  <Plus size={13} /> Tambah Metode Bayar
                </button>
              </div>

              {payments.map((p, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '140px 1fr 1fr auto', gap: 8, alignItems: 'center' }}>
                  <select
                    className="pos-select"
                    value={p.payment_method}
                    onChange={(e) => setPayments((prev) => prev.map((x, i) => (i === idx ? { ...x, payment_method: e.target.value } : x)))}
                  >
                    <option value="cash">Tunai (Cash)</option>
                    <option value="qris">QRIS</option>
                    <option value="transfer">Transfer Bank</option>
                    <option value="edc">EDC / Kartu</option>
                  </select>
                  <CurrencyInput
                    className="pos-input"
                    placeholder="Nominal Rp"
                    value={p.amount}
                    onValueChange={(raw) => setPayments((prev) => prev.map((x, i) => (i === idx ? { ...x, amount: raw } : x)))}
                  />
                  <input
                    type="text"
                    className="pos-input"
                    placeholder="No Ref / Bank (opsional)"
                    value={p.payment_ref}
                    onChange={(e) => setPayments((prev) => prev.map((x, i) => (i === idx ? { ...x, payment_ref: e.target.value } : x)))}
                  />
                  {payments.length > 1 && (
                    <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => setPayments((prev) => prev.filter((_, i) => i !== idx))}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="pos-btn pos-btn-sm" onClick={() => setPayments([{ payment_method: 'cash', amount: String(totals.grandTotal), payment_ref: '' }])}>Uang Pas</button>
                {[50000, 100000, 500000, 1000000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className="pos-btn pos-btn-sm"
                    onClick={() => setPayments((prev) => prev.map((x, i) => (i === 0 ? { ...x, amount: String((Number(x.amount) || 0) + v) } : x)))}
                  >
                    +{(v / 1000).toLocaleString('id-ID')}rb
                  </button>
                ))}
              </div>

              {/* DP / Tempo Piutang Option */}
              <div style={{ padding: 12, borderRadius: 8, background: allowCredit ? '#FEF3C7' : '#F8FAFC', border: '1px solid #E2E8F0' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                  <input type="checkbox" checked={allowCredit} onChange={(e) => setAllowCredit(e.target.checked)} />
                  Izinkan DP / Tempo (Catat Sisa sebagai Piutang Pelanggan)
                </label>
                {allowCredit && (
                  <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <label className="pos-label">Pelanggan</label>
                      <button type="button" className="pos-btn pos-btn-sm" style={{ width: '100%' }} onClick={() => setShowCustModal(true)}>
                        {customerName} (Ganti)
                      </button>
                    </div>
                    <div>
                      <label className="pos-label">Tanggal Jatuh Tempo</label>
                      <input type="date" className="pos-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, padding: 14, borderRadius: 10, background: remainingAmt > 0 && !allowCredit ? '#FEE2E2' : '#DCFCE7' }}>
                <div>
                  <div style={{ fontSize: 12, color: '#475569' }}>{allowCredit ? 'Sisa Piutang (AR)' : 'Kurang Bayar'}</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: remainingAmt > 0 ? '#B91C1C' : '#64748B' }}>{formatIDR(remainingAmt)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 12, color: '#475569' }}>Kembalian</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#15803D' }}>{formatIDR(changeAmt)}</div>
                </div>
              </div>
            </div>

            <div className="pos-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: 14 }}>Ringkasan Nota</strong>
              <div className="pos-summary-row"><span>Pelanggan</span><strong>{customerName}</strong></div>
              <div className="pos-summary-row"><span>Jumlah Baris</span><strong>{cart.length}</strong></div>
              <div className="pos-summary-row"><span>Subtotal</span><span>{formatIDR(totals.subtotal)}</span></div>
              {totals.discountTotal > 0 && <div className="pos-summary-row"><span>Diskon</span><span>-{formatIDR(totals.discountTotal)}</span></div>}
              {currentOutlet?.tax_enabled && <div className="pos-summary-row"><span>PPN {currentOutlet.tax_rate}%</span><span>{formatIDR(totals.taxAmount)}</span></div>}
              <div className="pos-summary-row" style={{ fontSize: 16, fontWeight: 800, color: '#0F172A', borderTop: '1px solid #E2E8F0', paddingTop: 8 }}>
                <span>Grand Total</span><span>{formatIDR(totals.grandTotal)}</span>
              </div>
              <button type="button" className="pos-btn pos-btn-teal" style={{ height: 46, fontSize: 15, marginTop: 'auto' }} disabled={submitting} onClick={handleValidateOrder}>
                <CheckCircle2 size={18} /> {submitting ? 'Menyimpan...' : 'Validate & Cetak Struk'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER MODAL */}
      {showCustModal && (
        <div className="pos-modal-backdrop" onClick={() => setShowCustModal(false)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Pilih / Tambah Pelanggan</span>
              <button type="button" onClick={() => setShowCustModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div className="pos-modal-body">
              <div>
                <label className="pos-label">Pilih Pelanggan Terdaftar</label>
                <select
                  className="pos-select"
                  value={selectedCustomerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedCustomerId(id);
                    setEditCustMode(false);
                    const c = customers.find((x) => String(x.id) === id);
                    if (c) { setCustomerName(c.name); setCustomerPhone(c.phone || ''); }
                    else { setCustomerName('Walk-in Customer'); setCustomerPhone(''); }
                  }}
                >
                  <option value="">-- Walk-in Customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} {c.phone ? `(${c.phone})` : ''}</option>
                  ))}
                </select>
                {selectedCustomerId && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <button
                      type="button"
                      className="pos-btn pos-btn-sm"
                      onClick={() => {
                        const c = customers.find((x) => String(x.id) === String(selectedCustomerId));
                        if (c) { setEditCustMode(true); setNewCustName(c.name); setNewCustPhone(c.phone || ''); }
                      }}
                    >
                      Edit Pelanggan Ini
                    </button>
                    {['super_admin', 'store_manager'].includes(user?.role) && (
                      <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={handleDeleteCustomer}>
                        Hapus Pelanggan
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div>
                <label className="pos-label">Catatan Nota (Opsional)</label>
                <input type="text" className="pos-input" value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} placeholder="Catatan..." />
              </div>
              <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', width: '100%' }} />
              <form onSubmit={handleCreateCustomer} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <strong style={{ fontSize: 13 }}>
                  {editCustMode ? 'Edit Data Pelanggan Terpilih' : 'Tambah Pelanggan Tetap Baru (Untuk DP/Tempo)'}
                </strong>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <input type="text" className="pos-input" placeholder="Nama Pelanggan / Penjahit" value={newCustName} onChange={(e) => setNewCustName(e.target.value)} />
                  <input type="text" className="pos-input" placeholder="No HP / WA" value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} />
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="submit" className="pos-btn pos-btn-sm pos-btn-primary">
                    {editCustMode ? 'Simpan Perubahan' : '+ Simpan & Pilih Pelanggan'}
                  </button>
                  {editCustMode && (
                    <button type="button" className="pos-btn pos-btn-sm" onClick={() => { setEditCustMode(false); setNewCustName(''); setNewCustPhone(''); }}>
                      Batal Edit
                    </button>
                  )}
                </div>
              </form>
            </div>
            <div className="pos-modal-footer">
              <button type="button" className="pos-btn pos-btn-teal" onClick={() => setShowCustModal(false)}>Selesai</button>
            </div>
          </div>
        </div>
      )}

      {/* SHIFT MODAL */}
      {showShiftModal && (
        <div className="pos-modal-backdrop" onClick={() => setShowShiftModal(false)}>
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>{activeShift ? 'Tutup Shift Kasir' : 'Buka Shift Kasir'}</span>
              <button type="button" onClick={() => setShowShiftModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <form onSubmit={handleShiftSubmit}>
              <div className="pos-modal-body">
                {activeShift ? (
                  <>
                    <div className="pos-card" style={{ background: '#F8FAFC' }}>
                      <div className="pos-summary-row"><span>Modal Kas Awal</span><strong>{formatIDR(activeShift.opening_cash)}</strong></div>
                      <div className="pos-summary-row"><span>Penerimaan Tunai (Cash + Cicilan AR)</span><strong>{formatIDR(activeShift.liveSummary?.by_method?.cash)}</strong></div>
                      <div className="pos-summary-row"><span>QRIS / Transfer / EDC</span><strong>{formatIDR((activeShift.liveSummary?.by_method?.qris || 0) + (activeShift.liveSummary?.by_method?.transfer || 0) + (activeShift.liveSummary?.by_method?.edc || 0))}</strong></div>
                      <div className="pos-summary-row" style={{ color: '#B91C1C' }}><span>Pengeluaran Laci Kasir</span><strong>-{formatIDR(activeShift.liveSummary?.drawer_expenses)}</strong></div>
                      <div className="pos-summary-row" style={{ color: '#B91C1C' }}><span>Setoran Kas dari Laci</span><strong>-{formatIDR(activeShift.liveSummary?.drawer_deposits)}</strong></div>
                      <div className="pos-summary-row" style={{ color: '#B91C1C' }}><span>Refund Tunai</span><strong>-{formatIDR(activeShift.liveSummary?.cash_refunds)}</strong></div>
                      <div className="pos-summary-row" style={{ fontSize: 15, fontWeight: 800, color: '#0F172A', borderTop: '1px solid #CBD5E1', paddingTop: 6, marginTop: 6 }}>
                        <span>Kas Laci Seharusnya</span><span>{formatIDR(activeShift.liveSummary?.expected_cash)}</span>
                      </div>
                    </div>
                    <div>
                      <label className="pos-label">Uang Tunai Fisik di Laci (Rp)</label>
                      <CurrencyInput className="pos-input" value={countedCash} onValueChange={setCountedCash} required />
                      <div style={{ fontSize: 12, marginTop: 4 }}>Selisih: <strong>{formatIDR(Number(countedCash || 0) - Number(activeShift.liveSummary?.expected_cash || 0))}</strong></div>
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="pos-label">Modal Kas Awal Laci (Rp)</label>
                    <CurrencyInput className="pos-input" value={openingCash} onValueChange={setOpeningCash} required autoFocus />
                  </div>
                )}
                <div>
                  <label className="pos-label">Catatan Shift</label>
                  <input type="text" className="pos-input" value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} />
                </div>
              </div>
              <div className="pos-modal-footer">
                <button type="button" className="pos-btn" onClick={() => setShowShiftModal(false)}>Batal</button>
                <button type="submit" disabled={savingShift} className={`pos-btn ${activeShift ? 'pos-btn-danger' : 'pos-btn-teal'}`}>
                  {savingShift ? 'Menyimpan...' : activeShift ? 'Tutup Shift' : 'Buka Shift'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* HELD / PARKED CARTS MODAL (#2) */}
      {showHoldModal && (
        <div className="pos-modal-backdrop" onClick={() => setShowHoldModal(false)}>
          <div className="pos-modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-header">
              <span>Daftar Keranjang Diparkir ({heldCarts.length})</span>
              <button type="button" onClick={() => setShowHoldModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div className="pos-modal-body">
              {heldCarts.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 20, color: '#64748B', fontSize: 13 }}>
                  Belum ada keranjang yang diparkir. Klik tombol <b>Parkir</b> saat pelanggan masih memilih kain lain.
                </div>
              ) : (
                heldCarts.map((h) => (
                  <div key={h.id} className="pos-card" style={{ background: '#F8FAFC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{h.customerName}</div>
                      <div style={{ fontSize: 12, color: '#475569' }}>
                        {h.cart?.length || 0} item · <strong>{formatIDR(h.grandTotal)}</strong>
                      </div>
                      <div style={{ fontSize: 11, color: '#64748B' }}>
                        {new Date(h.savedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="pos-btn pos-btn-sm pos-btn-teal" onClick={() => handleResumeHeldCart(h)}>
                        <PlayCircle size={13} /> Lanjutkan
                      </button>
                      <button type="button" className="pos-btn pos-btn-sm" style={{ color: '#B91C1C' }} onClick={() => handleDeleteHeldCart(h.id)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="pos-modal-footer">
              <button type="button" className="pos-btn" onClick={() => setShowHoldModal(false)}>Tutup</button>
            </div>
          </div>
        </div>
      )}

      <ThermalReceiptModal order={completedOrder} onClose={() => setCompletedOrder(null)} closeLabel="Transaksi Baru" />
      <ShiftReceiptModal data={closedShiftReceipt} onClose={() => setClosedShiftReceipt(null)} />
      {toast && <div className={`pos-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
