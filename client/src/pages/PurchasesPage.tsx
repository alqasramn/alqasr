import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { Product } from '../types';

interface Supplier {
  id: number;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
}

interface Purchase {
  id: number;
  purchase_number: string;
  supplier_name: string;
  invoice_ref?: string | null;
  total_amount: number;
  item_count: number;
  created_by_name: string;
  purchase_date: string;
}

interface PurchaseLine {
  productId: string;
  quantity: string;
  unitCost: string;
}

export function PurchasesPage() {
  const { shopSettings } = useAuth();
  const curr = shopSettings?.currency_symbol || '₹';

  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);

  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<PurchaseLine[]>([{ productId: '', quantity: '10', unitCost: '' }]);
  const [saving, setSaving] = useState(false);

  // Supplier form
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, sRes, prodRes] = await Promise.all([
        api.get('/purchases'),
        api.get('/purchases/suppliers'),
        api.get('/products'),
      ]);
      setPurchases(pRes.data.purchases);
      setSuppliers(sRes.data.suppliers);
      setProducts(prodRes.data.products);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load purchases'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleLineProductChange = (idx: number, productId: string) => {
    const prod = products.find((p) => String(p.id) === productId);
    setLines((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              productId,
              unitCost: prod?.purchase_price !== undefined ? String(prod.purchase_price) : l.unitCost,
            }
          : l
      )
    );
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = lines.filter((l) => l.productId && Number(l.quantity) > 0);
    if (validLines.length === 0) {
      toast.error('Add at least one valid product line');
      return;
    }
    setSaving(true);
    try {
      await api.post('/purchases', {
        supplierId: supplierId ? Number(supplierId) : undefined,
        invoiceRef: invoiceRef || undefined,
        notes: notes || undefined,
        items: validLines.map((l) => ({
          productId: Number(l.productId),
          quantity: Number(l.quantity),
          unitCost: Number(l.unitCost || 0),
        })),
      });
      toast.success('Purchase recorded and inventory restocked');
      setPurchaseModalOpen(false);
      setLines([{ productId: '', quantity: '10', unitCost: '' }]);
      setInvoiceRef('');
      setNotes('');
      loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save purchase'));
    } finally {
      setSaving(false);
    }
  };

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;
    try {
      await api.post('/purchases/suppliers', {
        name: supName.trim(),
        phone: supPhone.trim() || undefined,
        address: supAddress.trim() || undefined,
      });
      toast.success('Supplier added');
      setSupName('');
      setSupPhone('');
      setSupAddress('');
      setSupplierModalOpen(false);
      loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to add supplier'));
    }
  };

  const purchaseTotal = lines.reduce(
    (sum, l) => sum + Number(l.quantity || 0) * Number(l.unitCost || 0),
    0
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Supplier Purchases</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Record wholesale purchases to automatically restock products and update FIFO cost layers.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSupplierModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
          >
            <Building2 className="w-4 h-4" />
            <span>Add Supplier</span>
          </button>
          <button
            type="button"
            onClick={() => setPurchaseModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Record Purchase</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading purchases...
        </div>
      ) : purchases.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="No purchases recorded yet"
          description="Record wholesale stationery bills here to increase stock and track purchase prices over time."
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {purchases.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#172554]">{p.purchase_number}</p>
                    <p className="text-xs text-slate-600">{p.supplier_name}</p>
                  </div>
                  <span className="text-sm font-extrabold text-slate-900">
                    {formatCurrency(p.total_amount, curr)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                  <span>{p.item_count} line item(s)</span>
                  <span>{formatDateTime(p.purchase_date)}</span>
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
                    <th className="py-3.5 px-4">Purchase #</th>
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Supplier</th>
                    <th className="py-3.5 px-4">Ref #</th>
                    <th className="py-3.5 px-4 text-right">Items</th>
                    <th className="py-3.5 px-4 text-right">Total Amount</th>
                    <th className="py-3.5 px-4">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {purchases.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs font-bold text-[#172554]">
                        {p.purchase_number}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {formatDateTime(p.purchase_date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{p.supplier_name}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">{p.invoice_ref || '—'}</td>
                      <td className="py-3 px-4 text-right">{p.item_count}</td>
                      <td className="py-3 px-4 text-right font-bold text-slate-900">
                        {formatCurrency(p.total_amount, curr)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{p.created_by_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Record Purchase Modal */}
      <Modal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        title="Record Supplier Purchase"
        subtitle="Automatically adds stock and updates product cost layers."
        size="xl"
      >
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">Direct / Walk-in Supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Supplier Invoice / Bill Ref
              </label>
              <input
                type="text"
                value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)}
                placeholder="e.g., INV-8821"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-slate-600">Purchase Items</span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [...prev, { productId: '', quantity: '10', unitCost: '' }])
                }
                className="text-xs font-semibold text-[#2563EB] hover:underline"
              >
                + Add Line
              </button>
            </div>

            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 items-center"
              >
                <div className="sm:col-span-6">
                  <select
                    value={line.productId}
                    onChange={(e) => handleLineProductChange(idx, e.target.value)}
                    required
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                  >
                    <option value="">Select product...</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.product_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="Qty"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x))
                      )
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="Unit Cost"
                    value={line.unitCost}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x))
                      )
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-slate-400 hover:text-[#DC2626]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between bg-slate-100 rounded-xl px-4 py-3 text-sm font-bold text-[#172554]">
            <span>Total Purchase Bill</span>
            <span>{formatCurrency(purchaseTotal, curr)}</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setPurchaseModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#2563EB] text-white text-sm font-semibold"
            >
              {saving ? 'Saving...' : 'Save Purchase & Restock'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Supplier Modal */}
      <Modal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        title="Add Stationery Supplier"
      >
        <form onSubmit={handleAddSupplier} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier Name *</label>
            <input
              type="text"
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
            <input
              type="text"
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
            <textarea
              rows={2}
              value={supAddress}
              onChange={(e) => setSupAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSupplierModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
            >
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-lg bg-[#2563EB] text-white text-sm font-semibold">
              Save Supplier
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
