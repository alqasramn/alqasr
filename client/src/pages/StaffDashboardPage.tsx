import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Boxes,
  ClipboardCheck,
  ShoppingCart,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatDateTime } from '../lib/format';

interface StaffDashboardData {
  summary: {
    myUpdatesToday: number;
    myInToday: number;
    myOutToday: number;
    myAdjustToday: number;
    lowStockCount: number;
    todayCountStatus: 'DONE' | 'PENDING';
    todayCountRawStatus?: string | null;
  };
  lowStockItems: Array<{
    id: number;
    name: string;
    unit: string;
    stock_quantity: number;
    min_stock_alert: number;
    required_stock: number;
  }>;
  recentMovements: Array<{
    id: number;
    product_name: string;
    unit: string;
    previous_quantity: number;
    quantity_changed: number;
    new_quantity: number;
    movement_type: string;
    reason: string;
    created_at: string;
  }>;
}

export function StaffDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<StaffDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/dashboard/staff');
      setData(res.data);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load dashboard'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useAutoSync(['products', 'movements', 'counts', 'notifications'], () => load(true));

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 bg-white rounded-xl border border-slate-200" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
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
      <div className="bg-[#172554] text-white rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div>
          <p className="text-xs uppercase tracking-wider text-blue-200 font-semibold">
            AL QASR Staff Stock Portal
          </p>
          <h2 className="text-xl sm:text-2xl font-bold mt-1">Welcome, {user?.name}</h2>
          <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
            Record Stock In / Out / Adjustments, complete today&apos;s physical count, and check the Needed List.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 w-full lg:w-auto">
          <Link
            to="/stock-update"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-semibold shadow-sm"
          >
            <Boxes className="w-4 h-4" />
            <span>Update Stock</span>
          </Link>
          <Link
            to="/daily-count"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-semibold"
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Daily Count</span>
          </Link>
          <Link
            to="/needed-list"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-semibold"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>Needed List</span>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <StatCard
          title="My Updates Today"
          value={data.summary.myUpdatesToday}
          subtitle={`In: ${data.summary.myInToday} · Out: ${data.summary.myOutToday} · Adj: ${data.summary.myAdjustToday}`}
          icon={ArrowLeftRight}
          tone="blue"
        />
        <StatCard
          title="Low-Stock Items"
          value={data.summary.lowStockCount}
          subtitle="Needs replenishment"
          icon={AlertTriangle}
          tone="amber"
        />
        <StatCard
          title="Today's Stock Count"
          value={data.summary.todayCountStatus === 'DONE' ? 'Done' : 'Pending'}
          subtitle={
            data.summary.todayCountRawStatus === 'DRAFT'
              ? 'Draft saved — finish & submit'
              : data.summary.todayCountStatus === 'DONE'
                ? 'Submitted for today'
                : 'Not started yet today'
          }
          icon={ClipboardCheck}
          tone={data.summary.todayCountStatus === 'DONE' ? 'green' : 'amber'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Low Stock Items */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-[#172554]">Low &amp; Out-of-Stock Items</h3>
            <Link to="/needed-list" className="text-xs font-semibold text-[#2563EB] hover:underline">
              Open Needed List
            </Link>
          </div>
          {data.lowStockItems.length === 0 ? (
            <p className="text-sm text-emerald-700 bg-emerald-50 p-3 rounded-lg">
              All products are above minimum stock levels.
            </p>
          ) : (
            <div className="space-y-2.5">
              {data.lowStockItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 p-3 rounded-lg border border-slate-100 bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500">
                      Min: {item.min_stock_alert} · Target: {item.required_stock} {item.unit}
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

        {/* My Recent Movements */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-[#172554]">My Recent Stock Updates</h3>
            <Link to="/stock-movements" className="text-xs font-semibold text-[#2563EB] hover:underline">
              My Stock History
            </Link>
          </div>
          {data.recentMovements.length === 0 ? (
            <p className="text-sm text-slate-500">You have not recorded any stock updates yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recentMovements.map((m) => {
                const isUp = m.quantity_changed >= 0;
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-100"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1.5 rounded-md shrink-0 ${
                          isUp ? 'bg-emerald-50 text-[#16A34A]' : 'bg-red-50 text-[#DC2626]'
                        }`}
                      >
                        {isUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{m.product_name}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {m.movement_type} · {m.reason}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-xs font-bold ${isUp ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                        {isUp ? `+${m.quantity_changed}` : m.quantity_changed}
                      </p>
                      <p className="text-[10px] text-slate-400">{formatDateTime(m.created_at)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
