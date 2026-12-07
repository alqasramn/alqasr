import React, { useCallback, useEffect, useState } from 'react';
import { Activity, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { ActivityLog } from '../types';

export function ActivityLogsPage() {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionType, setActionType] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/activity', {
        params: {
          search: search || undefined,
          actionType: actionType !== 'ALL' ? actionType : undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          page,
          limit: 25,
        },
      });
      setLogs(res.data.logs);
      setTotalPages(res.data.totalPages || 1);
      setTotal(res.data.total || 0);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load activity logs'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search, actionType, fromDate, toDate, page]);

  useEffect(() => {
    const t = setTimeout(() => load(false), 200);
    return () => clearTimeout(t);
  }, [load]);

  useAutoSync(['activity'], () => load(true));

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#172554]">Activity Audit Logs</h2>
        <p className="text-xs sm:text-sm text-slate-500">
          Immutable log of logins, product edits, stock updates, daily counts, staff changes, and settings updates.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search description or username..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={actionType}
          onChange={(e) => {
            setPage(1);
            setActionType(e.target.value);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="ALL">All Actions</option>
          <option value="LOGIN">Logins</option>
          <option value="STOCK_IN">Stock In</option>
          <option value="STOCK_OUT">Stock Out</option>
          <option value="STOCK_ADJUSTMENT">Stock Adjustments</option>
          <option value="DAILY_COUNT_DRAFT">Daily Count Drafts</option>
          <option value="DAILY_COUNT_SUBMITTED">Daily Counts Submitted</option>
          <option value="DAILY_COUNT_REOPENED">Daily Counts Reopened</option>
          <option value="PRODUCT_CREATED">Product Created</option>
          <option value="PRODUCT_UPDATED">Product Updated</option>
          <option value="STAFF_CREATED">Staff Created</option>
          <option value="SETTINGS_UPDATED">Settings Updated</option>
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => {
            setPage(1);
            setFromDate(e.target.value);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => {
            setPage(1);
            setToDate(e.target.value);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
        />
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
        <div className="space-y-3">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
            {logs.map((l) => (
              <div
                key={l.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusBadge variant="info">{l.action_type}</StatusBadge>
                    <span className="text-xs font-mono text-slate-500">
                      @{l.username || 'system'} ({l.user_role || 'SYSTEM'})
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-slate-800 mt-1">
                    {l.description}
                  </p>
                </div>
                <span className="text-xs text-slate-400 shrink-0">{formatDateTime(l.created_at)}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>
              Page {page} of {totalPages} ({total} total entries)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-50"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-50"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
