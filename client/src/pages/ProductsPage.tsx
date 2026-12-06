import React, { useCallback, useEffect, useState } from 'react';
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
import { api, getApiErrorMessage } from '../lib/api';
import { formatCurrency, getImageSrc } from '../lib/format';
import { Category, Product } from '../types';

const UNITS = ['Piece', 'Box', 'Pack', 'Ream', 'Set', 'Dozen', 'Roll', 'Bottle', 'Bundle'];

export function ProductsPage() {
  const { user, shopSettings } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const curr = shopSettings?.currency_symbol || '₹';

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [stockStatus, setStockStatus] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [includeInactive, setIncludeInactive] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [initialStock, setInitialStock] = useState('0');
  const [unit, setUnit] = useState('Piece');
  const [productCode, setProductCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [brand, setBrand] = useState('');
  const [description, setDescription] = useState('');
  const [minStockAlert, setMinStockAlert] = useState('10');
  const [imageFile, setImageFile] = useState<File | null>(null);

  const loadCategories = useCallback(async () => {
    try {
      const res = await api.get('/categories');
      setCategories(res.data.categories);
    } catch {
      // handled silently
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/products', {
        params: {
          search: search || undefined,
          categoryId: categoryId || undefined,
          stockStatus,
          sortBy,
          sortOrder,
          includeInactive: isAdmin && includeInactive ? 'true' : undefined,
        },
      });
      setProducts(res.data.products);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load products'));
    } finally {
      setLoading(false);
    }
  }, [search, categoryId, stockStatus, sortBy, sortOrder, isAdmin, includeInactive]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const t = setTimeout(loadProducts, 200);
    return () => clearTimeout(t);
  }, [loadProducts]);

  const openAddModal = () => {
    setEditingProduct(null);
    setName('');
    setFormCategoryId(categories[0]?.id ? String(categories[0].id) : '');
    setPurchasePrice('');
    setSellingPrice('');
    setInitialStock('0');
    setUnit('Piece');
    setProductCode('');
    setBarcode('');
    setBrand('');
    setDescription('');
    setMinStockAlert(String(shopSettings?.default_min_stock ?? 10));
    setImageFile(null);
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setName(p.name);
    setFormCategoryId(String(p.category_id));
    setPurchasePrice(String(p.purchase_price ?? ''));
    setSellingPrice(String(p.selling_price));
    setInitialStock(String(p.stock_quantity));
    setUnit(p.unit);
    setProductCode(p.product_code);
    setBarcode(p.barcode || '');
    setBrand(p.brand || '');
    setDescription(p.description || '');
    setMinStockAlert(String(p.min_stock_alert));
    setImageFile(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !formCategoryId || purchasePrice === '' || sellingPrice === '') {
      toast.error('Please fill in all required fields');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('categoryId', formCategoryId);
      fd.append('purchasePrice', purchasePrice);
      fd.append('sellingPrice', sellingPrice);
      if (!editingProduct) {
        fd.append('initialStockQuantity', initialStock || '0');
      }
      fd.append('unit', unit);
      if (productCode.trim()) fd.append('productCode', productCode.trim());
      if (barcode.trim()) fd.append('barcode', barcode.trim());
      if (brand.trim()) fd.append('brand', brand.trim());
      if (description.trim()) fd.append('description', description.trim());
      fd.append('minStockAlert', minStockAlert || '10');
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
        toast.success('Product added to AL QASR inventory');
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
      toast.error(getApiErrorMessage(err, 'Failed to change product status'));
    }
  };

  const handleDelete = async (p: Product) => {
    if (!window.confirm(`Delete "${p.name}" permanently? Products with sales/purchase history cannot be deleted.`)) {
      return;
    }
    try {
      await api.delete(`/products/${p.id}`);
      toast.success('Product deleted');
      loadProducts();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Cannot delete product'));
    }
  };

  const getStockBadge = (p: Product) => {
    if (!p.is_active) return <StatusBadge variant="neutral">Inactive</StatusBadge>;
    if (p.stock_quantity === 0) return <StatusBadge variant="danger">Out of Stock</StatusBadge>;
    if (p.stock_quantity <= p.min_stock_alert) {
      return <StatusBadge variant="warning">Low ({p.stock_quantity})</StatusBadge>;
    }
    return (
      <StatusBadge variant="success">
        {p.stock_quantity} {p.unit}
      </StatusBadge>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Stationery Catalog</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            {isAdmin
              ? 'Manage products, pricing, barcodes, and alert thresholds.'
              : 'Browse active AL QASR stationery items, codes, and live stock.'}
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        )}
      </div>

      {/* Filters Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 items-center">
        <div className="sm:col-span-2 xl:col-span-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, code, barcode, brand..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>
        </div>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={stockStatus}
          onChange={(e) => setStockStatus(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
        >
          <option value="all">All Stock Levels</option>
          <option value="in">Healthy Stock</option>
          <option value="low">Low Stock</option>
          <option value="out">Out of Stock</option>
        </select>

        <div className="flex gap-2">
          <select
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [sb, so] = e.target.value.split(':');
              setSortBy(sb);
              setSortOrder(so as 'asc' | 'desc');
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          >
            <option value="created_at:desc">Newest First</option>
            <option value="name:asc">Name (A–Z)</option>
            <option value="price:asc">Price (Low–High)</option>
            <option value="price:desc">Price (High–Low)</option>
            <option value="quantity:asc">Stock (Low–High)</option>
            <option value="quantity:desc">Stock (High–Low)</option>
          </select>
        </div>

        {isAdmin && (
          <label className="sm:col-span-2 xl:col-span-5 inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="rounded border-slate-300 text-[#2563EB]"
            />
            Show deactivated products
          </label>
        )}
      </div>

      {/* Product List */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading products...
        </div>
      ) : products.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No products found"
          description="Try adjusting your search or filter criteria, or add a new stationery product."
        />
      ) : (
        <>
          {/* Mobile Cards (< md) */}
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
                    <div className="w-14 h-14 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden">
                      {img ? (
                        <img src={img} alt={p.name} className="w-full h-full object-cover" />
                      ) : (
                        <ImageIcon className="w-5 h-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 leading-snug">{p.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {p.product_code} · {p.category_name}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                        {getStockBadge(p)}
                        <span className="text-sm font-bold text-[#172554]">
                          {formatCurrency(p.selling_price, curr)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <span className="text-slate-500">
                        Cost: {formatCurrency(p.purchase_price, curr)}
                      </span>
                      <div className="flex items-center gap-1.5">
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
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-3.5 px-4">Product</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4">Code / Barcode</th>
                    {isAdmin && <th className="py-3.5 px-4 text-right">Purchase</th>}
                    <th className="py-3.5 px-4 text-right">Selling Price</th>
                    <th className="py-3.5 px-4">Stock</th>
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
                            <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden">
                              {img ? (
                                <img src={img} alt={p.name} className="w-full h-full object-cover" />
                              ) : (
                                <ImageIcon className="w-4 h-4 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate max-w-[260px]">{p.name}</p>
                              <p className="text-xs text-slate-500">
                                {p.brand ? `${p.brand} · ` : ''}Unit: {p.unit}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">{p.category_name}</td>
                        <td className="py-3 px-4">
                          <span className="font-mono text-xs font-semibold text-[#172554]">
                            {p.product_code}
                          </span>
                          {p.barcode && (
                            <p className="font-mono text-[11px] text-slate-400">{p.barcode}</p>
                          )}
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-right text-slate-600">
                            {formatCurrency(p.purchase_price, curr)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right font-bold text-[#172554]">
                          {formatCurrency(p.selling_price, curr)}
                        </td>
                        <td className="py-3 px-4">{getStockBadge(p)}</td>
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
                                title="Delete unused product"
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
          title={editingProduct ? 'Edit Product' : 'Add New Stationery Product'}
          subtitle="Required fields ensure accurate inventory and billing."
          size="lg"
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="e.g., Classmate Spiral Register 200 Pages"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Category *
                </label>
                <select
                  value={formCategoryId}
                  onChange={(e) => setFormCategoryId(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">Select category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Unit of Measurement *
                </label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Purchase Price ({curr}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Selling Price ({curr}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              {!editingProduct && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Initial Stock Quantity *
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={initialStock}
                    onChange={(e) => setInitialStock(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Min. Stock Alert Quantity
                </label>
                <input
                  type="number"
                  min="0"
                  value={minStockAlert}
                  onChange={(e) => setMinStockAlert(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Code (auto-generated if blank)
                </label>
                <input
                  type="text"
                  value={productCode}
                  onChange={(e) => setProductCode(e.target.value)}
                  placeholder="e.g., AQ-NB-010"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Barcode</label>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Scan or enter barcode"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Brand</label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g., Classmate, Camlin, Reynolds"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Image
                </label>
                <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
                  <Upload className="w-4 h-4 text-[#2563EB]" />
                  <span className="truncate">
                    {imageFile ? imageFile.name : 'Upload JPG / PNG / WEBP'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional product notes or specifications..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
