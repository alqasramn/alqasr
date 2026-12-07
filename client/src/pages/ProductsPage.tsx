import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Edit3,
  Image as ImageIcon,
  Package,
  Plus,
  Power,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatCurrency, getImageSrc } from '../lib/format';
import { Product } from '../types';

export function ProductsPage() {
  const { user, shopSettings } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const curr = shopSettings?.currency_symbol || '₹';
  const unitsList = shopSettings?.units_list?.length
    ? shopSettings.units_list
    : ['pcs', 'box', 'pack', 'dozen', 'ream', 'set', 'roll'];

  const [searchParams] = useSearchParams();
  const initialFilter = searchParams.get('filter') || 'all';

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [stockStatus, setStockStatus] = useState(initialFilter);
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [includeInactive, setIncludeInactive] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form state (stock-only fields)
  const [name, setName] = useState('');
  const [unit, setUnit] = useState(unitsList[0] || 'pcs');
  const [sellingPrice, setSellingPrice] = useState('');
  const [stockQuantity, setStockQuantity] = useState('0');
  const [minStockAlert, setMinStockAlert] = useState('10');
  const [requiredStock, setRequiredStock] = useState('25');
  const [imageFile, setImageFile] = useState<File | null>(null);

  const loadProducts = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/products', {
        params: {
          search: search || undefined,
          stockStatus: isAdmin ? stockStatus : 'all',
          sortBy: isAdmin ? sortBy : 'name',
          sortOrder: isAdmin ? sortOrder : 'asc',
          includeInactive: isAdmin && includeInactive ? 'true' : undefined,
        },
      });
      setProducts(res.data.products);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load products'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search, stockStatus, sortBy, sortOrder, isAdmin, includeInactive]);

  useEffect(() => {
    const t = setTimeout(() => loadProducts(false), 200);
    return () => clearTimeout(t);
  }, [loadProducts]);

  useAutoSync(['products', 'movements', 'counts'], () => loadProducts(true));

  const openAddModal = () => {
    setEditingProduct(null);
    setName('');
    setUnit(unitsList[0] || 'pcs');
    setSellingPrice('');
    setStockQuantity('0');
    const defMin = shopSettings?.default_min_stock ?? 10;
    setMinStockAlert(String(defMin));
    setRequiredStock(String(Math.max(25, defMin * 2)));
    setImageFile(null);
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setName(p.name);
    setUnit(p.unit);
    setSellingPrice(String(p.selling_price));
    setStockQuantity(String(p.stock_quantity));
    setMinStockAlert(String(p.min_stock_alert));
    setRequiredStock(String(p.required_stock));
    setImageFile(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || sellingPrice === '') {
      toast.error('Please fill in all required fields');
      return;
    }
    if (Number(requiredStock) < Number(minStockAlert)) {
      toast.error('Required stock must be greater than or equal to minimum stock');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('unit', unit);
      fd.append('sellingPrice', sellingPrice);
      fd.append('stockQuantity', stockQuantity || '0');
      fd.append('minStockAlert', minStockAlert || '0');
      fd.append('requiredStock', requiredStock || '0');
      if (imageFile) fd.append('image', imageFile);

      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        toast.success('Product updated');
      } else {
        await api.post('/products', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        toast.success('Product added to AL QASR');
      }
      setModalOpen(false);
      loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save product'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (p: Product) => {
    try {
      await api.patch(`/products/${p.id}/status`, { isActive: !p.is_active });
      toast.success(p.is_active ? 'Product deactivated' : 'Product activated');
      loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update status'));
    }
  };

  const handleDelete = async (p: Product) => {
    if (!window.confirm(`Delete "${p.name}"? Products with movement history will be deactivated instead.`)) {
      return;
    }
    try {
      const res = await api.delete(`/products/${p.id}`);
      toast.success(res.data.message || 'Done');
      loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete product'));
    }
  };

  const getStockBadge = (p: Product) => {
    if (!p.is_active) return <StatusBadge variant="neutral">Inactive</StatusBadge>;
    if (p.stock_quantity === 0) return <StatusBadge variant="danger">Out of Stock</StatusBadge>;
    if (p.stock_quantity <= p.min_stock_alert) {
      return (
        <StatusBadge variant="warning">
          Low ({p.stock_quantity} {p.unit})
        </StatusBadge>
      );
    }
    return (
      <StatusBadge variant="success">
        {p.stock_quantity} {p.unit}
      </StatusBadge>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Stationery Products</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            {isAdmin
              ? 'Manage products, selling price (for stock valuation), minimum alerts, and required stock targets.'
              : 'View active stationery items and search by product name.'}
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        )}
      </div>

      {/* Search & Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-sm flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="flex-1">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by product name..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={stockStatus}
              onChange={(e) => setStockStatus(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="all">All Stock Levels</option>
              <option value="in">Healthy Stock</option>
              <option value="low">Low Stock</option>
              <option value="out">Out of Stock</option>
            </select>

            <select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [sb, so] = e.target.value.split(':');
                setSortBy(sb);
                setSortOrder(so as 'asc' | 'desc');
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="name:asc">Name (A–Z)</option>
              <option value="quantity:asc">Stock (Low–High)</option>
              <option value="quantity:desc">Stock (High–Low)</option>
              <option value="price:asc">Price (Low–High)</option>
              <option value="created_at:desc">Newest First</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer ml-1">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="rounded border-slate-300 text-[#2563EB]"
              />
              Show inactive
            </label>
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading products...
        </div>
      ) : products.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No products found"
          description="Try clearing your search or add a new stationery product."
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:hidden">
            {products.map((p) => {
              const img = getImageSrc(p.image_url);
              return (
                <div
                  key={p.id}
                  className={`bg-white rounded-xl border p-4 shadow-sm space-y-3 ${
                    !p.is_active ? 'opacity-65 border-slate-200' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {img && (
                      <img
                        src={img}
                        alt={p.name}
                        className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 leading-snug">{p.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Min: {p.min_stock_alert} · Required: {p.required_stock} {p.unit}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                        {getStockBadge(p)}
                        <span className="text-xs font-semibold text-[#172554]">
                          {formatCurrency(p.selling_price, curr)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100 text-xs">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-medium"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(p)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-medium"
                      >
                        {p.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p)}
                        className="px-2.5 py-1.5 rounded-lg bg-red-50 text-[#DC2626] font-medium"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-3.5 px-4">Product Name</th>
                    <th className="py-3.5 px-4">Unit</th>
                    <th className="py-3.5 px-4 text-right">Selling Price</th>
                    <th className="py-3.5 px-4">Current Stock</th>
                    <th className="py-3.5 px-4 text-right">Min Stock</th>
                    <th className="py-3.5 px-4 text-right">Required Stock</th>
                    {isAdmin && <th className="py-3.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {products.map((p) => {
                    const img = getImageSrc(p.image_url);
                    return (
                      <tr key={p.id} className={`hover:bg-slate-50/70 ${!p.is_active ? 'opacity-60' : ''}`}>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden">
                              {img ? (
                                <img src={img} alt={p.name} className="w-full h-full object-cover" />
                              ) : (
                                <ImageIcon className="w-4 h-4 text-slate-400" />
                              )}
                            </div>
                            <span className="font-semibold text-slate-900">{p.name}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">{p.unit}</td>
                        <td className="py-3 px-4 text-right font-semibold text-[#172554]">
                          {formatCurrency(p.selling_price, curr)}
                        </td>
                        <td className="py-3 px-4">{getStockBadge(p)}</td>
                        <td className="py-3 px-4 text-right text-slate-600">{p.min_stock_alert}</td>
                        <td className="py-3 px-4 text-right font-medium text-slate-800">{p.required_stock}</td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                title="Edit product"
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-[#2563EB]"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleStatus(p)}
                                title={p.is_active ? 'Deactivate' : 'Activate'}
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-amber-50 hover:text-amber-600"
                              >
                                <Power className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(p)}
                                title="Delete (or deactivate if has movements)"
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-red-50 hover:text-[#DC2626]"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Admin Add / Edit Product Modal */}
      {isAdmin && (
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editingProduct ? 'Edit Product' : 'Add Stationery Product'}
          subtitle="Required stock must be greater than or equal to minimum stock."
          size="md"
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Classmate Spiral Register 200 Pages"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Unit *</label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {unitsList.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Selling Price ({curr}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Stock *
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={stockQuantity}
                  onChange={(e) => setStockQuantity(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Minimum Stock (Alert Level) *
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={minStockAlert}
                  onChange={(e) => setMinStockAlert(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Required Stock (Target Level) *
                </label>
                <input
                  type="number"
                  min={minStockAlert || 0}
                  required
                  value={requiredStock}
                  onChange={(e) => setRequiredStock(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Image (optional)
                </label>
                <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
                  <Upload className="w-4 h-4 text-[#2563EB]" />
                  <span className="truncate">{imageFile ? imageFile.name : 'Upload image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
              >
                {submitting ? 'Saving...' : editingProduct ? 'Update Product' : 'Create Product'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
