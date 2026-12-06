import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  DollarSign,
  Package,
  PackageX,
  Receipt,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import toast from 'react-hot-toast';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';

interface DashboardData {
  summary: {
    totalProducts: number;
    totalStockUnits: number;
    todaySalesAmount: number;
    todayTransactions: number;
    todayGrossProfit: number;
    lowStockCount: number;
    outOfStockCount: number;
    inventoryPurchaseValue: number;
    inventorySellingValue: number;
    estimatedInventoryGrossProfit: number;
    activeSalesmen: number;
  };
  charts: {
    daily: Array<{ label: string; revenue: number; transactions: number }>;
    weekly: Array<{ label: string; revenue: number; transactions: number }>;
    monthly: Array<{ label: string; revenue: number; transactions: number }>;
    bestSelling: Array<{
      product_id: number;
      product_name: string;
      product_code: string;
      units_sold: number;
      total_revenue: number;
    }>;
  };
  lowStockOverview: Array<{
    id: number;
    name: string;
    product_code: string;
    stock_quantity: number;
    min_stock_alert: number;
    unit: string;
    category_name: string;
  }>;
  recentStockMovements: Array<{
    id: number;
    product_name: string;
    product_code: string;
    quantity_changed: number;
    new_quantity: number;
    movement_type: string;
    reason: string;
    user_name: string;
    user_role: string;
    created_at: string;
  }>;
  recentActivities: Array<{
    id: number;
    username: string;
    user_role: string;
    action_type: string;
    description: string;
    created_at: string;
  }>;
}

export function AdminDashboardPage() {
  const { shopSettings } = useAuth();
  const navigate = useNavigate();
  const curr = shopSettings?.currency_symbol || '₹';

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [chartPeriod, setChartPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await api.get('/dashboard/admin');
        if (active) setData(res.data);
      } catch (err) {
        toast.error(getApiErrorMessage(err, 'Failed to load dashboard metrics'));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-28 bg-white rounded-xl border border-slate-200" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-80 bg-white rounded-xl border border-slate-200" />
          <div className="h-80 bg-white rounded-xl border border-slate-200" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white rounded-xl border border-red-200 p-6 text-center text-red-600">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }

  const { summary, charts } = data;
  const activeChartData = charts[chartPeriod] || [];

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <StatCard
          title="Today's Sales"
          value={formatCurrency(summary.todaySalesAmount, curr)}
          subtitle={`${summary.todayTransactions} bill(s) today`}
          icon={DollarSign}
          tone="blue"
          onClick={() => navigate('/reports')}
        />
        <StatCard
          title="Today's Transactions"
          value={summary.todayTransactions}
          subtitle={`Today gross profit: ${formatCurrency(summary.todayGrossProfit, curr)}`}
          icon={Receipt}
          tone="green"
          onClick={() => navigate('/pos')}
        />
        <StatCard
          title="Registered Products"
          value={summary.totalProducts}
          subtitle={`${summary.totalStockUnits.toLocaleString()} total stock units`}
          icon={Package}
          tone="navy"
          onClick={() => navigate('/products')}
        />
        <StatCard
          title="Low-Stock Alerts"
          value={summary.lowStockCount}
          subtitle="Items at or below alert level"
          icon={AlertTriangle}
          tone="amber"
          onClick={() => navigate('/inventory?filter=low')}
        />
        <StatCard
          title="Out-of-Stock Items"
          value={summary.outOfStockCount}
          subtitle="Immediate restock required"
          icon={PackageX}
          tone="red"
          onClick={() => navigate('/inventory?filter=out')}
        />
        <StatCard
          title="Available Stock Units"
          value={summary.totalStockUnits.toLocaleString()}
          subtitle="Across active products"
          icon={Boxes}
          tone="slate"
          onClick={() => navigate('/inventory')}
        />
        <StatCard
          title="Inventory Cost Value"
          value={formatCurrency(summary.inventoryPurchaseValue, curr)}
          subtitle="At purchase cost"
          icon={Wallet}
          tone="slate"
        />
        <StatCard
          title="Inventory Retail Value"
          value={formatCurrency(summary.inventorySellingValue, curr)}
          subtitle="At selling price"
          icon={TrendingUp}
          tone="blue"
        />
        <StatCard
          title="Est. Gross Profit (Stock)"
          value={formatCurrency(summary.estimatedInventoryGrossProfit, curr)}
          subtitle="Selling minus purchase value"
          icon={TrendingUp}
          tone="green"
        />
        <StatCard
          title="Active Salesmen"
          value={summary.activeSalesmen}
          subtitle="Authorized counter accounts"
          icon={Users}
          tone="navy"
          onClick={() => navigate('/salesmen')}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Sales Trend Chart */}
        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200/80 p-4 sm:p-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-bold text-[#172554]">Sales Revenue Overview</h2>
              <p className="text-xs text-slate-500">Real-time revenue trend from completed invoices</p>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-1 self-start">
              {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setChartPeriod(p)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors ${
                    chartPeriod === p
                      ? 'bg-[#172554] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 sm:h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activeChartData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="alQasrRev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(value: number) => [formatCurrency(value, curr), 'Revenue']}
                  contentStyle={{ borderRadius: '0.75rem', borderColor: '#CBD5E1', fontSize: '12px' }}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#alQasrRev)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Best-Selling Products */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-6 shadow-sm flex flex-col">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#172554]">Best-Selling Products</h2>
            <p className="text-xs text-slate-500">Top stationery items by units sold</p>
          </div>

          {charts.bestSelling.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400 text-center py-12">
              No sales recorded yet. Completed POS sales will rank top products here.
            </div>
          ) : (
            <div className="h-64 sm:h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={charts.bestSelling}
                  layout="vertical"
                  margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis
                    dataKey="product_name"
                    type="category"
                    width={110}
                    tick={{ fontSize: 11, fill: '#334155' }}
                    tickFormatter={(v: string) => (v.length > 15 ? `${v.slice(0, 15)}…` : v)}
                  />
                  <Tooltip
                    formatter={(value: number) => [`${value} units`, 'Sold']}
                    contentStyle={{ borderRadius: '0.75rem', borderColor: '#CBD5E1', fontSize: '12px' }}
                  />
                  <Bar dataKey="units_sold" fill="#172554" radius={[0, 6, 6, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Operational Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Low Stock Overview */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#172554]">Low &amp; Out-of-Stock</h2>
              <p className="text-xs text-slate-500">Products needing replenishment</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/inventory')}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Manage Stock
            </button>
          </div>

          {data.lowStockOverview.length === 0 ? (
            <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">
              All active products are above minimum stock levels.
            </p>
          ) : (
            <div className="space-y-2.5">
              {data.lowStockOverview.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-100 bg-slate-50/60"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {item.product_code} · Min: {item.min_stock_alert}
                    </p>
                  </div>
                  <StatusBadge variant={item.stock_quantity === 0 ? 'danger' : 'warning'}>
                    {item.stock_quantity} {item.unit}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Stock Movements */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#172554]">Recent Stock Movements</h2>
              <p className="text-xs text-slate-500">Latest inventory changes</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/stock-movements')}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              View All
            </button>
          </div>

          {data.recentStockMovements.length === 0 ? (
            <p className="text-sm text-slate-500">No stock movements recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recentStockMovements.map((mv) => {
                const isUp = mv.quantity_changed >= 0;
                return (
                  <div
                    key={mv.id}
                    className="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-slate-100"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`mt-0.5 p-1.5 rounded-md shrink-0 ${
                          isUp ? 'bg-emerald-50 text-[#16A34A]' : 'bg-red-50 text-[#DC2626]'
                        }`}
                      >
                        {isUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{mv.product_name}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {mv.movement_type} · {mv.user_name} ({mv.user_role})
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`text-xs font-bold ${isUp ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}
                      >
                        {isUp ? `+${mv.quantity_changed}` : mv.quantity_changed}
                      </span>
                      <p className="text-[10px] text-slate-400">Bal: {mv.new_quantity}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Activity Feed */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2563EB]" />
              <h2 className="text-base font-bold text-[#172554]">Recent Shop Activity</h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/activity-logs')}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Audit Log
            </button>
          </div>

          <div className="space-y-3">
            {data.recentActivities.map((act) => (
              <div key={act.id} className="border-l-2 border-[#2563EB]/30 pl-3 py-0.5">
                <p className="text-xs font-medium text-slate-800 leading-snug">{act.description}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  @{act.username || 'system'} ({act.user_role || 'SYSTEM'}) · {formatDateTime(act.created_at)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
