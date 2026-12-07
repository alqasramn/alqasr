import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  ShoppingCart,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { NeededItem } from '../types';

export function NeededListPage() {
  const { shopSettings } = useAuth();
  const curr = shopSettings?.currency_symbol || '₹';

  const [items, setItems] = useState<NeededItem[]>([]);
  const [summary, setSummary] = useState({
    totalItems: 0,
    outOfStockItems: 0,
    totalQuantityToBuy: 0,
    grandTotalCost: 0,
  });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/needed-list', {
        params: { search: search || undefined },
      });
      setItems(res.data.items);
      setSummary(res.data.summary);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load Needed List'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => load(false), 200);
    return () => clearTimeout(t);
  }, [load]);

  useAutoSync(['products', 'movements', 'counts'], () => load(true));

  const handleExport = async (format: 'pdf' | 'xlsx') => {
    try {
      const qs = new URLSearchParams({ format });
      if (search.trim()) qs.set('search', search.trim());
      await downloadAuthenticatedFile(
        `/needed-list/export?${qs.toString()}`,
        `al-qasr-needed-list.${format}`
      );
      toast.success(`Downloaded Needed List (${format.toUpperCase()})`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export Needed List'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Needed List (What to Buy)</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Active products at or below minimum stock, sorted by urgency. Take this list directly to your supplier.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
          >
            <Printer className="w-4 h-4" />
            Print
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#172554] hover:bg-navy-800 text-white text-xs font-semibold"
          >
            <FileText className="w-4 h-4" />
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Download Excel
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print-only mb-4 border-b pb-2">
        <h1 className="text-xl font-bold text-[#172554]">
          {shopSettings?.shop_name || 'AL QASR'} – Supplier Purchase Needed List
        </h1>
        <p className="text-xs text-slate-600">
          Printed: {new Date().toLocaleString()} · Items: {summary.totalItems} · Total Buy Qty:{' '}
          {summary.totalQuantityToBuy} · Grand Est. Cost: {formatCurrency(summary.grandTotalCost, curr)}
        </p>
      </div>

      {/* Summary Banner */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs text-slate-500">Items Needed</p>
          <p className="text-xl font-bold text-[#172554] mt-0.5">{summary.totalItems}</p>
        </div>
        <div className="bg-white rounded-xl border border-red-200 p-4 shadow-xs">
          <p className="text-xs text-slate-500">Out of Stock (Urgent)</p>
          <p className="text-xl font-bold text-[#DC2626] mt-0.5">{summary.outOfStockItems}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs text-slate-500">Total Qty to Buy</p>
          <p className="text-xl font-bold text-[#2563EB] mt-0.5">{summary.totalQuantityToBuy}</p>
        </div>
        <div className="bg-[#172554] text-white rounded-xl p-4 shadow-xs">
          <p className="text-xs text-blue-200">Grand Est. Cost</p>
          <p className="text-xl font-bold mt-0.5">{formatCurrency(summary.grandTotalCost, curr)}</p>
        </div>
      </div>

      {/* Search */}
      <div className="no-print bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search needed products by name..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Calculating needed quantities...
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="Nothing needed right now"
          description="All active products are stocked above their minimum alert thresholds."
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {items.map((it) => (
              <div key={it.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900">{it.name}</p>
                  <StatusBadge variant={it.stock_quantity === 0 ? 'danger' : 'warning'}>
                    {it.stock_quantity === 0 ? 'Out' : 'Low'}
                  </StatusBadge>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs text-slate-600 pt-1">
                  <div>
                    Curr: <strong>{it.stock_quantity}</strong>
                  </div>
                  <div>
                    Min: <strong>{it.min_stock_alert}</strong>
                  </div>
                  <div>
                    Req: <strong>{it.required_stock}</strong>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                  <span className="font-bold text-[#2563EB]">
                    Buy: {it.quantity_to_buy} {it.unit}
                  </span>
                  <span className="font-bold text-[#172554]">
                    Est: {formatCurrency(it.estimated_cost, curr)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop / Print Table */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                    <th className="py-3.5 px-4">Urgency</th>
                    <th className="py-3.5 px-4">Product Name</th>
                    <th className="py-3.5 px-4 text-right">Current</th>
                    <th className="py-3.5 px-4 text-right">Min</th>
                    <th className="py-3.5 px-4 text-right">Required</th>
                    <th className="py-3.5 px-4 text-right">Qty to Buy</th>
                    <th className="py-3.5 px-4 text-right">Price ({curr})</th>
                    <th className="py-3.5 px-4 text-right">Est. Cost ({curr})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it) => (
                    <tr key={it.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <StatusBadge variant={it.stock_quantity === 0 ? 'danger' : 'warning'}>
                          {it.stock_quantity === 0 ? 'OUT OF STOCK' : 'LOW STOCK'}
                        </StatusBadge>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {it.name} <span className="text-xs text-slate-400">({it.unit})</span>
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-700">
                        {it.stock_quantity}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500">{it.min_stock_alert}</td>
                      <td className="py-3 px-4 text-right text-slate-700">{it.required_stock}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-[#2563EB]">
                        {it.quantity_to_buy} {it.unit}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-600">
                        {formatCurrency(it.selling_price, curr)}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-[#172554]">
                        {formatCurrency(it.estimated_cost, curr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-bold text-[#172554]">
                    <td colSpan={5} className="py-3.5 px-4 text-right">
                      Grand Total ({summary.totalItems} items)
                    </td>
                    <td className="py-3.5 px-4 text-right">{summary.totalQuantityToBuy}</td>
                    <td />
                    <td className="py-3.5 px-4 text-right text-base">
                      {formatCurrency(summary.grandTotalCost, curr)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
