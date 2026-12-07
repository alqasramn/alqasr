import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Product, StaffAccount, StockMovement } from '../types';

export function StockMovementsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [staffList, setStaffList] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);

  const [productId, setProductId] = useState('');
  const [movementType, setMovementType] = useState('ALL');
  const [userId, setUserId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadLookups = useCallback(() => {
    api
      .get('/products', { params: { includeInactive: isAdmin ? 'true' : undefined } })
      .then((res) => setProducts(res.data.products))
      .catch(() => {});

    if (isAdmin) {
      api
        .get('/users/staff')
        .then((res) => setStaffList(res.data.staff))
        .catch(() => {});
    }
  }, [isAdmin]);

  useEffect(() => {
    loadLookups();
  }, [loadLookups]);

  useAutoSync(['products', 'users'], loadLookups);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/stock/movements', {
        params: {
          productId: productId || undefined,
          movementType: movementType !== 'ALL' ? movementType : undefined,
          userId: isAdmin && userId ? userId : undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        },
      });
      setMovements(res.data.movements);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load stock movements'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [productId, movementType, isAdmin, userId, fromDate, toDate]);

  useEffect(() => {
    load(false);
  }, [load]);

  useAutoSync(['movements', 'counts'], () => load(true));

  const badgeVariant = (type: StockMovement['movement_type']) => {
    if (type === 'STOCK_IN') return 'success';
    if (type === 'STOCK_OUT') return 'danger';
    return 'warning';
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#172554]">
          {isAdmin ? 'Stock Movements Ledger' : 'My Stock History'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500">
          {isAdmin
            ? 'Complete ledger of every Stock In, Stock Out, and Adjustment (including Daily Count updates).'
            : 'Permanent log of your own Stock In, Stock Out, and Adjustment updates.'}
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <select
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Products</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={movementType}
          onChange={(e) => setMovementType(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="ALL">All Types</option>
          <option value="STOCK_IN">Stock In</option>
          <option value="STOCK_OUT">Stock Out</option>
          <option value="ADJUSTMENT">Adjustment</option>
        </select>

        {isAdmin && (
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="">All Users</option>
            <option value={user?.id}>Owner ({user?.name})</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} (@{s.username})
              </option>
            ))}
          </select>
        )}

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          aria-label="From date"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          aria-label="To date"
        />
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading stock movements...
        </div>
      ) : movements.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="No stock movements found"
          description="Stock In, Stock Out, and Adjustment updates will appear here automatically."
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {movements.map((m) => (
              <div key={m.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900">{m.product_name}</p>
                  <StatusBadge variant={badgeVariant(m.movement_type)}>{m.movement_type}</StatusBadge>
                </div>
                <p className="text-xs text-slate-700">
                  {m.reason}
                  {m.supplier_name ? ` · Supplier: ${m.supplier_name}` : ''}
                </p>
                {m.notes && <p className="text-xs text-slate-500">{m.notes}</p>}
                <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                  <span className="text-slate-500">
                    {m.previous_quantity} → <strong>{m.new_quantity}</strong> (
                    <span className={m.quantity_changed >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                      {m.quantity_changed >= 0 ? `+${m.quantity_changed}` : m.quantity_changed}
                    </span>
                    )
                  </span>
                  <span className="text-slate-400">{formatDateTime(m.created_at)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                    <th className="py-3.5 px-4">Date &amp; Time</th>
                    <th className="py-3.5 px-4">Product</th>
                    <th className="py-3.5 px-4">Type</th>
                    <th className="py-3.5 px-4 text-right">Before</th>
                    <th className="py-3.5 px-4 text-right">Change</th>
                    <th className="py-3.5 px-4 text-right">After</th>
                    <th className="py-3.5 px-4">Reason / Supplier / Note</th>
                    <th className="py-3.5 px-4">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {movements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTime(m.created_at)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{m.product_name}</td>
                      <td className="py-3 px-4">
                        <StatusBadge variant={badgeVariant(m.movement_type)}>{m.movement_type}</StatusBadge>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-600">{m.previous_quantity}</td>
                      <td
                        className={`py-3 px-4 text-right font-bold ${
                          m.quantity_changed >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {m.quantity_changed >= 0 ? `+${m.quantity_changed}` : m.quantity_changed}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-[#172554]">{m.new_quantity}</td>
                      <td className="py-3 px-4 text-xs text-slate-700 max-w-[260px]">
                        <p className="font-medium">{m.reason}</p>
                        {m.supplier_name && (
                          <p className="text-slate-500">Supplier: {m.supplier_name}</p>
                        )}
                        {m.notes && <p className="text-slate-400 truncate">{m.notes}</p>}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {m.user_name} ({m.user_role})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
