import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Edit3, KeyRound, Plus, Power, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { SalesmanAccount } from '../types';

interface SalesmanPerformance {
  salesman: SalesmanAccount;
  recentSales: Array<{
    id: number;
    invoice_number: string;
    customer_name: string;
    total_amount: number;
    payment_method: string;
    created_at: string;
  }>;
  stockUpdates: Array<{
    id: number;
    product_name: string;
    quantity_changed: number;
    movement_type: string;
    reason: string;
    created_at: string;
  }>;
  activities: Array<{
    id: number;
    action_type: string;
    description: string;
    created_at: string;
  }>;
}

export function SalesmenPage() {
  const { shopSettings } = useAuth();
  const curr = shopSettings?.currency_symbol || '₹';

  const [salesmen, setSalesmen] = useState<SalesmanAccount[]>([]);
  const [loading, setLoading] = useState(true);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editing, setEditing] = useState<SalesmanAccount | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<SalesmanAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [perfModalOpen, setPerfModalOpen] = useState(false);
  const [perfData, setPerfData] = useState<SalesmanPerformance | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/users/salesmen');
      setSalesmen(res.data.salesmen);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load salesmen'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setUsername('');
    setPassword('');
    setEmail('');
    setPhone('');
    setCreateModalOpen(true);
  };

  const openEdit = (s: SalesmanAccount) => {
    setEditing(s);
    setName(s.name);
    setUsername(s.username);
    setEmail(s.email || '');
    setPhone(s.phone || '');
    setCreateModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/users/salesmen/${editing.id}`, {
          name: name.trim(),
          email: email.trim() || null,
          phone: phone.trim() || null,
        });
        toast.success('Salesman updated');
      } else {
        await api.post('/users/salesmen', {
          name: name.trim(),
          username: username.trim(),
          password,
          email: email.trim() || null,
          phone: phone.trim() || null,
        });
        toast.success('Salesman account created');
      }
      setCreateModalOpen(false);
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save salesman account'));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (s: SalesmanAccount) => {
    try {
      await api.patch(`/users/salesmen/${s.id}/status`, { isActive: !s.is_active });
      toast.success(s.is_active ? 'Salesman deactivated' : 'Salesman activated');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to change account status'));
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.post(`/users/salesmen/${resetTarget.id}/reset-password`, { newPassword });
      toast.success(`Password reset for @${resetTarget.username}`);
      setResetModalOpen(false);
      setNewPassword('');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to reset password'));
    }
  };

  const openPerformance = async (s: SalesmanAccount) => {
    try {
      const res = await api.get(`/users/salesmen/${s.id}/performance`);
      setPerfData(res.data);
      setPerfModalOpen(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load performance details'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Salesman Accounts &amp; Performance</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Create counter staff credentials, control access status, and audit daily sales &amp; stock activity.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold shadow-sm"
        >
          <Plus className="w-4 h-4" />
          <span>Create Salesman</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading salesman accounts...
        </div>
      ) : salesmen.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No salesman accounts yet"
          description="Create a salesman account so counter staff can log in and bill customers."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {salesmen.map((s) => (
            <div
              key={s.id}
              className={`bg-white rounded-xl border p-5 shadow-sm flex flex-col justify-between gap-4 ${
                s.is_active ? 'border-slate-200' : 'border-slate-200 opacity-70'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#172554] truncate">{s.name}</h3>
                    <p className="text-xs font-mono text-slate-500">@{s.username}</p>
                  </div>
                  <StatusBadge variant={s.is_active ? 'success' : 'danger'}>
                    {s.is_active ? 'Active' : 'Deactivated'}
                  </StatusBadge>
                </div>

                {(s.phone || s.email) && (
                  <p className="text-xs text-slate-500 mt-2 truncate">
                    {[s.phone, s.email].filter(Boolean).join(' · ')}
                  </p>
                )}

                <div className="grid grid-cols-3 gap-2 mt-4 bg-slate-50 rounded-xl p-3 border border-slate-100 text-center">
                  <div>
                    <p className="text-[11px] text-slate-500">Today</p>
                    <p className="text-xs font-bold text-[#172554]">
                      {formatCurrency(s.today_sales_amount, curr)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Total Bills</p>
                    <p className="text-xs font-bold text-slate-900">{s.total_transactions}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Stock Updates</p>
                    <p className="text-xs font-bold text-slate-900">{s.stock_updates_count}</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => openPerformance(s)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Performance</span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(s)}
                    title="Edit details"
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetTarget(s);
                      setNewPassword('');
                      setResetModalOpen(true);
                    }}
                    title="Reset password"
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                  >
                    <KeyRound className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStatus(s)}
                    title={s.is_active ? 'Deactivate' : 'Activate'}
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                  >
                    <Power className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Salesman Modal */}
      <Modal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={editing ? `Edit Salesman @${editing.username}` : 'Create Salesman Account'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          {!editing && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Username *</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g., salesman2"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Initial Password * (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#2563EB] text-white text-sm font-semibold"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
        title={`Reset Password · @${resetTarget?.username || ''}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              New Password * (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
            >
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-lg bg-[#172554] text-white text-sm font-semibold">
              Update Password
            </button>
          </div>
        </form>
      </Modal>

      {/* Performance & Activity Modal */}
      <Modal
        open={perfModalOpen}
        onClose={() => setPerfModalOpen(false)}
        title={`Salesman Performance · ${perfData?.salesman.name || ''}`}
        subtitle={`@${perfData?.salesman.username || ''} · Last login: ${formatDateTime(perfData?.salesman.last_login_at)}`}
        size="xl"
      >
        {perfData && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-xl p-4">
                <h4 className="text-sm font-bold text-[#172554] mb-3">Recent Sales</h4>
                {perfData.recentSales.length === 0 ? (
                  <p className="text-xs text-slate-500">No sales recorded.</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {perfData.recentSales.map((s) => (
                      <div key={s.id} className="flex justify-between text-xs border-b border-slate-100 pb-1.5">
                        <div>
                          <p className="font-semibold text-slate-900">{s.invoice_number}</p>
                          <p className="text-slate-400">{formatDateTime(s.created_at)}</p>
                        </div>
                        <span className="font-bold text-[#172554]">
                          {formatCurrency(s.total_amount, curr)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-xl p-4">
                <h4 className="text-sm font-bold text-[#172554] mb-3">Recent Stock Updates</h4>
                {perfData.stockUpdates.length === 0 ? (
                  <p className="text-xs text-slate-500">No stock updates recorded.</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {perfData.stockUpdates.map((m) => (
                      <div key={m.id} className="flex justify-between text-xs border-b border-slate-100 pb-1.5">
                        <div className="min-w-0 pr-2">
                          <p className="font-semibold text-slate-900 truncate">{m.product_name}</p>
                          <p className="text-slate-400 truncate">{m.reason}</p>
                        </div>
                        <span
                          className={`font-bold shrink-0 ${
                            m.quantity_changed >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {m.quantity_changed >= 0 ? `+${m.quantity_changed}` : m.quantity_changed}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-4">
              <h4 className="text-sm font-bold text-[#172554] mb-3">Activity Audit History</h4>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {perfData.activities.map((a) => (
                  <div key={a.id} className="text-xs border-l-2 border-[#2563EB]/40 pl-3 py-0.5">
                    <p className="font-medium text-slate-800">{a.description}</p>
                    <p className="text-[11px] text-slate-400">{formatDateTime(a.created_at)}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
