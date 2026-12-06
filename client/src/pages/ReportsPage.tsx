import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, FileText, Plus, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import toast from 'react-hot-toast';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDate } from '../lib/format';

type ReportTab = 'sales' | 'inventory' | 'financial';

export function ReportsPage() {
  const { shopSettings } = useAuth();
  const curr = shopSettings?.currency_symbol || '₹';

  const [tab, setTab] = useState<ReportTab>('sales');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);

  const [salesReport, setSalesReport] = useState<{
    totals: Record<string, number>;
    trend: Array<{ period_label: string; transactions: number; revenue: number }>;
    byProduct: Array<{ product_name: string; product_code: string; net_quantity: number; gross_sales: number }>;
    bySalesman: Array<{ salesman_name: string; transactions: number; revenue: number }>;
    byPaymentMethod: Array<{ payment_method: string; transactions: number; revenue: number }>;
  } | null>(null);

  const [invReport, setInvReport] = useState<{
    valuation: Record<string, number>;
    products: Array<{
      id: number;
      name: string;
      product_code: string;
      category_name: string;
      stock_quantity: number;
      min_stock_alert: number;
      stock_cost_value: number;
      stock_retail_value: number;
      stock_status: string;
    }>;
    damagedAndMissing: Array<{
      id: number;
      product_name: string;
      quantity_changed: number;
      reason: string;
      reported_by: string;
      created_at: string;
    }>;
  } | null>(null);

  const [finReport, setFinReport] = useState<{
    financial: Record<string, number>;
    expenses: Array<{
      id: number;
      title: string;
      category: string;
      amount: number;
      expense_date: string;
      created_by_name: string;
    }>;
  } | null>(null);

  // New expense state
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('Rent & Utilities');
  const [expAmount, setExpAmount] = useState('');

  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        period,
      };
      if (tab === 'sales') {
        const res = await api.get('/reports/sales', { params });
        setSalesReport(res.data);
      } else if (tab === 'inventory') {
        const res = await api.get('/reports/inventory');
        setInvReport(res.data);
      } else {
        const res = await api.get('/reports/financial', { params });
        setFinReport(res.data);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load report'));
    } finally {
      setLoading(false);
    }
  }, [tab, fromDate, toDate, period]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    try {
      const qs = new URLSearchParams({ type: tab, format });
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);
      await downloadAuthenticatedFile(`/reports/export?${qs.toString()}`, `al-qasr-${tab}-report.${format}`);
      toast.success(`Exported ${tab} report (${format.toUpperCase()})`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Export failed'));
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expTitle.trim() || !expAmount) return;
    try {
      await api.post('/reports/expenses', {
        title: expTitle.trim(),
        category: expCategory,
        amount: Number(expAmount),
      });
      toast.success('Expense recorded');
      setExpTitle('');
      setExpAmount('');
      loadTab();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to record expense'));
    }
  };

  const handleDeleteExpense = async (id: number) => {
    try {
      await api.delete(`/reports/expenses/${id}`);
      toast.success('Expense removed');
      loadTab();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete expense'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Reports &amp; Business Analytics</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Sales performance, inventory valuation, FIFO cost of goods sold, and net profit estimation.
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

      {/* Tabs & Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-slate-100 p-1 self-start">
          {(['sales', 'inventory', 'financial'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-semibold capitalize ${
                tab === t ? 'bg-[#172554] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {tab !== 'inventory' && (
          <div className="flex flex-wrap items-center gap-2">
            {tab === 'sales' && (
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as 'daily' | 'weekly' | 'monthly')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            )}
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
            />
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Calculating real-time database report...
        </div>
      ) : tab === 'sales' && salesReport ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              title="Total Revenue"
              value={formatCurrency(salesReport.totals.total_revenue, curr)}
              icon={BarChart3}
              tone="blue"
            />
            <StatCard
              title="Transactions"
              value={salesReport.totals.total_transactions}
              icon={BarChart3}
              tone="navy"
            />
            <StatCard
              title="Discounts Given"
              value={formatCurrency(salesReport.totals.total_discounts, curr)}
              icon={BarChart3}
              tone="amber"
            />
            <StatCard
              title="Tax Collected"
              value={formatCurrency(salesReport.totals.total_tax, curr)}
              icon={BarChart3}
              tone="slate"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
            <h3 className="text-sm font-bold text-[#172554] mb-4 capitalize">{period} Sales Revenue</h3>
            <div className="h-64 w-full">
              {salesReport.trend.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-400">
                  No sales in selected date range.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={salesReport.trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="period_label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: number) => formatCurrency(v, curr)} />
                    <Bar dataKey="revenue" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
              <h3 className="text-sm font-bold text-[#172554] mb-3">Salesman-wise Breakdown</h3>
              <div className="space-y-2">
                {salesReport.bySalesman.map((s) => (
                  <div key={s.salesman_name} className="flex justify-between text-xs sm:text-sm py-2 border-b border-slate-100">
                    <span className="font-medium text-slate-800">
                      {s.salesman_name} ({s.transactions} bills)
                    </span>
                    <span className="font-bold text-[#172554]">{formatCurrency(s.revenue, curr)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
              <h3 className="text-sm font-bold text-[#172554] mb-3">Payment Method Breakdown</h3>
              <div className="space-y-2">
                {salesReport.byPaymentMethod.map((pm) => (
                  <div key={pm.payment_method} className="flex justify-between text-xs sm:text-sm py-2 border-b border-slate-100">
                    <span className="font-medium text-slate-800">
                      {pm.payment_method} ({pm.transactions} bills)
                    </span>
                    <span className="font-bold text-[#16A34A]">{formatCurrency(pm.revenue, curr)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : tab === 'inventory' && invReport ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              title="Cost Valuation"
              value={formatCurrency(invReport.valuation.total_cost_valuation, curr)}
              icon={BarChart3}
              tone="slate"
            />
            <StatCard
              title="Retail Valuation"
              value={formatCurrency(invReport.valuation.total_retail_valuation, curr)}
              icon={BarChart3}
              tone="blue"
            />
            <StatCard
              title="Low Stock Items"
              value={invReport.valuation.low_stock_count}
              icon={BarChart3}
              tone="amber"
            />
            <StatCard
              title="Out of Stock Items"
              value={invReport.valuation.out_of_stock_count}
              icon={BarChart3}
              tone="red"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-[#172554]">Product-wise Stock Status &amp; Valuation</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-xs">
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Stock</th>
                    <th className="py-3 px-4 text-right">Cost Value</th>
                    <th className="py-3 px-4 text-right">Retail Value</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invReport.products.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{p.name}</td>
                      <td className="py-2.5 px-4 text-slate-500">{p.category_name}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{p.stock_quantity}</td>
                      <td className="py-2.5 px-4 text-right">{formatCurrency(p.stock_cost_value, curr)}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{formatCurrency(p.stock_retail_value, curr)}</td>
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

          {invReport.damagedAndMissing.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <h3 className="text-sm font-bold text-[#DC2626] mb-3">Damaged / Missing Stock Reports</h3>
              <div className="space-y-2">
                {invReport.damagedAndMissing.map((d) => (
                  <div key={d.id} className="flex justify-between text-xs border-b border-slate-100 pb-2">
                    <span>
                      <strong>{d.product_name}</strong> ({d.reason}) · by {d.reported_by}
                    </span>
                    <span className="font-bold text-[#DC2626]">{d.quantity_changed}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : tab === 'financial' && finReport ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              title="Total Sales Revenue"
              value={formatCurrency(finReport.financial.totalSalesRevenue, curr)}
              subtitle={`Returns: -${formatCurrency(finReport.financial.returns, curr)}`}
              icon={BarChart3}
              tone="blue"
            />
            <StatCard
              title="Cost of Goods Sold (FIFO)"
              value={formatCurrency(finReport.financial.costOfGoodsSold, curr)}
              subtitle="Accounts for changing purchase costs"
              icon={BarChart3}
              tone="slate"
            />
            <StatCard
              title="Gross Profit"
              value={formatCurrency(finReport.financial.grossProfit, curr)}
              subtitle="Net Revenue minus Tax & COGS"
              icon={BarChart3}
              tone="green"
            />
            <StatCard
              title="Estimated Net Profit"
              value={formatCurrency(finReport.financial.netProfitEstimation, curr)}
              subtitle={`After ${formatCurrency(finReport.financial.expenses, curr)} expenses`}
              icon={BarChart3}
              tone={finReport.financial.netProfitEstimation >= 0 ? 'navy' : 'red'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-2.5 text-sm">
              <h3 className="text-base font-bold text-[#172554] mb-2">Profit &amp; Loss Breakdown</h3>
              {[
                ['Gross Sales (before discount)', finReport.financial.grossSales],
                ['Discounts Given', -finReport.financial.discounts],
                ['Tax Collected', finReport.financial.taxCollected],
                ['Total Sales Revenue', finReport.financial.totalSalesRevenue],
                ['Sales Returns / Refunds', -finReport.financial.returns],
                ['Net Revenue', finReport.financial.netRevenue],
                ['Cost of Goods Sold (COGS)', -finReport.financial.costOfGoodsSold],
                ['Gross Profit', finReport.financial.grossProfit],
                ['Operating Expenses', -finReport.financial.expenses],
                ['Estimated Net Profit', finReport.financial.netProfitEstimation],
              ].map(([label, val], idx) => (
                <div
                  key={String(label)}
                  className={`flex justify-between py-1.5 border-b border-slate-100 ${
                    idx === 7 || idx === 9 ? 'font-bold text-[#172554] text-base pt-2' : 'text-slate-700'
                  }`}
                >
                  <span>{label}</span>
                  <span>{formatCurrency(Number(val), curr)}</span>
                </div>
              ))}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
              <h3 className="text-base font-bold text-[#172554]">Shop Operating Expenses</h3>
              <form onSubmit={handleAddExpense} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder="Expense (e.g., Shop Rent)"
                  className="px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm"
                />
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Amount"
                  className="px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#2563EB] text-white text-xs sm:text-sm font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  Add Expense
                </button>
              </form>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {finReport.expenses.length === 0 ? (
                  <p className="text-xs text-slate-500">No expenses logged for this period.</p>
                ) : (
                  finReport.expenses.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between text-xs border-b border-slate-100 pb-2"
                    >
                      <div>
                        <p className="font-semibold text-slate-800">{ex.title}</p>
                        <p className="text-slate-400">{formatDate(ex.expense_date)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {formatCurrency(ex.amount, curr)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(ex.id)}
                          className="p-1 text-slate-400 hover:text-[#DC2626]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
