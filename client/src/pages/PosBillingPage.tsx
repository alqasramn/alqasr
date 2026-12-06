import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Download,
  History,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  ScanBarcode,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { Product, Sale, SaleItem } from '../types';

interface CartLine {
  product: Product;
  quantity: number;
}

interface PosBillingPageProps {
  defaultTab?: 'pos' | 'history';
}

export function PosBillingPage({ defaultTab = 'pos' }: PosBillingPageProps) {
  const { user, shopSettings } = useAuth();
  const curr = shopSettings?.currency_symbol || '₹';
  const isAdmin = user?.role === 'ADMIN';
  const maxDiscount = isAdmin ? 100 : Number(shopSettings?.max_salesman_discount_percent ?? 15);
  const taxRate = Number(shopSettings?.tax_rate_percent ?? 0);

  const [activeTab, setActiveTab] = useState<'pos' | 'history'>(defaultTab);
  const [mobilePane, setMobilePane] = useState<'catalog' | 'cart'>('catalog');

  // Catalog state
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);

  // Checkout state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discountPercent, setDiscountPercent] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI'>('CASH');
  const [paymentReference, setPaymentReference] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);

  // Sales history state
  const [sales, setSales] = useState<Sale[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);

  // Receipt modal
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [selectedItems, setSelectedItems] = useState<SaleItem[]>([]);

  // Return modal (Admin)
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('Customer returned item');
  const [refundMethod, setRefundMethod] = useState<'CASH' | 'UPI'>('CASH');
  const [restockItems, setRestockItems] = useState(true);
  const [returnQuantities, setReturnQuantities] = useState<Record<number, number>>({});
  const [processingReturn, setProcessingReturn] = useState(false);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const loadProducts = useCallback(async () => {
    try {
      const res = await api.get('/products', { params: { sortBy: 'name', sortOrder: 'asc' } });
      setProducts(res.data.products);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load products'));
    }
  }, []);

  const loadSales = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await api.get('/sales', {
        params: { search: historySearch || undefined },
      });
      setSales(res.data.sales);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load sales history'));
    } finally {
      setHistoryLoading(false);
    }
  }, [historySearch]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (activeTab === 'history') {
      const t = setTimeout(loadSales, 200);
      return () => clearTimeout(t);
    }
  }, [activeTab, loadSales]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
    );
  }, [products, search]);

  const addToCart = (product: Product) => {
    if (product.stock_quantity <= 0) {
      toast.error(`"${product.name}" is out of stock`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id);
      if (idx >= 0) {
        const currentQty = prev[idx].quantity;
        if (currentQty >= product.stock_quantity) {
          toast.error(`Only ${product.stock_quantity} ${product.unit}(s) available in stock`);
          return prev;
        }
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: currentQty + 1 };
        return copy;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  // Barcode / Exact Code scan support on Enter
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exactMatch = products.find(
      (p) =>
        p.product_code.toLowerCase() === q || (p.barcode && p.barcode.toLowerCase() === q)
    );
    if (exactMatch) {
      e.preventDefault();
      addToCart(exactMatch);
      setSearch('');
      toast.success(`Added ${exactMatch.name}`);
    }
  };

  const updateCartQty = (productId: number, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((c) => {
        if (c.product.id !== productId) return c;
        if (nextQty > c.product.stock_quantity) {
          toast.error(`Max available stock is ${c.product.stock_quantity}`);
          return c;
        }
        return { ...c, quantity: nextQty };
      })
    );
  };

  const subtotal = useMemo(
    () => cart.reduce((acc, c) => acc + Number(c.product.selling_price) * c.quantity, 0),
    [cart]
  );
  const discPct = Math.min(Math.max(Number(discountPercent || 0), 0), maxDiscount);
  const discountAmount = Math.round(((subtotal * discPct) / 100) * 100) / 100;
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const taxAmount = Math.round(((afterDiscount * taxRate) / 100) * 100) / 100;
  const totalPayable = Math.round((afterDiscount + taxAmount) * 100) / 100;

  const openReceipt = async (saleId: number) => {
    try {
      const res = await api.get(`/sales/${saleId}`);
      setSelectedSale(res.data.sale);
      setSelectedItems(res.data.items);
      setReceiptModalOpen(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load invoice details'));
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      toast.error('Add at least one item to the bill');
      return;
    }
    const rawDisc = Number(discountPercent || 0);
    if (rawDisc > maxDiscount) {
      toast.error(`Maximum authorized discount is ${maxDiscount}%`);
      return;
    }

    setCheckingOut(true);
    try {
      const res = await api.post('/sales', {
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        paymentMethod,
        paymentReference: paymentMethod === 'UPI' ? paymentReference.trim() || undefined : undefined,
        discountPercent: rawDisc,
        items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
      });

      toast.success(`Invoice ${res.data.sale.invoice_number} generated!`);
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setDiscountPercent('0');
      setPaymentReference('');
      setMobilePane('catalog');

      await Promise.all([loadProducts(), openReceipt(res.data.sale.id)]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to complete sale'));
    } finally {
      setCheckingOut(false);
    }
  };

  const openReturnModal = async (sale: Sale) => {
    try {
      const res = await api.get(`/sales/${sale.id}`);
      setSelectedSale(res.data.sale);
      setSelectedItems(res.data.items);
      const initialQty: Record<number, number> = {};
      for (const item of res.data.items as SaleItem[]) {
        initialQty[item.id] = 0;
      }
      setReturnQuantities(initialQty);
      setReturnReason('Customer returned item');
      setRefundMethod(sale.payment_method);
      setRestockItems(true);
      setReturnModalOpen(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load sale items for return'));
    }
  };

  const handleProcessReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSale) return;

    const itemsToReturn = Object.entries(returnQuantities)
      .filter(([, qty]) => qty > 0)
      .map(([saleItemId, quantity]) => ({ saleItemId: Number(saleItemId), quantity }));

    if (itemsToReturn.length === 0) {
      toast.error('Select quantity > 0 for at least one item to return');
      return;
    }

    setProcessingReturn(true);
    try {
      await api.post(`/sales/${selectedSale.id}/returns`, {
        reason: returnReason,
        refundMethod,
        restockItems,
        items: itemsToReturn,
      });
      toast.success('Return processed and inventory updated');
      setReturnModalOpen(false);
      loadSales();
      loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to process return'));
    } finally {
      setProcessingReturn(false);
    }
  };

  const totalCartItems = cart.reduce((acc, c) => acc + c.quantity, 0);

  return (
    <div className="space-y-4">
      {/* Top Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">POS Billing &amp; Sales</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Scan barcodes, add stationery items, collect Cash/UPI, and print or download PDF receipts.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs self-start">
          <button
            type="button"
            onClick={() => setActiveTab('pos')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              activeTab === 'pos' ? 'bg-[#172554] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            <span>New Bill</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              activeTab === 'history' ? 'bg-[#172554] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-4 h-4" />
            <span>{isAdmin ? 'All Invoices' : 'My Sales'}</span>
          </button>
        </div>
      </div>

      {activeTab === 'pos' ? (
        <>
          {/* Mobile One-Handed Switcher */}
          <div className="lg:hidden grid grid-cols-2 gap-2 bg-white p-1.5 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setMobilePane('catalog')}
              className={`py-2 rounded-lg text-xs font-bold ${
                mobilePane === 'catalog' ? 'bg-[#2563EB] text-white' : 'text-slate-600'
              }`}
            >
              Products ({filteredProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('cart')}
              className={`py-2 rounded-lg text-xs font-bold ${
                mobilePane === 'cart' ? 'bg-[#2563EB] text-white' : 'text-slate-600'
              }`}
            >
              Bill Cart ({totalCartItems}) · {formatCurrency(totalPayable, curr)}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Product Selector */}
            <div
              className={`lg:col-span-7 space-y-3 ${
                mobilePane === 'catalog' ? 'block' : 'hidden lg:block'
              }`}
            >
              <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
                <div className="relative">
                  <ScanBarcode className="w-4 h-4 text-[#2563EB] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Scan barcode or search product name / code (press Enter for exact scan)..."
                    className="w-full pl-10 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[64vh] overflow-y-auto pr-0.5">
                {filteredProducts.map((p) => {
                  const inCart = cart.find((c) => c.product.id === p.id)?.quantity || 0;
                  const out = p.stock_quantity <= 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={out}
                      onClick={() => addToCart(p)}
                      className={`text-left bg-white rounded-xl border p-3.5 shadow-xs transition-all flex flex-col justify-between gap-2 ${
                        out
                          ? 'opacity-50 border-slate-200 cursor-not-allowed'
                          : 'border-slate-200 hover:border-[#2563EB] hover:shadow-md active:scale-[0.99]'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-slate-500">
                            {p.product_code}
                          </span>
                          {inCart > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#2563EB] text-white text-[10px] font-bold">
                              {inCart} in cart
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-bold text-slate-900 mt-1 line-clamp-2">{p.name}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{p.category_name}</p>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className="text-sm font-extrabold text-[#172554]">
                          {formatCurrency(p.selling_price, curr)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            out
                              ? 'text-[#DC2626]'
                              : p.stock_quantity <= p.min_stock_alert
                                ? 'text-amber-600'
                                : 'text-[#16A34A]'
                          }`}
                        >
                          {out ? 'Out of stock' : `${p.stock_quantity} ${p.unit}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Checkout Cart */}
            <form
              onSubmit={handleCheckout}
              className={`lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4 ${
                mobilePane === 'cart' ? 'block' : 'hidden lg:block'
              }`}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-[#172554]">Current Bill</h3>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="text-xs font-semibold text-[#DC2626] hover:underline"
                  >
                    Clear Cart
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  Tap a product on the left or scan a barcode to add items to the customer bill.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                  {cart.map((line) => (
                    <div
                      key={line.product.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {line.product.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatCurrency(line.product.selling_price, curr)} × {line.quantity} ={' '}
                          <strong className="text-[#172554]">
                            {formatCurrency(Number(line.product.selling_price) * line.quantity, curr)}
                          </strong>
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(line.product.id, line.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="w-7 h-7 rounded-lg border border-slate-300 bg-white flex items-center justify-center hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min="1"
                          max={line.product.stock_quantity}
                          value={line.quantity}
                          onChange={(e) => updateCartQty(line.product.id, Number(e.target.value))}
                          className="w-11 text-center text-xs font-bold py-1 rounded-lg border border-slate-300 bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => updateCartQty(line.product.id, line.quantity + 1)}
                          aria-label="Increase quantity"
                          className="w-7 h-7 rounded-lg border border-slate-300 bg-white flex items-center justify-center hover:bg-slate-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateCartQty(line.product.id, 0)}
                          aria-label="Remove item"
                          className="p-1.5 text-slate-400 hover:text-[#DC2626]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Customer & Payment Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer name (optional)"
                  className="px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Customer phone (optional)"
                  className="px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Discount % (Max {maxDiscount}%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={maxDiscount}
                    step="0.5"
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Payment Method
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('CASH')}
                      className={`flex items-center justify-center gap-1 py-2 rounded-lg border text-xs font-bold ${
                        paymentMethod === 'CASH'
                          ? 'bg-[#172554] text-white border-[#172554]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('UPI')}
                      className={`flex items-center justify-center gap-1 py-2 rounded-lg border text-xs font-bold ${
                        paymentMethod === 'UPI'
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      UPI
                    </button>
                  </div>
                </div>
              </div>

              {paymentMethod === 'UPI' && (
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="UPI transaction / UTR reference (optional)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm"
                />
              )}

              {/* Totals Summary */}
              <div className="bg-slate-50 rounded-xl p-3.5 space-y-1.5 text-sm border border-slate-200/80">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{formatCurrency(subtotal, curr)}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-[#16A34A]">
                    <span>Discount ({discPct}%)</span>
                    <span>-{formatCurrency(discountAmount, curr)}</span>
                  </div>
                )}
                {taxAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Tax ({taxRate}%)</span>
                    <span>{formatCurrency(taxAmount, curr)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-extrabold text-[#172554] pt-2 border-t border-slate-200">
                  <span>Final Payable</span>
                  <span>{formatCurrency(totalPayable, curr)}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={checkingOut || cart.length === 0}
                className="w-full py-3 px-4 rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-sm shadow-sm transition-colors"
              >
                {checkingOut ? 'Processing Sale...' : `Complete Sale · ${formatCurrency(totalPayable, curr)}`}
              </button>
            </form>
          </div>
        </>
      ) : (
        /* Sales History Tab */
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search invoice #, customer name, or phone..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          {historyLoading ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Loading sales invoices...
            </div>
          ) : sales.length === 0 ? (
            <EmptyState
              icon={History}
              title="No invoices found"
              description="Completed POS bills will be listed here with printable receipts and PDF exports."
            />
          ) : (
            <>
              {/* Mobile Invoice Cards */}
              <div className="space-y-3 md:hidden">
                {sales.map((s) => (
                  <div key={s.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#172554]">{s.invoice_number}</p>
                        <p className="text-xs text-slate-500">
                          {s.customer_name || 'Walk-in'} · {formatDateTime(s.created_at)}
                        </p>
                      </div>
                      <StatusBadge
                        variant={
                          s.status === 'COMPLETED'
                            ? 'success'
                            : s.status === 'PARTIALLY_RETURNED'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {s.status}
                      </StatusBadge>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <div>
                        <span className="text-base font-extrabold text-slate-900">
                          {formatCurrency(s.total_amount, curr)}
                        </span>
                        <span className="ml-2 text-xs text-slate-500">{s.payment_method}</span>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openReceipt(s.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700"
                        >
                          Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/sales/${s.id}/invoice-pdf`,
                              `${s.invoice_number}.pdf`
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-xs font-semibold text-[#2563EB]"
                        >
                          PDF
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                        <th className="py-3.5 px-4">Invoice #</th>
                        <th className="py-3.5 px-4">Date &amp; Time</th>
                        <th className="py-3.5 px-4">Customer</th>
                        <th className="py-3.5 px-4">Salesman</th>
                        <th className="py-3.5 px-4">Payment</th>
                        <th className="py-3.5 px-4 text-right">Total</th>
                        <th className="py-3.5 px-4">Status</th>
                        <th className="py-3.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {sales.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono text-xs font-bold text-[#172554]">
                            {s.invoice_number}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500">
                            {formatDateTime(s.created_at)}
                          </td>
                          <td className="py-3 px-4 text-slate-800">
                            {s.customer_name || 'Walk-in Customer'}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{s.salesman_name}</td>
                          <td className="py-3 px-4">
                            <StatusBadge variant="info">{s.payment_method}</StatusBadge>
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-slate-900">
                            {formatCurrency(s.total_amount, curr)}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge
                              variant={
                                s.status === 'COMPLETED'
                                  ? 'success'
                                  : s.status === 'PARTIALLY_RETURNED'
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {s.status}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openReceipt(s.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadAuthenticatedFile(
                                    `/sales/${s.id}/invoice-pdf`,
                                    `${s.invoice_number}.pdf`
                                  )
                                }
                                title="Download PDF Invoice"
                                className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563EB]"
                              >
                                <Download className="w-4 h-4" />
                              </button>
                              {isAdmin && s.status !== 'RETURNED' && (
                                <button
                                  type="button"
                                  onClick={() => openReturnModal(s)}
                                  title="Process Return / Refund"
                                  className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700"
                                >
                                  <RotateCcw className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Printable Receipt Modal */}
      <Modal
        open={receiptModalOpen}
        onClose={() => setReceiptModalOpen(false)}
        title={`Invoice ${selectedSale?.invoice_number || ''}`}
        size="md"
      >
        {selectedSale && (
          <div className="space-y-4">
            <div className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-white space-y-4">
              <div className="text-center border-b border-dashed border-slate-300 pb-3">
                <h3 className="text-lg font-extrabold text-[#172554]">
                  {shopSettings?.shop_name || 'AL QASR'}
                </h3>
                {shopSettings?.tagline && (
                  <p className="text-xs text-slate-500">{shopSettings.tagline}</p>
                )}
                {shopSettings?.address && (
                  <p className="text-[11px] text-slate-500 mt-0.5">{shopSettings.address}</p>
                )}
                {shopSettings?.phone && (
                  <p className="text-[11px] text-slate-500">Tel: {shopSettings.phone}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                <div>
                  <p>
                    <span className="font-semibold text-slate-800">Invoice:</span>{' '}
                    {selectedSale.invoice_number}
                  </p>
                  <p>
                    <span className="font-semibold text-slate-800">Date:</span>{' '}
                    {formatDateTime(selectedSale.created_at)}
                  </p>
                </div>
                <div className="text-right">
                  <p>
                    <span className="font-semibold text-slate-800">Customer:</span>{' '}
                    {selectedSale.customer_name || 'Walk-in'}
                  </p>
                  <p>
                    <span className="font-semibold text-slate-800">Salesman:</span>{' '}
                    {selectedSale.salesman_name}
                  </p>
                </div>
              </div>

              <table className="w-full text-xs border-t border-b border-slate-200">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200">
                    <th className="py-2 text-left">Item</th>
                    <th className="py-2 text-right">Qty</th>
                    <th className="py-2 text-right">Rate</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedItems.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 pr-2 font-medium text-slate-800">{it.product_name}</td>
                      <td className="py-2 text-right">{it.quantity}</td>
                      <td className="py-2 text-right">{formatCurrency(it.unit_price, curr)}</td>
                      <td className="py-2 text-right font-semibold">
                        {formatCurrency(it.line_total, curr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{formatCurrency(selectedSale.subtotal, curr)}</span>
                </div>
                {Number(selectedSale.discount_amount) > 0 && (
                  <div className="flex justify-between text-[#16A34A]">
                    <span>Discount ({selectedSale.discount_percent}%)</span>
                    <span>-{formatCurrency(selectedSale.discount_amount, curr)}</span>
                  </div>
                )}
                {Number(selectedSale.tax_amount) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Tax</span>
                    <span>{formatCurrency(selectedSale.tax_amount, curr)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-extrabold text-[#172554] pt-1.5 border-t border-slate-200">
                  <span>Total Paid ({selectedSale.payment_method})</span>
                  <span>{formatCurrency(selectedSale.total_amount, curr)}</span>
                </div>
              </div>

              {shopSettings?.receipt_footer && (
                <p className="text-[11px] text-center text-slate-500 pt-2 border-t border-dashed border-slate-300">
                  {shopSettings.receipt_footer}
                </p>
              )}
            </div>

            <div className="no-print flex flex-col sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="w-4 h-4" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/sales/${selectedSale.id}/invoice-pdf`,
                    `${selectedSale.invoice_number}.pdf`
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold"
              >
                <Download className="w-4 h-4" />
                Export PDF Invoice
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Admin Return & Refund Modal */}
      {isAdmin && (
        <Modal
          open={returnModalOpen}
          onClose={() => setReturnModalOpen(false)}
          title={`Process Sales Return · ${selectedSale?.invoice_number || ''}`}
          subtitle="Returned items restore stock and create a permanent refund record."
          size="lg"
        >
          <form onSubmit={handleProcessReturn} className="space-y-4">
            <div className="space-y-2">
              {selectedItems.map((it) => {
                const returnable = it.quantity - it.returned_quantity;
                return (
                  <div
                    key={it.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg border border-slate-200 bg-slate-50"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{it.product_name}</p>
                      <p className="text-xs text-slate-500">
                        Sold: {it.quantity} · Already returned: {it.returned_quantity} · Returnable:{' '}
                        <strong>{returnable}</strong>
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={returnable}
                      disabled={returnable === 0}
                      value={returnQuantities[it.id] ?? 0}
                      onChange={(e) =>
                        setReturnQuantities((prev) => ({
                          ...prev,
                          [it.id]: Math.min(returnable, Math.max(0, Number(e.target.value))),
                        }))
                      }
                      className="w-24 px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                    />
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Return Reason *
                </label>
                <input
                  type="text"
                  required
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Refund Method
                </label>
                <select
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as 'CASH' | 'UPI')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="CASH">Cash Refund</option>
                  <option value="UPI">UPI Refund</option>
                </select>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={restockItems}
                onChange={(e) => setRestockItems(e.target.checked)}
                className="rounded border-slate-300"
              />
              Restore returned quantities back into sellable inventory
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setReturnModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={processingReturn}
                className="px-5 py-2 rounded-lg bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold"
              >
                {processingReturn ? 'Processing...' : 'Confirm Return & Refund'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
