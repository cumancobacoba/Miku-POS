import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ShoppingCart,
  Utensils,
  ShoppingBag,
  Trash2,
  Plus,
  Minus,
  Edit3,
  Tag,
  Banknote,
  QrCode,
  CheckCircle2,
  Clock,
  Users,
  X,
  Printer,
  ChevronUp,
  ChevronDown,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  CartItem,
  Category,
  DiscountType,
  Order,
  Product,
  RestaurantTable,
  SettingsMap,
} from '../types';
import { api } from '../lib/api';
import { formatRp } from '../lib/format';
import { ModifierModal } from '../components/ModifierModal';
import { ReceiptModal } from '../components/ReceiptModal';

const CART_STORAGE_KEY = 'miku_pos_cart';

function loadCartFromSession(): CartItem[] {
  try {
    const raw = sessionStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface PosPageProps {
  settings: SettingsMap;
  initialOrder: Order | null;
  initialTableId: number | null;
  onClearInitial: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PosPage: React.FC<PosPageProps> = ({
  settings,
  initialOrder,
  initialTableId,
  onClearInitial,
  onNotify,
}) => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [selectedCatId, setSelectedCatId] = useState<number | 'all'>('all');
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Active Order State
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [editingInvoiceNo, setEditingInvoiceNo] = useState<string | null>(null);
  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway'>('dine_in');
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState('Tamu');
  const [guestCount, setGuestCount] = useState(1);
  const [cart, setCart] = useState<CartItem[]>(() => loadCartFromSession());
  const [orderDiscountType, setOrderDiscountType] = useState<DiscountType>('none');
  const [orderDiscountValue, setOrderDiscountValue] = useState<number>(0);
  const [orderNotes, setOrderNotes] = useState('');

  // Modals
  const [modModalProduct, setModModalProduct] = useState<Product | null>(null);
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'tunai' | 'qris'>('tunai');
  const [cashReceived, setCashReceived] = useState<number>(0);
  const [qrisRef, setQrisRef] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [receiptMode, setReceiptMode] = useState<'invoice' | 'kitchen'>('invoice');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [desktopCartMinimized, setDesktopCartMinimized] = useState(false);

  const loadData = async () => {
    const [catData, tblData] = await Promise.all([
      api<{ categories: Category[]; products: Product[] }>('/catalog/full'),
      api<{ tables: RestaurantTable[] }>('/tables'),
    ]);
    setCategories(catData.categories.filter((c) => c.active));
    setProducts(catData.products);
    setTables(tblData.tables);
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    try {
      if (cart.length > 0) {
        sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      } else {
        sessionStorage.removeItem(CART_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [cart]);

  // Load initial open order or preselected table
  useEffect(() => {
    if (initialOrder) {
      setEditingOrderId(initialOrder.id);
      setEditingInvoiceNo(initialOrder.invoice_number);
      setOrderType(initialOrder.order_type);
      setSelectedTableId(initialOrder.table_id);
      setCustomerName(initialOrder.customer_name || 'Tamu');
      setGuestCount(initialOrder.guest_count || 1);
      setOrderDiscountType(initialOrder.order_discount_type || 'none');
      setOrderDiscountValue(initialOrder.order_discount_value || 0);
      setOrderNotes(initialOrder.notes || '');
      setCart(
        initialOrder.items.map((it) => ({
          temp_id: `ord-${it.id}-${Math.random().toString(36).slice(2, 6)}`,
          product_id: it.product_id,
          product_name: it.product_name,
          category_name: it.category_name,
          unit_price: it.unit_price,
          modifiers: it.modifiers || [],
          quantity: it.quantity,
          discount_type: it.discount_type || 'none',
          discount_value: it.discount_value || 0,
          notes: it.notes || '',
        }))
      );
      onClearInitial();
    } else if (initialTableId) {
      setOrderType('dine_in');
      setSelectedTableId(initialTableId);
      onClearInitial();
    }
  }, [initialOrder, initialTableId, onClearInitial]);

  // Keyboard shortcut `/` to focus search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch = selectedCatId === 'all' || p.category_id === selectedCatId;
      const searchMatch =
        !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
      return catMatch && searchMatch;
    });
  }, [products, selectedCatId, search]);

  const calcLine = (item: CartItem) => {
    const modTotal = item.modifiers.reduce((s, m) => s + m.price_delta, 0);
    const sub = (item.unit_price + modTotal) * item.quantity;
    let disc = 0;
    if (item.discount_type === 'percent') {
      disc = Math.round((sub * Math.min(100, Math.max(0, item.discount_value))) / 100);
    } else if (item.discount_type === 'fixed') {
      disc = Math.min(sub, Math.max(0, item.discount_value));
    }
    return { sub, disc, total: Math.max(0, sub - disc) };
  };

  const totals = useMemo(() => {
    const subtotal = cart.reduce((s, it) => s + calcLine(it).total, 0);
    let orderDiscAmt = 0;
    if (orderDiscountType === 'percent') {
      orderDiscAmt = Math.round((subtotal * Math.min(100, Math.max(0, orderDiscountValue))) / 100);
    } else if (orderDiscountType === 'fixed') {
      orderDiscAmt = Math.min(subtotal, Math.max(0, orderDiscountValue));
    }
    const afterDisc = Math.max(0, subtotal - orderDiscAmt);
    const taxPct = Number(settings.tax_percent || 0);
    const srvPct = Number(settings.service_percent || 0);
    const taxAmt = Math.round((afterDisc * taxPct) / 100);
    const srvAmt = Math.round((afterDisc * srvPct) / 100);
    const grandTotal = afterDisc + taxAmt + srvAmt;
    return { subtotal, orderDiscAmt, taxPct, taxAmt, srvPct, srvAmt, grandTotal };
  }, [cart, orderDiscountType, orderDiscountValue, settings]);

  const selectedTable = tables.find((t) => t.id === selectedTableId) || null;

  const handleProductClick = (product: Product) => {
    if (!product.is_available) return;
    if (product.track_stock && product.stock <= 0) {
      onNotify(`Stok ${product.name} habis!`, 'error');
      return;
    }
    if (product.modifier_groups.length > 0) {
      setEditingCartItem(null);
      setModModalProduct(product);
    } else {
      // Quick add without modifier
      setCart((prev) => {
        const idx = prev.findIndex(
          (i) =>
            i.product_id === product.id &&
            i.modifiers.length === 0 &&
            i.discount_type === 'none' &&
            !i.notes
        );
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
          return copy;
        }
        return [
          ...prev,
          {
            temp_id: `${product.id}-${Date.now()}`,
            product_id: product.id,
            product_name: product.name,
            category_name: product.category_name,
            unit_price: product.price,
            modifiers: [],
            quantity: 1,
            discount_type: 'none',
            discount_value: 0,
            notes: '',
          },
        ];
      });
    }
  };

  const handleEditCartItem = (item: CartItem) => {
    const prod = products.find((p) => p.id === item.product_id) || {
      id: item.product_id || 0,
      category_id: 0,
      category_name: item.category_name,
      sku: '',
      name: item.product_name,
      description: '',
      price: item.unit_price,
      cost_price: 0,
      stock: 99,
      track_stock: false,
      image_emoji: '🍜',
      is_available: true,
      modifier_groups: [],
      modifier_group_ids: [],
    };
    setEditingCartItem(item);
    setModModalProduct(prod);
  };

  const handleConfirmModal = (confirmedItem: CartItem) => {
    setCart((prev) => {
      if (editingCartItem) {
        return prev.map((it) => (it.temp_id === editingCartItem.temp_id ? confirmedItem : it));
      }
      return [...prev, confirmedItem];
    });
    setModModalProduct(null);
    setEditingCartItem(null);
  };

  const resetOrder = () => {
    sessionStorage.removeItem(CART_STORAGE_KEY);
    setEditingOrderId(null);
    setEditingInvoiceNo(null);
    setSelectedTableId(null);
    setCustomerName('Tamu');
    setGuestCount(1);
    setCart([]);
    setOrderDiscountType('none');
    setOrderDiscountValue(0);
    setOrderNotes('');
    setMobileCartOpen(false);
  };

  const submitOrder = async (payNow: boolean) => {
    if (cart.length === 0) {
      onNotify('Keranjang masih kosong!', 'error');
      return;
    }
    if (orderType === 'dine_in' && !selectedTableId && !payNow) {
      onNotify('Pilih meja terlebih dahulu untuk menyimpan Open Bill Dine In.', 'error');
      setShowTablePicker(true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await api<{ order: Order }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          order_id: editingOrderId,
          order_type: orderType,
          table_id: orderType === 'dine_in' ? selectedTableId : null,
          customer_name: customerName || 'Tamu',
          guest_count: guestCount,
          items: cart,
          order_discount_type: orderDiscountType,
          order_discount_value: orderDiscountValue,
          notes: orderNotes,
          pay_now: payNow,
          payment_method: paymentMethod,
          cash_received: cashReceived,
          qris_ref: qrisRef,
        }),
      });

      sessionStorage.removeItem(CART_STORAGE_KEY);
      setShowCheckoutModal(false);
      await loadData();
      resetOrder();

      if (payNow) {
        onNotify(`Transaksi ${res.order.invoice_number} lunas!`, 'success');
        setReceiptMode('invoice');
        setReceiptOrder(res.order);
      } else {
        onNotify(`Open Bill ${res.order.invoice_number} disimpan ke ${res.order.table_label}!`, 'success');
        setReceiptMode('kitchen');
        setReceiptOrder(res.order);
      }
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openCheckout = () => {
    if (cart.length === 0) return;
    if (orderType === 'dine_in' && !selectedTableId) {
      onNotify('Silakan pilih meja untuk Dine In atau ubah ke Takeaway.', 'error');
      setShowTablePicker(true);
      return;
    }
    setPaymentMethod('tunai');
    setCashReceived(totals.grandTotal);
    setQrisRef(`QRIS-MK-${Date.now().toString().slice(-5)}`);
    setShowCheckoutModal(true);
  };

  const quickCashOptions = useMemo(() => {
    const g = totals.grandTotal;
    const set = new Set<number>([g]);
    [20000, 50000, 100000, 150000, 200000].forEach((v) => {
      if (v >= g) set.add(v);
    });
    return Array.from(set).slice(0, 5);
  }, [totals.grandTotal]);

  const qrisPayload = `00020101021226580014ID.CO.QRIS.WWW0215${settings.qris_nmid || 'ID1026008812345'}520458125303360540${totals.grandTotal}5802ID5915${settings.qris_merchant_name || 'MIKU MIE PEDAS'}6304MIKU`;
  const totalQty = useMemo(() => cart.reduce((s, it) => s + it.quantity, 0), [cart]);

  return (
    <div className="h-[calc(100dvh-64px)] flex flex-col lg:flex-row bg-slate-50/40 overflow-hidden relative">
      {/* LEFT: Menu Catalog */}
      <div
        className={`${
          mobileCartOpen ? 'hidden lg:flex' : 'flex'
        } flex-1 flex-col min-w-0 min-h-0 overflow-hidden p-3 sm:p-4 lg:p-5`}
      >
        {/* Search & Categories */}
        <div className="space-y-2.5 sm:space-y-3 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari Mie Pedas, Dimsum, atau SKU... (Tekan '/')"
                className="w-full pl-9 sm:pl-10 pr-3 sm:pr-4 py-2 sm:py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:border-[#12DAE5] focus:ring-2 focus:ring-[#12DAE5]/20"
              />
            </div>
            {desktopCartMinimized && (
              <button
                type="button"
                onClick={() => setDesktopCartMinimized(false)}
                className="hidden lg:flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold shadow-sm shrink-0 transition"
                title="Tampilkan Panel Keranjang"
              >
                <PanelRightOpen className="w-4 h-4" />
                <span>Keranjang ({totalQty})</span>
                {cart.length > 0 && (
                  <span className="font-mono-num px-1.5 py-0.5 rounded-md bg-white/80 text-[11px]">
                    {formatRp(totals.grandTotal)}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setSelectedCatId('all')}
              className={`px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold whitespace-nowrap transition border ${
                selectedCatId === 'all'
                  ? 'bg-[#12DAE5] border-[#12DAE5] text-slate-950 shadow-2xs'
                  : 'bg-white border-slate-200 text-slate-600 hover:border-[#12DAE5]/60'
              }`}
            >
              Semua Menu
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCatId(cat.id)}
                className={`px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold whitespace-nowrap transition border flex items-center gap-1.5 ${
                  selectedCatId === cat.id
                    ? 'bg-[#12DAE5] border-[#12DAE5] text-slate-950 shadow-2xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-[#12DAE5]/60'
                }`}
              >
                <span>{cat.icon}</span>
                <span>{cat.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto mt-3 sm:mt-4 pr-0.5 sm:pr-1">
          <div
            className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3 ${
              desktopCartMinimized
                ? 'lg:grid-cols-4 xl:grid-cols-5'
                : 'lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
            }`}
          >
            {filteredProducts.map((p) => {
              const outOfStock = !p.is_available || (p.track_stock && p.stock <= 0);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => handleProductClick(p)}
                  className={`group text-left bg-white rounded-xl sm:rounded-2xl border p-2.5 sm:p-3.5 transition flex flex-col justify-between relative ${
                    outOfStock
                      ? 'opacity-50 cursor-not-allowed border-slate-200 bg-slate-50'
                      : 'border-slate-200/90 hover:border-[#12DAE5] hover:shadow-md hover:shadow-[#12DAE5]/10 active:scale-[0.98]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-[#E7FBFC] border border-[#12DAE5]/25 flex items-center justify-center text-xl sm:text-2xl group-hover:scale-105 transition shrink-0">
                        {p.image_emoji}
                      </div>
                      {p.modifier_groups.length > 0 && (
                        <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 leading-tight">
                          Level / Add-on
                        </span>
                      )}
                    </div>
                    <div className="mt-2 sm:mt-3 font-bold text-slate-900 text-xs sm:text-sm leading-snug line-clamp-2">
                      {p.name}
                    </div>
                    <div className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5 line-clamp-1">{p.category_name}</div>
                  </div>

                  <div className="mt-2 sm:mt-3 pt-2 border-t border-slate-100 flex items-center justify-between gap-1">
                    <span className="font-mono-num font-extrabold text-xs sm:text-sm text-[#088c94]">
                      {formatRp(p.price)}
                    </span>
                    {outOfStock ? (
                      <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 sm:px-2 py-0.5 rounded-full">
                        Habis
                      </span>
                    ) : p.track_stock ? (
                      <span className="text-[10px] font-mono-num text-slate-400">Stok {p.stock}</span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* MOBILE & TABLET MINIMIZED CART BAR (< lg) */}
      {!mobileCartOpen && (
        <div className="lg:hidden shrink-0 bg-white border-t border-slate-200 px-3 py-2.5 shadow-[0_-4px_20px_rgba(15,23,42,0.08)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
          >
            <div className="relative w-10 h-10 rounded-xl bg-[#E7FBFC] border border-[#12DAE5]/40 flex items-center justify-center shrink-0">
              <ShoppingCart className="w-4 h-4 text-[#099ca5]" />
              {totalQty > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-900 text-white text-[10px] font-extrabold flex items-center justify-center">
                  {totalQty}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold text-slate-900 truncate">
                  {totalQty > 0 ? `${totalQty} Item` : 'Keranjang Kosong'}
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 truncate">
                  {orderType === 'dine_in' ? selectedTable?.label || 'Dine In' : 'Takeaway'}
                </span>
              </div>
              <div className="font-mono-num text-sm font-extrabold text-[#088c94]">
                {formatRp(totals.grandTotal)}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center gap-1"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Detail</span>
            </button>
            <button
              type="button"
              disabled={cart.length === 0 || submitting}
              onClick={openCheckout}
              className="px-3.5 py-2 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] disabled:opacity-40 text-slate-950 text-xs font-extrabold shadow-xs"
            >
              Bayar
            </button>
          </div>
        </div>
      )}

      {/* RIGHT: Order Cart Panel */}
      <div
        className={`${
          mobileCartOpen ? 'flex flex-1 min-h-0 h-full' : 'hidden'
        } ${
          desktopCartMinimized ? 'lg:hidden' : 'lg:flex lg:flex-none lg:w-[350px] xl:w-[400px] 2xl:w-[430px] lg:h-full'
        } w-full bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex-col shrink-0`}
      >
        {/* Order Header */}
        <div className="p-3 sm:p-3.5 border-b border-slate-100 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingCart className="w-4 h-4 text-[#099ca5] shrink-0" />
              <span className="font-extrabold text-sm text-slate-900 truncate">
                {editingInvoiceNo ? `Edit ${editingInvoiceNo}` : 'Pesanan Baru'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="hidden sm:inline-block text-[10px] font-mono-num font-bold px-2 py-0.5 rounded-full bg-[#E7FBFC] text-[#088c94] border border-[#12DAE5]/40">
                {orderType === 'dine_in' ? 'INV: MIKU-DI-...' : 'INV: MIKU-TA-...'}
              </span>
              {(cart.length > 0 || editingOrderId) && (
                <button
                  type="button"
                  onClick={resetOrder}
                  className="text-xs font-semibold text-rose-600 hover:underline px-1"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="lg:hidden px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1"
                title="Minimize keranjang ke menu"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Menu</span>
              </button>
              <button
                type="button"
                onClick={() => setDesktopCartMinimized(true)}
                className="hidden lg:flex p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                title="Minimize panel keranjang"
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Dine In vs Takeaway */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100">
            <button
              type="button"
              onClick={() => setOrderType('dine_in')}
              className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                orderType === 'dine_in' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
              }`}
            >
              <Utensils className="w-3.5 h-3.5 text-[#099ca5]" />
              Dine In
            </button>
            <button
              type="button"
              onClick={() => {
                setOrderType('takeaway');
                setSelectedTableId(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                orderType === 'takeaway' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#099ca5]" />
              Takeaway
            </button>
          </div>

          {/* Table & Customer Info */}
          <div className="grid grid-cols-12 gap-2">
            {orderType === 'dine_in' && (
              <button
                type="button"
                onClick={() => setShowTablePicker(true)}
                className={`col-span-6 px-3 py-2 rounded-xl border text-left text-xs font-bold flex items-center justify-between transition ${
                  selectedTable
                    ? 'border-[#12DAE5] bg-[#E7FBFC] text-slate-900'
                    : 'border-dashed border-slate-300 text-slate-500 hover:border-[#12DAE5]'
                }`}
              >
                <span className="truncate">
                  {selectedTable
                    ? selectedTable.merged_children.length > 0
                      ? `${selectedTable.label} (+${selectedTable.merged_children.length})`
                      : selectedTable.label
                    : 'Pilih Meja...'}
                </span>
                <span className="text-[10px] text-[#099ca5]">Ubah</span>
              </button>
            )}
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nama Pemesan"
              className={`${
                orderType === 'dine_in' ? 'col-span-4' : 'col-span-9'
              } px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#12DAE5]`}
            />
            <div
              className={`${
                orderType === 'dine_in' ? 'col-span-2' : 'col-span-3'
              } flex items-center gap-1 px-2 py-1.5 rounded-xl border border-slate-200`}
              title="Jumlah Tamu"
            >
              <Users className="w-3 h-3 text-slate-400 shrink-0" />
              <input
                type="number"
                min={1}
                value={guestCount}
                onChange={(e) => setGuestCount(Math.max(1, Number(e.target.value)))}
                className="w-full text-xs font-mono-num font-bold text-center focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Cart Items */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-2">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 py-8">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mb-2">
                <ShoppingCart className="w-5 h-5 text-slate-400" />
              </div>
              <div className="text-xs font-semibold">Keranjang masih kosong</div>
              <div className="text-[11px] mt-0.5">Klik menu di sebelah kiri untuk menambahkan</div>
            </div>
          ) : (
            cart.map((item) => {
              const { disc, total } = calcLine(item);
              return (
                <div
                  key={item.temp_id}
                  className="p-3 rounded-xl border border-slate-200/80 bg-white hover:border-slate-300 transition space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">{item.product_name}</div>
                      {item.modifiers.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {item.modifiers.map((m, idx) => (
                            <span
                              key={idx}
                              className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#E7FBFC] text-[#088c94] font-medium"
                            >
                              {m.name}
                              {m.price_delta > 0 ? ` +${m.price_delta / 1000}k` : ''}
                            </span>
                          ))}
                        </div>
                      )}
                      {disc > 0 && (
                        <div className="text-[10px] font-semibold text-emerald-600 mt-1">
                          Diskon item: -{formatRp(disc)}
                        </div>
                      )}
                      {item.notes && (
                        <div className="text-[10px] italic text-slate-500 mt-0.5">“{item.notes}”</div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-xs font-extrabold text-slate-900">
                        {formatRp(total)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleEditCartItem(item)}
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-semibold text-slate-700 flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" /> Edit / Diskon
                      </button>
                      <button
                        type="button"
                        onClick={() => setCart((p) => p.filter((x) => x.temp_id !== item.temp_id))}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 bg-slate-100 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCart((p) =>
                            p.map((x) =>
                              x.temp_id === item.temp_id
                                ? { ...x, quantity: Math.max(1, x.quantity - 1) }
                                : x
                            )
                          )
                        }
                        className="w-6 h-6 rounded-md bg-white flex items-center justify-center text-slate-700"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center font-mono-num text-xs font-bold">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((p) =>
                            p.map((x) =>
                              x.temp_id === item.temp_id ? { ...x, quantity: x.quantity + 1 } : x
                            )
                          )
                        }
                        className="w-6 h-6 rounded-md bg-white flex items-center justify-center text-slate-700"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* General Discount & Totals */}
        <div className="p-3 sm:p-4 border-t border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
          {/* General Discount Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Tag className="w-3.5 h-3.5 text-[#099ca5]" />
              Diskon General
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={orderDiscountType}
                onChange={(e) => {
                  const t = e.target.value as DiscountType;
                  setOrderDiscountType(t);
                  if (t === 'none') setOrderDiscountValue(0);
                }}
                className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
              >
                <option value="none">Tidak ada</option>
                <option value="percent">Persen (%)</option>
                <option value="fixed">Nominal (Rp)</option>
              </select>
              {orderDiscountType !== 'none' && (
                <input
                  type="number"
                  min={0}
                  value={orderDiscountValue}
                  onChange={(e) => setOrderDiscountValue(Math.max(0, Number(e.target.value)))}
                  className="w-20 px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-mono-num text-right"
                />
              )}
            </div>
          </div>

          <input
            type="text"
            value={orderNotes}
            onChange={(e) => setOrderNotes(e.target.value)}
            placeholder="Catatan order keseluruhan (opsional)..."
            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:border-[#12DAE5]"
          />

          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-500">
              <span>Subtotal</span>
              <span className="font-mono-num">{formatRp(totals.subtotal)}</span>
            </div>
            {totals.orderDiscAmt > 0 && (
              <div className="flex justify-between text-emerald-600 font-semibold">
                <span>Diskon General</span>
                <span className="font-mono-num">-{formatRp(totals.orderDiscAmt)}</span>
              </div>
            )}
            {totals.taxPct > 0 && (
              <div className="flex justify-between text-slate-500">
                <span>Pajak PB1 ({totals.taxPct}%)</span>
                <span className="font-mono-num">{formatRp(totals.taxAmt)}</span>
              </div>
            )}
            {totals.srvPct > 0 && (
              <div className="flex justify-between text-slate-500">
                <span>Service ({totals.srvPct}%)</span>
                <span className="font-mono-num">{formatRp(totals.srvAmt)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-1.5 border-t border-slate-200">
              <span className="font-extrabold text-sm text-slate-900">Grand Total</span>
              <span className="font-mono-num font-extrabold text-lg text-[#088c94]">
                {formatRp(totals.grandTotal)}
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            {orderType === 'dine_in' && (
              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={() => submitOrder(false)}
                className="py-2.5 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 transition"
              >
                <Clock className="w-4 h-4 text-amber-500" />
                Simpan Open Bill
              </button>
            )}
            <button
              type="button"
              disabled={cart.length === 0 || submitting}
              onClick={openCheckout}
              className={`${
                orderType === 'dine_in' ? 'col-span-1' : 'col-span-2'
              } py-2.5 px-4 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] disabled:opacity-40 text-slate-950 font-extrabold text-xs sm:text-sm shadow-sm shadow-[#12DAE5]/30 flex items-center justify-center gap-1.5 transition`}
            >
              <CheckCircle2 className="w-4 h-4" />
              Bayar Sekarang
            </button>
          </div>
        </div>
      </div>

      {/* Modifier Modal */}
      {modModalProduct && (
        <ModifierModal
          product={modModalProduct}
          editingItem={editingCartItem}
          onClose={() => {
            setModModalProduct(null);
            setEditingCartItem(null);
          }}
          onConfirm={handleConfirmModal}
        />
      )}

      {/* Table Picker Modal */}
      {showTablePicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-slate-900">Pilih Meja Dine In</h3>
                <p className="text-xs text-slate-500">Hanya meja kosong yang bisa dipilih untuk order baru</p>
              </div>
              <button onClick={() => setShowTablePicker(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto grid grid-cols-2 sm:grid-cols-4 gap-3">
              {tables.map((t) => {
                const isSelectable = t.status === 'available' || t.id === selectedTableId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!isSelectable}
                    onClick={() => {
                      setSelectedTableId(t.id);
                      setShowTablePicker(false);
                    }}
                    className={`p-3.5 rounded-2xl border text-left transition ${
                      t.id === selectedTableId
                        ? 'border-[#12DAE5] bg-[#E7FBFC] ring-2 ring-[#12DAE5]'
                        : t.status === 'available'
                        ? 'border-slate-200 bg-white hover:border-[#12DAE5]'
                        : 'border-slate-200 bg-slate-100 opacity-55 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm text-slate-900">{t.label}</span>
                      <span className="text-[10px] font-mono-num text-slate-500">{t.capacity}p</span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-1">{t.area}</div>
                    <div className="mt-2">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          t.status === 'available'
                            ? 'bg-emerald-50 text-emerald-700'
                            : t.status === 'occupied'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-sky-100 text-sky-700'
                        }`}
                      >
                        {t.status === 'available'
                          ? 'Kosong'
                          : t.status === 'occupied'
                          ? 'Terisi'
                          : 'Digabung'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Checkout Payment Modal (Tunai & QRIS) */}
      {showCheckoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 shrink-0">
              <div>
                <h3 className="font-extrabold text-slate-900">Pembayaran</h3>
                <p className="text-xs text-slate-500">
                  {orderType === 'dine_in' ? selectedTable?.label || 'Dine In' : 'Takeaway'} •{' '}
                  {customerName}
                </p>
              </div>
              <button onClick={() => setShowCheckoutModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto">
              <div className="p-4 rounded-2xl bg-[#E7FBFC] border border-[#12DAE5]/40 text-center">
                <div className="text-xs font-bold text-[#088c94]">Total Tagihan</div>
                <div className="text-3xl font-extrabold font-mono-num text-slate-900 mt-1">
                  {formatRp(totals.grandTotal)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('tunai')}
                  className={`py-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition ${
                    paymentMethod === 'tunai'
                      ? 'border-[#12DAE5] bg-[#E7FBFC] text-slate-950 ring-1 ring-[#12DAE5]'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Banknote className="w-4 h-4 text-emerald-600" />
                  Tunai (Cash)
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('qris')}
                  className={`py-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition ${
                    paymentMethod === 'qris'
                      ? 'border-[#12DAE5] bg-[#E7FBFC] text-slate-950 ring-1 ring-[#12DAE5]'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <QrCode className="w-4 h-4 text-[#099ca5]" />
                  QRIS
                </button>
              </div>

              {paymentMethod === 'tunai' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Uang Tunai Diterima (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={cashReceived}
                      onChange={(e) => setCashReceived(Math.max(0, Number(e.target.value)))}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-mono-num font-bold text-base focus:outline-none focus:border-[#12DAE5]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {quickCashOptions.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashReceived(amt)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-[#E7FBFC] hover:border-[#12DAE5] text-[11px] font-mono-num font-bold"
                      >
                        {amt === totals.grandTotal ? 'Uang Pas' : formatRp(amt)}
                      </button>
                    ))}
                  </div>

                  <div className="flex justify-between items-center p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-600">Kembalian</span>
                    <span
                      className={`font-mono-num font-extrabold text-base ${
                        cashReceived >= totals.grandTotal ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {cashReceived >= totals.grandTotal
                        ? formatRp(cashReceived - totals.grandTotal)
                        : `Kurang ${formatRp(totals.grandTotal - cashReceived)}`}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center space-y-3 p-4 rounded-2xl border border-slate-200 bg-white">
                  <div className="text-xs font-bold text-slate-800">
                    {settings.qris_merchant_name || 'MIKU MIE PEDAS'}
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-xs">
                    <QRCodeSVG value={qrisPayload} size={156} />
                  </div>
                  <div className="text-[11px] text-slate-500 text-center">
                    Scan QRIS di atas senilai <strong className="font-mono-num text-slate-900">{formatRp(totals.grandTotal)}</strong>
                  </div>
                  <input
                    type="text"
                    value={qrisRef}
                    onChange={(e) => setQrisRef(e.target.value)}
                    placeholder="Nomor Referensi QRIS (opsional)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono-num text-center"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={
                  submitting || (paymentMethod === 'tunai' && cashReceived < totals.grandTotal)
                }
                onClick={() => submitOrder(true)}
                className="w-full py-3 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] disabled:opacity-40 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-[#12DAE5]/25"
              >
                <Printer className="w-4 h-4" />
                {submitting ? 'Memproses...' : 'Konfirmasi Bayar & Cetak Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          settings={settings}
          initialMode={receiptMode}
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </div>
  );
};
