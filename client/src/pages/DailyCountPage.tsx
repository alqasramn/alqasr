import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  History,
  LockOpen,
  Save,
  Search,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import { DailyCountItem, DailyCountSummary } from '../types';

export function DailyCountPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [tab, setTab] = useState<'today' | 'history'>('today');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [countDate, setCountDate] = useState('');
  const [todayCount, setTodayCount] = useState<DailyCountSummary | null>(null);
  const [items, setItems] = useState<DailyCountItem[]>([]);
  const [canEdit, setCanEdit] = useState(true);
  const [search, setSearch] = useState('');

  // History
  const [history, setHistory] = useState<DailyCountSummary[]>([]);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailCount, setDetailCount] = useState<DailyCountSummary | null>(null);
  const [detailItems, setDetailItems] = useState<
    Array<DailyCountItem & { product_name: string; unit: string }>
  >([]);

  const loadToday = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/daily-counts/today');
      setCountDate(res.data.countDate);
      setTodayCount(res.data.count);
      setCanEdit(Boolean(res.data.canEdit));
      const serverItems = res.data.items as DailyCountItem[];
      if (!silent || res.data.count?.status === 'SUBMITTED') {
        setItems(serverItems);
      } else {
        setItems((prev) => {
          const localMap = new Map(prev.map((p) => [p.product_id, p.counted_quantity]));
          return serverItems.map((si) => {
            const localCounted = localMap.has(si.product_id)
              ? localMap.get(si.product_id)!
              : si.counted_quantity;
            const counted = localCounted !== undefined ? localCounted : si.counted_quantity;
            return {
              ...si,
              counted_quantity: counted,
              difference: counted !== null ? counted - si.system_quantity : 0,
            };
          });
        });
      }
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load daily count'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/daily-counts');
      setHistory(res.data.counts);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load count history'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'today') loadToday(false);
    else loadHistory(false);
  }, [tab, loadToday, loadHistory]);

  useAutoSync(['counts', 'products', 'movements'], () => {
    if (tab === 'today') loadToday(true);
    else loadHistory(true);
  });

  const handleQtyChange = (productId: number, raw: string) => {
    const val = raw === '' ? null : Math.max(0, Math.floor(Number(raw)));
    setItems((prev) =>
      prev.map((it) => {
        if (it.product_id !== productId) return it;
        return {
          ...it,
          counted_quantity: val,
          difference: val !== null ? val - it.system_quantity : 0,
        };
      })
    );
  };

  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      await api.post('/daily-counts/today/draft', {
        items: items.map((i) => ({
          productId: i.product_id,
          countedQuantity: i.counted_quantity,
        })),
      });
      toast.success('Daily count draft saved');
      await loadToday();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save draft'));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitCount = async () => {
    const missing = items.filter((i) => i.counted_quantity === null);
    if (missing.length > 0) {
      toast.error(`Please enter counted quantities for all ${missing.length} remaining product(s)`);
      return;
    }
    if (
      !window.confirm(
        'Submit today’s physical count? Any products with differences will update stock and record ADJUSTMENT movements.'
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      const res = await api.post('/daily-counts/today/submit', {
        items: items.map((i) => ({
          productId: i.product_id,
          countedQuantity: i.counted_quantity!,
        })),
      });
      toast.success(`Daily count submitted (${res.data.differencesCount} stock adjustment(s) applied)`);
      await loadToday();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to submit daily count'));
    } finally {
      setSaving(false);
    }
  };

  const handleReopen = async (countId: number) => {
    if (!window.confirm('Reopen this submitted count back to DRAFT?')) return;
    try {
      await api.post(`/daily-counts/${countId}/reopen`);
      toast.success('Daily count reopened as DRAFT');
      if (tab === 'today') loadToday();
      else loadHistory();
      setDetailModalOpen(false);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to reopen count'));
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await api.get(`/daily-counts/${id}`);
      setDetailCount(res.data.count);
      setDetailItems(res.data.items);
      setDetailModalOpen(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load count details'));
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => i.product_name.toLowerCase().includes(q));
  }, [items, search]);

  const diffCount = items.filter((i) => i.counted_quantity !== null && i.difference !== 0).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Daily Physical Stock Count</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Server-assigned count date. Enter counted quantities to spot shortages or extras immediately.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs self-start">
          <button
            type="button"
            onClick={() => setTab('today')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              tab === 'today' ? 'bg-[#172554] text-white' : 'text-slate-600'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Today&apos;s Count</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold ${
              tab === 'history' ? 'bg-[#172554] text-white' : 'text-slate-600'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Count History</span>
          </button>
        </div>
      </div>

      {tab === 'today' ? (
        loading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Loading today&apos;s stock count...
          </div>
        ) : (
          <div className="space-y-4">
            {/* Count Status Bar */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <span className="text-xs text-slate-500 block">Count Date (Server)</span>
                  <span className="text-sm font-bold text-[#172554]">{formatDate(countDate)}</span>
                </div>
                <StatusBadge
                  variant={todayCount?.status === 'SUBMITTED' ? 'success' : 'warning'}
                >
                  {todayCount?.status || 'NOT STARTED'}
                </StatusBadge>
                {todayCount?.counted_by_name && (
                  <span className="text-xs text-slate-500">
                    By: <strong>{todayCount.counted_by_name}</strong>
                  </span>
                )}
                <span className="text-xs text-slate-500">
                  Differences: <strong className="text-[#172554]">{diffCount}</strong>
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {canEdit && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveDraft}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700"
                    >
                      <Save className="w-4 h-4" />
                      Save Draft
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSubmitCount}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Submit Count
                    </button>
                  </>
                )}
                {isAdmin && todayCount?.status === 'SUBMITTED' && (
                  <button
                    type="button"
                    onClick={() => handleReopen(todayCount.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs sm:text-sm font-semibold"
                  >
                    <LockOpen className="w-4 h-4" />
                    Reopen Count
                  </button>
                )}
              </div>
            </div>

            {!canEdit && todayCount?.status !== 'SUBMITTED' && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
                Another user started today&apos;s draft count. Only they or the Admin can edit and submit it.
              </div>
            )}

            {/* Search */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter products in count..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            {/* Mobile Cards */}
            <div className="space-y-3 md:hidden">
              {filteredItems.map((it) => (
                <div key={it.product_id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2.5">
                  <div className="flex justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900">{it.product_name}</p>
                    <span className="text-xs text-slate-500 shrink-0">
                      Sys: <strong>{it.system_quantity}</strong> {it.unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <input
                      type="number"
                      min="0"
                      disabled={!canEdit}
                      value={it.counted_quantity === null ? '' : it.counted_quantity}
                      onChange={(e) => handleQtyChange(it.product_id, e.target.value)}
                      placeholder="Counted qty"
                      className="w-32 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-100"
                    />
                    {it.counted_quantity === null ? (
                      <StatusBadge variant="neutral">Pending</StatusBadge>
                    ) : it.difference === 0 ? (
                      <StatusBadge variant="success">Match (0)</StatusBadge>
                    ) : it.difference < 0 ? (
                      <StatusBadge variant="danger">Short {it.difference}</StatusBadge>
                    ) : (
                      <StatusBadge variant="info">Extra +{it.difference}</StatusBadge>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                      <th className="py-3.5 px-4">Product Name</th>
                      <th className="py-3.5 px-4">Unit</th>
                      <th className="py-3.5 px-4 text-right">System Stock</th>
                      <th className="py-3.5 px-4 text-right">Counted Qty</th>
                      <th className="py-3.5 px-4 text-right">Difference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItems.map((it) => (
                      <tr key={it.product_id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-semibold text-slate-900">{it.product_name}</td>
                        <td className="py-3 px-4 text-slate-600">{it.unit}</td>
                        <td className="py-3 px-4 text-right font-medium text-slate-700">
                          {it.system_quantity}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <input
                            type="number"
                            min="0"
                            disabled={!canEdit}
                            value={it.counted_quantity === null ? '' : it.counted_quantity}
                            onChange={(e) => handleQtyChange(it.product_id, e.target.value)}
                            placeholder="—"
                            className="w-28 px-3 py-1.5 rounded-lg border border-slate-300 text-sm text-right bg-white disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-3 px-4 text-right">
                          {it.counted_quantity === null ? (
                            <StatusBadge variant="neutral">Pending</StatusBadge>
                          ) : it.difference === 0 ? (
                            <StatusBadge variant="success">0 (Match)</StatusBadge>
                          ) : it.difference < 0 ? (
                            <StatusBadge variant="danger">Short ({it.difference})</StatusBadge>
                          ) : (
                            <StatusBadge variant="info">Extra (+{it.difference})</StatusBadge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      ) : loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading count history...
        </div>
      ) : history.length === 0 ? (
        <EmptyState
          icon={History}
          title="No daily counts recorded yet"
          description="Submitted and draft daily physical stock counts will appear here."
        />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
          {history.map((c) => (
            <div
              key={c.id}
              onClick={() => openDetail(c.id)}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer"
            >
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-[#172554]">{formatDate(c.count_date)}</span>
                  <StatusBadge variant={c.status === 'SUBMITTED' ? 'success' : 'warning'}>
                    {c.status}
                  </StatusBadge>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Counted by {c.counted_by_name} · {c.products_counted || 0} product(s) counted ·{' '}
                  <strong>{c.differences_count || 0}</strong> with difference
                </p>
              </div>
              <span className="text-xs text-slate-400">
                {c.submitted_at ? `Submitted ${formatDateTime(c.submitted_at)}` : 'In draft'}
              </span>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        title={`Daily Count · ${detailCount ? formatDate(detailCount.count_date) : ''}`}
        subtitle={detailCount ? `Counted by ${detailCount.counted_by_name} · ${detailCount.status}` : ''}
        size="xl"
      >
        <div className="space-y-4">
          {isAdmin && detailCount?.status === 'SUBMITTED' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleReopen(detailCount.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-semibold"
              >
                <LockOpen className="w-3.5 h-3.5" />
                Reopen Count
              </button>
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <th className="py-2.5 px-3">Product</th>
                  <th className="py-2.5 px-3 text-right">System</th>
                  <th className="py-2.5 px-3 text-right">Counted</th>
                  <th className="py-2.5 px-3 text-right">Difference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detailItems.map((it) => (
                  <tr key={it.product_id}>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{it.product_name}</td>
                    <td className="py-2.5 px-3 text-right">{it.system_quantity}</td>
                    <td className="py-2.5 px-3 text-right">
                      {it.counted_quantity === null ? '—' : it.counted_quantity}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {it.difference === 0 ? (
                        <StatusBadge variant="success">0</StatusBadge>
                      ) : it.difference < 0 ? (
                        <StatusBadge variant="danger">{it.difference}</StatusBadge>
                      ) : (
                        <StatusBadge variant="info">+{it.difference}</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </div>
  );
}
