import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { api, getApiErrorMessage } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { ActivityLog } from '../types';

export function ActivityLogsPage() {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionType, setActionType] = useState('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/activity', {
        params: {
          search: search || undefined,
          actionType: actionType !== 'ALL' ? actionType : undefined,
        },
      });
      setLogs(res.data.logs);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load activity logs'));
    } finally {
      setLoading(false);
    }
  }, [search, actionType]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#172554]">Immutable Activity Audit Log</h2>
        <p className="text-xs sm:text-sm text-slate-500">
          Tamper-resistant chronological log of logins, product edits, stock updates, sales, and returns.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search description or username..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={actionType}
          onChange={(e) => setActionType(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="ALL">All Actions</option>
          <option value="LOGIN">Logins</option>
          <option value="SALE_CREATED">Sales</option>
          <option value="RETURN_PROCESSED">Returns</option>
          <option value="STOCK_IN">Stock In</option>
          <option value="STOCK_OUT">Stock Out</option>
          <option value="STOCK_ADJUSTMENT">Stock Adjustments</option>
          <option value="PRODUCT_CREATED">Product Created</option>
          <option value="PRODUCT_UPDATED">Product Updated</option>
          <option value="SALESMAN_CREATED">Salesman Created</option>
        </select>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading audit logs...
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No activity logs found"
          description="System actions will be recorded here automatically."
        />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
          {logs.map((l) => (
            <div key={l.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge variant="info">{l.action_type}</StatusBadge>
                  <span className="text-xs font-mono text-slate-500">
                    @{l.username || 'system'} ({l.user_role || 'SYSTEM'})
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-medium text-slate-800 mt-1">{l.description}</p>
              </div>
              <span className="text-xs text-slate-400 shrink-0">{formatDateTime(l.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
