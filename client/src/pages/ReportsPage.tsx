import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, FileText } from 'lucide-react';
import toast from 'react-hot-toast';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDate, formatDateTime } from '../lib/format';
import { NeededItem, Product, StaffAccount } from '../types';

type ReportTab = 'stock-status' | 'needed' | 'movements' | 'damaged-missing' | 'daily-counts';

export function ReportsPage() {
  const { user, shopSettings } = useAuth();
  const curr = shopSettings?.currency_symbol || '₹';

  const [tab, setTab] = useState<ReportTab>('stock-status');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [productId, setProductId] = useState('');
  const [userId, setUserId] = useState('');
  const [countDate, setCountDate] = useState('');
  const [loading, setLoading] = useState(true);

  const [products, setProducts] = useState<Product[]>([]);
  const [staffList, setStaffList] = useState<StaffAccount[]>([]);

  const [stockStatusData, setStockStatusData] = useState<{
    valuation: Record<string, number>;
    products: Array<Product & { stock_value: number; stock_status: string }>;
  } | null>(null);

  const [neededData, setNeededData] = useState<{
    items: NeededItem[];
    summary: Record<string, number>;
  } | null>(null);

  const [movementsData, setMovementsData] = useState<
    Array<{
      id: number;
      product_name: string;
      unit: string;
      previous_quantity: number;
      quantity_changed: number;
      new_quantity: number;
      movement_type: string;
      reason: string;
      supplier_name?: string;
      user_name: string;
      created_at: string;
    }>
  >([]);

  const [damagedData, setDamagedData] = useState<
    Array<{
      id: number;
      product_name: string;
      unit: string;
      quantity_changed: number;
      estimated_value: number;
      reason: string;
      notes?: string;
      reported_by: string;
      created_at: string;
    }>
  >([]);

  const [dailyCountsData, setDailyCountsData] = useState<
    Array<{
      count_date: string;
      status: string;
      counted_by_name: string;
      product_name: string;
      unit: string;
      system_quantity: number;
      counted_quantity: number | null;
      difference: number;
    }>
  >([]);

  useEffect(() => {
    api
      .get('/products', { params: { includeInactive: 'true' } })
      .then((res) => setProducts(res.data.products))
      .catch(() => {});
    api
      .get('/users/staff')
      .then((res) => setStaffList(res.data.staff))
      .catch(() => {});
  }, []);

  const loadTab = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const movParams = {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        productId: productId || undefined,
        userId: userId || undefined,
      };
      if (tab === 'stock-status') {
        const res = await api.get('/reports/stock-status');
        setStockStatusData(res.data);
      } else if (tab === 'needed') {
        const res = await api.get('/reports/needed');
        setNeededData(res.data);
      } else if (tab === 'movements') {
        const res = await api.get('/reports/movements', { params: movParams });
        setMovementsData(res.data.movements);
      } else if (tab === 'damaged-missing') {
        const res = await api.get('/reports/damaged-missing', { params: movParams });
        setDamagedData(res.data.items);
      } else {
        const res = await api.get('/reports/daily-counts', {
          params: { countDate: countDate || undefined },
        });
        setDailyCountsData(res.data.items);
      }
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load report'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [tab, fromDate, toDate, productId, userId, countDate]);

  useEffect(() => {
    loadTab(false);
  }, [loadTab]);

  useAutoSync(['products', 'movements', 'counts'], () => loadTab(true));

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    try {
      const qs = new URLSearchParams({ type: tab, format });
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);
      if (productId) qs.set('productId', productId);
      if (userId) qs.set('userId', userId);
      if (countDate) qs.set('countDate', countDate);
      await downloadAuthenticatedFile(`/reports/export?${qs.toString()}`, `al-qasr-${tab}.${format}`);
      toast.success(`Exported ${tab} (${format.toUpperCase()})`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Export failed'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Stock Reports &amp; Exports</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Valuation, needed items, movements, damaged/missing stock, and daily count differences.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#172554] hover:bg-navy-800 text-white text-xs font-semibold"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'stock-status', label: 'Stock Status & Valuation' },
            { id: 'needed', label: 'Needed List' },
            { id: 'movements', label: 'Stock Movements' },
            { id: 'damaged-missing', label: 'Damaged & Missing' },
            { id: 'daily-counts', label: 'Daily Count Differences' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as ReportTab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === t.id ? 'bg-[#172554] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(tab === 'movements' || tab === 'damaged-missing') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
            >
              <option value="">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
            >
              <option value="">All Users</option>
              <option value={user?.id}>Owner ({user?.name})</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
            />
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
            />
          </div>
        )}

        {tab === 'daily-counts' && (
          <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
            <span className="text-xs font-semibold text-slate-600">Filter by Count Date:</span>
            <input
              type="date"
              value={countDate}
              onChange={(e) => setCountDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
            />
            {countDate && (
              <button
                type="button"
                onClick={() => setCountDate('')}
                className="text-xs text-[#2563EB] font-semibold"
              >
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading report...
        </div>
      ) : tab === 'stock-status' && stockStatusData ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              title="Total Stock Value"
              value={formatCurrency(stockStatusData.valuation.total_stock_value, curr)}
              icon={BarChart3}
              tone="blue"
            />
            <StatCard
              title="Total Units"
              value={Number(stockStatusData.valuation.total_units || 0).toLocaleString()}
              icon={BarChart3}
              tone="navy"
            />
            <StatCard
              title="Low Stock"
              value={stockStatusData.valuation.low_stock_count}
              icon={BarChart3}
              tone="amber"
            />
            <StatCard
              title="Out of Stock"
              value={stockStatusData.valuation.out_of_stock_count}
              icon={BarChart3}
              tone="red"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4 text-right">Stock</th>
                    <th className="py-3 px-4 text-right">Min</th>
                    <th className="py-3 px-4 text-right">Required</th>
                    <th className="py-3 px-4 text-right">Price</th>
                    <th className="py-3 px-4 text-right">Stock Value</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockStatusData.products.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">
                        {p.name} <span className="text-slate-400 text-xs">({p.unit})</span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold">{p.stock_quantity}</td>
                      <td className="py-2.5 px-4 text-right">{p.min_stock_alert}</td>
                      <td className="py-2.5 px-4 text-right">{p.required_stock}</td>
                      <td className="py-2.5 px-4 text-right">{formatCurrency(p.selling_price, curr)}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">
                        {formatCurrency(p.stock_value, curr)}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusBadge
                          variant={
                            p.stock_status === 'OUT_OF_STOCK'
                              ? 'danger'
                              : p.stock_status === 'LOW_STOCK'
                                ? 'warning'
                                : 'success'
                          }
                        >
                          {p.stock_status.replace('_', ' ')}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'needed' && neededData ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex justify-between items-center text-sm font-bold text-[#172554]">
            <span>{neededData.summary.totalItems} item(s) to buy</span>
            <span>Est. Cost: {formatCurrency(neededData.summary.grandTotalCost, curr)}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4 text-right">Current</th>
                  <th className="py-3 px-4 text-right">Required</th>
                  <th className="py-3 px-4 text-right">Qty to Buy</th>
                  <th className="py-3 px-4 text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {neededData.items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-2.5 px-4 font-semibold">{it.name}</td>
                    <td className="py-2.5 px-4 text-right">{it.stock_quantity}</td>
                    <td className="py-2.5 px-4 text-right">{it.required_stock}</td>
                    <td className="py-2.5 px-4 text-right font-bold text-[#2563EB]">
                      {it.quantity_to_buy} {it.unit}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold">
                      {formatCurrency(it.estimated_cost, curr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'movements' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <th className="py-3 px-4">Date &amp; Time</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Change</th>
                  <th className="py-3 px-4 text-right">After</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4">User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movementsData.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 text-slate-500">{formatDateTime(m.created_at)}</td>
                    <td className="py-2.5 px-4 font-semibold">{m.product_name}</td>
                    <td className="py-2.5 px-4">{m.movement_type}</td>
                    <td
                      className={`py-2.5 px-4 text-right font-bold ${
                        m.quantity_changed >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {m.quantity_changed >= 0 ? `+${m.quantity_changed}` : m.quantity_changed}
                    </td>
                    <td className="py-2.5 px-4 text-right">{m.new_quantity}</td>
                    <td className="py-2.5 px-4">{m.reason}</td>
                    <td className="py-2.5 px-4">{m.user_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'damaged-missing' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <th className="py-3 px-4">Date &amp; Time</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4 text-right">Change</th>
                  <th className="py-3 px-4 text-right">Est. Value</th>
                  <th className="py-3 px-4">Reported By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {damagedData.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No damaged or missing stock adjustments in this range.
                    </td>
                  </tr>
                ) : (
                  damagedData.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2.5 px-4 text-slate-500">{formatDateTime(d.created_at)}</td>
                      <td className="py-2.5 px-4 font-semibold">{d.product_name}</td>
                      <td className="py-2.5 px-4">
                        <StatusBadge variant="danger">{d.reason}</StatusBadge>
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-[#DC2626]">
                        {d.quantity_changed}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold">
                        {formatCurrency(d.estimated_value, curr)}
                      </td>
                      <td className="py-2.5 px-4">{d.reported_by}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4 text-right">System</th>
                  <th className="py-3 px-4 text-right">Counted</th>
                  <th className="py-3 px-4 text-right">Difference</th>
                  <th className="py-3 px-4">Counted By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dailyCountsData.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No daily count records found.
                    </td>
                  </tr>
                ) : (
                  dailyCountsData.map((c, idx) => (
                    <tr key={`${c.count_date}-${idx}`}>
                      <td className="py-2.5 px-4">{formatDate(c.count_date)}</td>
                      <td className="py-2.5 px-4 font-semibold">{c.product_name}</td>
                      <td className="py-2.5 px-4 text-right">{c.system_quantity}</td>
                      <td className="py-2.5 px-4 text-right">
                        {c.counted_quantity === null ? '—' : c.counted_quantity}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {c.difference === 0 ? (
                          <StatusBadge variant="success">0</StatusBadge>
                        ) : c.difference < 0 ? (
                          <StatusBadge variant="danger">{c.difference}</StatusBadge>
                        ) : (
                          <StatusBadge variant="info">+{c.difference}</StatusBadge>
                        )}
                      </td>
                      <td className="py-2.5 px-4">{c.counted_by_name}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
