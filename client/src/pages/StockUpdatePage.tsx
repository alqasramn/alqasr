import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  Layers,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { StatusBadge } from '../components/StatusBadge';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { Product } from '../types';

type MovementTab = 'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT';

const ADJUST_REASONS = [
  'Damaged items',
  'Missing items',
  'Physical stock mismatch',
  'Counting errors',
  'Other',
] as const;

interface BulkDraftLine {
  key: string;
  product: Product;
  movementType: MovementTab;
  quantity: string;
  newQuantity: string;
  reason: (typeof ADJUST_REASONS)[number];
  supplierName: string;
  notes: string;
}

export function StockUpdatePage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [activeType, setActiveType] = useState<MovementTab>('STOCK_IN');

  // Product name search picker
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  // Single mode fields
  const [quantity, setQuantity] = useState('1');
  const [newQuantity, setNewQuantity] = useState('0');
  const [reason, setReason] = useState<(typeof ADJUST_REASONS)[number]>('Damaged items');
  const [supplierName, setSupplierName] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Bulk mode lines
  const [bulkLines, setBulkLines] = useState<BulkDraftLine[]>([]);

  const loadProducts = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/products', { params: { sortBy: 'name', sortOrder: 'asc' } });
      const freshList = res.data.products as Product[];
      setProducts(freshList);
      const freshMap = new Map(freshList.map((p) => [p.id, p]));
      setSelectedProduct((prev) => (prev ? freshMap.get(prev.id) || null : null));
      setBulkLines((prev) =>
        prev.map((line) => ({
          ...line,
          product: freshMap.get(line.product.id) || line.product,
        }))
      );
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load products'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useAutoSync(['products', 'movements', 'counts'], () => loadProducts(true));

  const matchingProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.name.toLowerCase().includes(q));
  }, [products, searchTerm]);

  const selectSingleProduct = (p: Product) => {
    setSelectedProduct(p);
    setNewQuantity(String(p.stock_quantity));
  };

  const addToBulkList = (p: Product) => {
    if (bulkLines.some((l) => l.product.id === p.id)) {
      toast.error(`"${p.name}" is already in the bulk batch`);
      return;
    }
    setBulkLines((prev) => [
      ...prev,
      {
        key: `${p.id}-${Date.now()}`,
        product: p,
        movementType: activeType,
        quantity: '1',
        newQuantity: String(p.stock_quantity),
        reason: 'Damaged items',
        supplierName: '',
        notes: '',
      },
    ]);
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      toast.error('Select a product first');
      return;
    }
    setSubmitting(true);
    try {
      if (activeType === 'STOCK_IN') {
        await api.post('/stock/in', {
          productId: selectedProduct.id,
          quantity: Number(quantity),
          supplierName: supplierName.trim() || undefined,
          notes: notes.trim() || undefined,
        });
        toast.success(`Stock In recorded: +${quantity} ${selectedProduct.unit}`);
      } else if (activeType === 'STOCK_OUT') {
        await api.post('/stock/out', {
          productId: selectedProduct.id,
          quantity: Number(quantity),
          notes: notes.trim() || undefined,
        });
        toast.success(`Stock Out recorded: -${quantity} ${selectedProduct.unit}`);
      } else {
        await api.post('/stock/adjust', {
          productId: selectedProduct.id,
          newQuantity: Number(newQuantity),
          reason,
          notes: notes.trim() || undefined,
        });
        toast.success(`Stock adjusted for ${selectedProduct.name} → ${newQuantity}`);
      }
      setQuantity('1');
      setSupplierName('');
      setNotes('');
      setSelectedProduct(null);
      await loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Stock update failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkLines.length === 0) {
      toast.error('Add at least one product to the bulk update batch');
      return;
    }

    setSubmitting(true);
    try {
      const payload = bulkLines.map((line) => {
        if (line.movementType === 'STOCK_IN') {
          return {
            movementType: 'STOCK_IN' as const,
            productId: line.product.id,
            quantity: Number(line.quantity),
            supplierName: line.supplierName.trim() || undefined,
            notes: line.notes.trim() || undefined,
          };
        }
        if (line.movementType === 'STOCK_OUT') {
          return {
            movementType: 'STOCK_OUT' as const,
            productId: line.product.id,
            quantity: Number(line.quantity),
            notes: line.notes.trim() || undefined,
          };
        }
        return {
          movementType: 'ADJUSTMENT' as const,
          productId: line.product.id,
          newQuantity: Number(line.newQuantity),
          reason: line.reason,
          notes: line.notes.trim() || undefined,
        };
      });

      const res = await api.post('/stock/bulk', { items: payload });
      toast.success(`Bulk update saved (${res.data.count} products updated)`);
      setBulkLines([]);
      await loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Bulk update failed — no changes were saved'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Stock Update</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Record Stock In, Stock Out, or Adjustments. Server timestamps every update automatically.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs self-start">
          <button
            type="button"
            onClick={() => setMode('single')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              mode === 'single' ? 'bg-[#172554] text-white' : 'text-slate-600'
            }`}
          >
            <Boxes className="w-4 h-4" />
            <span>Single Item</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('bulk')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              mode === 'bulk' ? 'bg-[#172554] text-white' : 'text-slate-600'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Bulk Update ({bulkLines.length})</span>
          </button>
        </div>
      </div>

      {/* Type Tabs */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setActiveType('STOCK_IN')}
          className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs sm:text-sm font-bold transition-colors ${
            activeType === 'STOCK_IN'
              ? 'bg-[#16A34A] text-white border-[#16A34A] shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
          }`}
        >
          <ArrowUpCircle className="w-4 h-4 shrink-0" />
          <span>Stock In</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveType('STOCK_OUT')}
          className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs sm:text-sm font-bold transition-colors ${
            activeType === 'STOCK_OUT'
              ? 'bg-[#DC2626] text-white border-[#DC2626] shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-red-50'
          }`}
        >
          <ArrowDownCircle className="w-4 h-4 shrink-0" />
          <span>Stock Out</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveType('ADJUSTMENT')}
          className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs sm:text-sm font-bold transition-colors ${
            activeType === 'ADJUSTMENT'
              ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4 shrink-0" />
          <span>Adjust</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Product Name Search Picker */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-[#172554]">Search Product by Name</h3>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Type product name..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          {loading ? (
            <p className="text-xs text-slate-500 py-6 text-center">Loading products...</p>
          ) : (
            <div className="max-h-[420px] overflow-y-auto space-y-1.5 pr-1">
              {matchingProducts.map((p) => {
                const isSelected = selectedProduct?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => (mode === 'single' ? selectSingleProduct(p) : addToBulkList(p))}
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                      mode === 'single' && isSelected
                        ? 'border-[#2563EB] bg-blue-50/70'
                        : 'border-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Min: {p.min_stock_alert} · Target: {p.required_stock} {p.unit}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <StatusBadge
                        variant={
                          p.stock_quantity === 0
                            ? 'danger'
                            : p.stock_quantity <= p.min_stock_alert
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {p.stock_quantity} {p.unit}
                      </StatusBadge>
                      {mode === 'bulk' && <Plus className="w-4 h-4 text-[#2563EB]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Form Area */}
        <div className="lg:col-span-7">
          {mode === 'single' ? (
            <form
              onSubmit={handleSingleSubmit}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
            >
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-[#172554]">
                  {activeType === 'STOCK_IN'
                    ? 'Stock In (Received / Bought)'
                    : activeType === 'STOCK_OUT'
                      ? 'Stock Out (Issued / Dispatched)'
                      : 'Stock Adjustment (Damaged / Missing / Count Fix)'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedProduct
                    ? `Selected: ${selectedProduct.name} · Current stock: ${selectedProduct.stock_quantity} ${selectedProduct.unit}`
                    : 'Choose a product from the name search panel on the left.'}
                </p>
              </div>

              {activeType === 'STOCK_IN' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Quantity Received *
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Supplier Name (optional)
                    </label>
                    <input
                      type="text"
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      placeholder="Free-text supplier name"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                </>
              )}

              {activeType === 'STOCK_OUT' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantity Going Out *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={selectedProduct ? selectedProduct.stock_quantity : undefined}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}

              {activeType === 'ADJUSTMENT' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Correct Counted Quantity *
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={newQuantity}
                      onChange={(e) => setNewQuantity(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Reason *</label>
                    <select
                      value={reason}
                      onChange={(e) => setReason(e.target.value as (typeof ADJUST_REASONS)[number])}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      {ADJUST_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Note (optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional remarks..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedProduct}
                className="w-full py-2.5 px-4 rounded-xl bg-[#172554] hover:bg-navy-800 disabled:opacity-50 text-white text-sm font-bold shadow-sm"
              >
                {submitting ? 'Saving...' : 'Save Stock Update'}
              </button>
            </form>
          ) : (
            <form
              onSubmit={handleBulkSubmit}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#172554]">Bulk Stock Update Batch</h3>
                  <p className="text-xs text-slate-500">
                    All items are saved together in one all-or-nothing transaction.
                  </p>
                </div>
                {bulkLines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBulkLines([])}
                    className="text-xs font-semibold text-[#DC2626] hover:underline"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {bulkLines.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  Click products from the search panel to add them to this bulk submission.
                </div>
              ) : (
                <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                  {bulkLines.map((line) => (
                    <div
                      key={line.key}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{line.product.name}</p>
                          <p className="text-[11px] text-slate-500">
                            Current: {line.product.stock_quantity} {line.product.unit}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setBulkLines((prev) => prev.filter((x) => x.key !== line.key))
                          }
                          className="p-1 text-slate-400 hover:text-[#DC2626]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={line.movementType}
                          onChange={(e) =>
                            setBulkLines((prev) =>
                              prev.map((x) =>
                                x.key === line.key
                                  ? { ...x, movementType: e.target.value as MovementTab }
                                  : x
                              )
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                        >
                          <option value="STOCK_IN">Stock In</option>
                          <option value="STOCK_OUT">Stock Out</option>
                          <option value="ADJUSTMENT">Adjust</option>
                        </select>

                        {line.movementType === 'ADJUSTMENT' ? (
                          <input
                            type="number"
                            min="0"
                            required
                            placeholder="Counted Qty"
                            value={line.newQuantity}
                            onChange={(e) =>
                              setBulkLines((prev) =>
                                prev.map((x) =>
                                  x.key === line.key ? { ...x, newQuantity: e.target.value } : x
                                )
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          />
                        ) : (
                          <input
                            type="number"
                            min="1"
                            required
                            placeholder="Quantity"
                            value={line.quantity}
                            onChange={(e) =>
                              setBulkLines((prev) =>
                                prev.map((x) =>
                                  x.key === line.key ? { ...x, quantity: e.target.value } : x
                                )
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          />
                        )}

                        {line.movementType === 'ADJUSTMENT' ? (
                          <select
                            value={line.reason}
                            onChange={(e) =>
                              setBulkLines((prev) =>
                                prev.map((x) =>
                                  x.key === line.key
                                    ? {
                                        ...x,
                                        reason: e.target.value as (typeof ADJUST_REASONS)[number],
                                      }
                                    : x
                                )
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          >
                            {ADJUST_REASONS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : line.movementType === 'STOCK_IN' ? (
                          <input
                            type="text"
                            placeholder="Supplier (optional)"
                            value={line.supplierName}
                            onChange={(e) =>
                              setBulkLines((prev) =>
                                prev.map((x) =>
                                  x.key === line.key ? { ...x, supplierName: e.target.value } : x
                                )
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          />
                        ) : (
                          <input
                            type="text"
                            placeholder="Note (optional)"
                            value={line.notes}
                            onChange={(e) =>
                              setBulkLines((prev) =>
                                prev.map((x) =>
                                  x.key === line.key ? { ...x, notes: e.target.value } : x
                                )
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || bulkLines.length === 0}
                className="w-full py-2.5 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold shadow-sm"
              >
                {submitting ? 'Submitting Batch...' : `Submit All (${bulkLines.length} items)`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
