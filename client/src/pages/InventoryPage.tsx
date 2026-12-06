import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownCircle, ArrowUpCircle, Boxes, Search, SlidersHorizontal } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { api, getApiErrorMessage } from '../lib/api';
import { Product } from '../types';

type StockActionType = 'in' | 'out' | 'adjust';

const ADJUSTMENT_REASONS = [
  'Physical stock mismatch',
  'Damaged items',
  'Missing items',
  'Counting errors',
  'Other',
] as const;

const STOCK_OUT_REASONS = [
  'Damaged items',
  'Missing items',
  'Shop internal use',
  'Sample / Display',
  'Supplier return',
  'Other authorized reduction',
];

export function InventoryPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialFilter = searchParams.get('filter') || 'all';

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState(initialFilter);

  const [modalOpen, setModalOpen] = useState(false);
  const [actionType, setActionType] = useState<StockActionType>('in');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  const [quantity, setQuantity] = useState('1');
  const [newQuantity, setNewQuantity] = useState('0');
  const [reason, setReason] = useState('');
  const [purchaseRef, setPurchaseRef] = useState('');
  const [supplierInfo, setSupplierInfo] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/products', {
        params: {
          search: search || undefined,
          stockStatus: stockFilter,
          sortBy: 'quantity',
          sortOrder: 'asc',
        },
      });
      setProducts(res.data.products);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load inventory'));
    } finally {
      setLoading(false);
    }
  }, [search, stockFilter]);

  useEffect(() => {
    const t = setTimeout(loadProducts, 200);
    return () => clearTimeout(t);
  }, [loadProducts]);

  const openStockModal = (product: Product, type: StockActionType) => {
    setSelectedProduct(product);
    setActionType(type);
    setQuantity('1');
    setNewQuantity(String(product.stock_quantity));
    setReason(type === 'adjust' ? 'Physical stock mismatch' : type === 'out' ? 'Damaged items' : '');
    setPurchaseRef('');
    setSupplierInfo('');
    setUnitCost(product.purchase_price !== undefined ? String(product.purchase_price) : '');
    setNotes('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setSubmitting(true);

    try {
      if (actionType === 'in') {
        await api.post('/stock/in', {
          productId: selectedProduct.id,
          quantity: Number(quantity),
          purchaseReference: purchaseRef || undefined,
          supplierInfo: supplierInfo || undefined,
          unitCost: user?.role === 'ADMIN' && unitCost !== '' ? Number(unitCost) : undefined,
          notes: notes || undefined,
        });
        toast.success(`Added +${quantity} ${selectedProduct.unit}(s) to ${selectedProduct.name}`);
      } else if (actionType === 'out') {
        await api.post('/stock/out', {
          productId: selectedProduct.id,
          quantity: Number(quantity),
          reason,
          notes: notes || undefined,
        });
        toast.success(`Deducted ${quantity} ${selectedProduct.unit}(s) from ${selectedProduct.name}`);
      } else {
        await api.post('/stock/adjust', {
          productId: selectedProduct.id,
          newQuantity: Number(newQuantity),
          reason,
          notes: notes || undefined,
        });
        toast.success(`Adjusted ${selectedProduct.name} stock to ${newQuantity}`);
      }
      setModalOpen(false);
      loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Stock update failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#172554]">Inventory &amp; Stock Control</h2>
        <p className="text-xs sm:text-sm text-slate-500">
          Record Stock In deliveries, authorized Stock Out deductions, and physical count adjustments.
          Negative stock is strictly prevented.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-sm flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product by name, code, or barcode..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'low', label: 'Low Stock' },
            { id: 'out', label: 'Out of Stock' },
            { id: 'in', label: 'Healthy' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStockFilter(f.id)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                stockFilter === f.id
                  ? 'bg-[#172554] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading stock levels...
        </div>
      ) : products.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title="No matching inventory items"
          description="Try clearing your filters or searching for another stationery product."
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:hidden">
            {products.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">{p.name}</p>
                    <p className="text-xs text-slate-500">
                      {p.product_code} · Min Alert: {p.min_stock_alert}
                    </p>
                  </div>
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
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openStockModal(p, 'in')}
                    className="flex items-center justify-center gap-1 py-2 rounded-lg bg-emerald-50 text-[#16A34A] text-xs font-semibold"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                    In
                  </button>
                  <button
                    type="button"
                    onClick={() => openStockModal(p, 'out')}
                    className="flex items-center justify-center gap-1 py-2 rounded-lg bg-red-50 text-[#DC2626] text-xs font-semibold"
                  >
                    <ArrowDownCircle className="w-3.5 h-3.5" />
                    Out
                  </button>
                  <button
                    type="button"
                    onClick={() => openStockModal(p, 'adjust')}
                    className="flex items-center justify-center gap-1 py-2 rounded-lg bg-blue-50 text-[#2563EB] text-xs font-semibold"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Adjust
                  </button>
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
                    <th className="py-3.5 px-4">Product</th>
                    <th className="py-3.5 px-4">Code</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4">Current Stock</th>
                    <th className="py-3.5 px-4">Min Alert</th>
                    <th className="py-3.5 px-4 text-right">Stock Operations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {products.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">{p.name}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{p.product_code}</td>
                      <td className="py-3 px-4 text-slate-600">{p.category_name}</td>
                      <td className="py-3 px-4">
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
                      </td>
                      <td className="py-3 px-4 text-slate-600">{p.min_stock_alert}</td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openStockModal(p, 'in')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#16A34A] text-xs font-semibold"
                          >
                            <ArrowUpCircle className="w-3.5 h-3.5" /> Stock In
                          </button>
                          <button
                            type="button"
                            onClick={() => openStockModal(p, 'out')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-[#DC2626] text-xs font-semibold"
                          >
                            <ArrowDownCircle className="w-3.5 h-3.5" /> Stock Out
                          </button>
                          <button
                            type="button"
                            onClick={() => openStockModal(p, 'adjust')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" /> Adjust
                          </button>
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

      {/* Stock Operation Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          actionType === 'in'
            ? 'Stock In (Receive Inventory)'
            : actionType === 'out'
              ? 'Stock Out (Authorized Reduction)'
              : 'Physical Stock Adjustment'
        }
        subtitle={
          selectedProduct
            ? `${selectedProduct.name} (${selectedProduct.product_code}) · Current: ${selectedProduct.stock_quantity} ${selectedProduct.unit}`
            : ''
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {actionType === 'in' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Received Quantity *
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
              {user?.role === 'ADMIN' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Cost (optional update)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Purchase Reference / Invoice #
                </label>
                <input
                  type="text"
                  value={purchaseRef}
                  onChange={(e) => setPurchaseRef(e.target.value)}
                  placeholder="Optional bill or challan number"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier Information
                </label>
                <input
                  type="text"
                  value={supplierInfo}
                  onChange={(e) => setSupplierInfo(e.target.value)}
                  placeholder="Optional supplier name"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </>
          )}

          {actionType === 'out' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quantity to Deduct *
                </label>
                <input
                  type="number"
                  min="1"
                  max={selectedProduct?.stock_quantity || 1}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reason *</label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {STOCK_OUT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {actionType === 'adjust' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Corrected Physical Stock Quantity *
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Adjustment Reason *
                </label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {ADJUSTMENT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional explanation for audit trail..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {submitting ? 'Saving...' : 'Save Stock Update'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
