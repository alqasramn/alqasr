import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownCircle,
  ArrowDownRight,
  ArrowUpCircle,
  ArrowUpRight,
  Boxes,
  ClipboardCheck,
  Package,
  PackageX,
  ShoppingCart,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { NeededItem } from '../types';

interface AdminDashboardData {
  summary: {
    totalProducts: number;
    totalStockUnits: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalStockValue: number;
    todayInUnits: number;
    todayInCount: number;
    todayOutUnits: number;
    todayOutCount: number;
    todayAdjustUnits: number;
    todayAdjustCount: number;
    neededItemsCount: number;
    neededEstimatedCost: number;
    todayCountStatus: 'DONE' | 'PENDING';
    todayCountDetail?: {
      status: string;
      counted_by_name: string;
      submitted_at?: string | null;
    } | null;
  };
  neededPreview: NeededItem[];
  recentStockMovements: Array<{
    id: number;
    product_name: string;
    unit: string;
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

  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/dashboard/admin');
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

  useAutoSync(['products', 'movements', 'counts', 'activity', 'settings'], () => load(true));

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="h-28 bg-white rounded-xl border border-slate-200" />
        ))}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white rounded-xl border border-red-200 p-6 text-center text-red-600">
        Unable to load dashboard data.
      </div>
    );
  }

  const { summary } = data;

  return (
    <div className="space-y-6">
      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          title="Active Products"
          value={summary.totalProducts}
          subtitle={`${summary.totalStockUnits.toLocaleString()} total stock units`}
          icon={Package}
          tone="navy"
          onClick={() => navigate('/products')}
        />
        <StatCard
          title="Total Stock Units"
          value={summary.totalStockUnits.toLocaleString()}
          subtitle={`Stock value: ${formatCurrency(summary.totalStockValue, curr)}`}
          icon={Boxes}
          tone="blue"
          onClick={() => navigate('/stock-update')}
        />
        <StatCard
          title="Total Stock Value"
          value={formatCurrency(summary.totalStockValue, curr)}
          subtitle="Current stock × selling price"
          icon={Wallet}
          tone="green"
          onClick={() => navigate('/reports')}
        />
        <StatCard
          title="Today's Daily Count"
          value={summary.todayCountStatus === 'DONE' ? 'Done' : 'Pending'}
          subtitle={
            summary.todayCountDetail
              ? `${summary.todayCountDetail.status} by ${summary.todayCountDetail.counted_by_name}`
              : 'Not started yet today'
          }
          icon={ClipboardCheck}
          tone={summary.todayCountStatus === 'DONE' ? 'green' : 'amber'}
          onClick={() => navigate('/daily-count')}
        />
        <StatCard
          title="Low-Stock Items"
          value={summary.lowStockCount}
          subtitle="At or below minimum level"
          icon={AlertTriangle}
          tone="amber"
          onClick={() => navigate('/products?filter=low')}
        />
        <StatCard
          title="Out-of-Stock Items"
          value={summary.outOfStockCount}
          subtitle="Zero units remaining"
          icon={PackageX}
          tone="red"
          onClick={() => navigate('/products?filter=out')}
        />
        <StatCard
          title="Needed List Summary"
          value={`${summary.neededItemsCount} items`}
          subtitle={`Est. buy cost: ${formatCurrency(summary.neededEstimatedCost, curr)}`}
          icon={ShoppingCart}
          tone="blue"
          onClick={() => navigate('/needed-list')}
        />
        <StatCard
          title="Today's Stock Updates"
          value={`+${summary.todayInUnits} / -${summary.todayOutUnits}`}
          subtitle={`In: ${summary.todayInCount} · Out: ${summary.todayOutCount} · Adj: ${summary.todayAdjustCount}`}
          icon={SlidersHorizontal}
          tone="slate"
          onClick={() => navigate('/stock-movements')}
        />
      </div>

      {/* Today's In / Out / Adjust Breakdown Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-emerald-200/80 p-4 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-medium text-slate-500">Today&apos;s Stock In</p>
            <p className="text-xl font-bold text-[#16A34A] mt-0.5">+{summary.todayInUnits} units</p>
            <p className="text-xs text-slate-400">{summary.todayInCount} transaction(s)</p>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-50 text-[#16A34A]">
            <ArrowUpCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-red-200/80 p-4 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-medium text-slate-500">Today&apos;s Stock Out</p>
            <p className="text-xl font-bold text-[#DC2626] mt-0.5">-{summary.todayOutUnits} units</p>
            <p className="text-xs text-slate-400">{summary.todayOutCount} transaction(s)</p>
          </div>
          <div className="p-2.5 rounded-lg bg-red-50 text-[#DC2626]">
            <ArrowDownCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-amber-200/80 p-4 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-medium text-slate-500">Today&apos;s Adjustments</p>
            <p className="text-xl font-bold text-amber-600 mt-0.5">{summary.todayAdjustUnits} units</p>
            <p className="text-xs text-slate-400">{summary.todayAdjustCount} adjustment(s)</p>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-50 text-[#F59E0B]">
            <SlidersHorizontal className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Operational Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Needed List Preview */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#172554]">Urgent Needed List</h2>
              <p className="text-xs text-slate-500">What to buy &amp; how much</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/needed-list')}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Full List
            </button>
          </div>

          {data.neededPreview.length === 0 ? (
            <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">
              All active products are above minimum stock levels.
            </p>
          ) : (
            <div className="space-y-2.5">
              {data.neededPreview.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-100 bg-slate-50/60"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500">
                      Stock: {item.stock_quantity} / Req: {item.required_stock} {item.unit}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <StatusBadge variant={item.stock_quantity === 0 ? 'danger' : 'warning'}>
                      Buy {item.quantity_to_buy} {item.unit}
                    </StatusBadge>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {formatCurrency(item.estimated_cost, curr)}
                    </p>
                  </div>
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
              <p className="text-xs text-slate-500">Latest In, Out &amp; Adjustments</p>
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
                        {isUp ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{mv.product_name}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {mv.movement_type} · {mv.user_name} ({mv.user_role})
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`text-xs font-bold ${isUp ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                        {isUp ? `+${mv.quantity_changed}` : mv.quantity_changed}
                      </span>
                      <p className="text-[10px] text-slate-400">Now: {mv.new_quantity}</p>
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

          {data.recentActivities.length === 0 ? (
            <p className="text-sm text-slate-500">No activity logs recorded yet.</p>
          ) : (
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
          )}
        </div>
      </div>
    </div>
  );
}
