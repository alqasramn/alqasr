import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  Boxes,
  History,
  Package,
  Receipt,
  TrendingUp,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';

interface SalesmanDashboardData {
  summary: {
    availableProducts: number;
    alertProductsCount: number;
    todaySalesAmount: number;
    todayBillsCount: number;
  };
  lowStockNotifications: Array<{
    id: number;
    type: string;
    title: string;
    message: string;
    severity: string;
    created_at: string;
  }>;
  recentActivities: Array<{
    id: number;
    action_type: string;
    description: string;
    created_at: string;
  }>;
  recentSales: Array<{
    id: number;
    invoice_number: string;
    customer_name: string;
    total_amount: number;
    payment_method: string;
    status: string;
    created_at: string;
  }>;
}

export function SalesmanDashboardPage() {
  const { user, shopSettings } = useAuth();
  const curr = shopSettings?.currency_symbol || '₹';
  const [data, setData] = useState<SalesmanDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await api.get('/dashboard/salesman');
        if (active) setData(res.data);
      } catch (err) {
        toast.error(getApiErrorMessage(err, 'Failed to load dashboard'));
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
      <div className="space-y-4 animate-pulse">
        <div className="h-24 bg-white rounded-xl border border-slate-200" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 bg-white rounded-xl border border-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      {/* Quick Operations Hero */}
      <div className="bg-[#172554] text-white rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
        <div>
          <p className="text-xs uppercase tracking-wider text-blue-200 font-semibold">
            AL QASR Counter Operations
          </p>
          <h2 className="text-xl sm:text-2xl font-bold mt-1">Welcome, {user?.name}</h2>
          <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
            Fast access to billing, stock updates, and daily shift metrics.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto">
          <Link
            to="/pos"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <Receipt className="w-4 h-4" />
            <span>Open POS Billing</span>
          </Link>
          <Link
            to="/inventory"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-semibold transition-colors"
          >
            <Boxes className="w-4 h-4" />
            <span>Update Stock</span>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          title="My Today's Sales"
          value={formatCurrency(data.summary.todaySalesAmount, curr)}
          subtitle="Completed by you today"
          icon={TrendingUp}
          tone="blue"
        />
        <StatCard
          title="Bills Generated Today"
          value={data.summary.todayBillsCount}
          subtitle="POS invoices issued"
          icon={Receipt}
          tone="green"
        />
        <StatCard
          title="Products In Stock"
          value={data.summary.availableProducts}
          subtitle="Active sellable items"
          icon={Package}
          tone="navy"
        />
        <StatCard
          title="Low / Out Stock Alerts"
          value={data.summary.alertProductsCount}
          subtitle="Check before promising bulk orders"
          icon={AlertTriangle}
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Low Stock Notifications */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#F59E0B]" />
              <h3 className="text-base font-bold text-[#172554]">Low-Stock Notifications</h3>
            </div>
            <Link to="/notifications" className="text-xs font-semibold text-[#2563EB] hover:underline">
              View All
            </Link>
          </div>
          {data.lowStockNotifications.length === 0 ? (
            <p className="text-sm text-emerald-700 bg-emerald-50 p-3 rounded-lg">
              No unresolved low-stock alerts right now.
            </p>
          ) : (
            <div className="space-y-2.5">
              {data.lowStockNotifications.map((n) => (
                <div
                  key={n.id}
                  className="p-3 rounded-lg border border-slate-100 bg-slate-50/70 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">{n.title}</span>
                    <StatusBadge variant={n.type === 'OUT_OF_STOCK' ? 'danger' : 'warning'}>
                      {n.type === 'OUT_OF_STOCK' ? 'Out' : 'Low'}
                    </StatusBadge>
                  </div>
                  <p className="text-xs text-slate-600">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* My Recent Bills */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#2563EB]" />
              <h3 className="text-base font-bold text-[#172554]">My Recent Bills</h3>
            </div>
            <Link to="/my-sales" className="text-xs font-semibold text-[#2563EB] hover:underline">
              Sales History
            </Link>
          </div>
          {data.recentSales.length === 0 ? (
            <p className="text-sm text-slate-500">You have not generated any bills yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recentSales.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-100"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#172554] truncate">{s.invoice_number}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {s.customer_name || 'Walk-in'} · {s.payment_method}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold text-slate-900">
                      {formatCurrency(s.total_amount, curr)}
                    </p>
                    <p className="text-[10px] text-slate-400">{formatDateTime(s.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Personal Activities */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-[#172554]" />
              <h3 className="text-base font-bold text-[#172554]">My Recent Activity</h3>
            </div>
            <Link to="/stock-movements" className="text-xs font-semibold text-[#2563EB] hover:underline">
              Stock Log
            </Link>
          </div>
          {data.recentActivities.length === 0 ? (
            <p className="text-sm text-slate-500">No personal activities logged yet.</p>
          ) : (
            <div className="space-y-3">
              {data.recentActivities.map((act) => (
                <div key={act.id} className="border-l-2 border-[#2563EB]/30 pl-3 py-0.5">
                  <p className="text-xs font-medium text-slate-800">{act.description}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{formatDateTime(act.created_at)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
