import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Edit3, KeyRound, Plus, Power, Trash2, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import { StaffAccount } from '../types';

interface StaffActivityDetail {
  staff: StaffAccount;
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
  recentCounts: Array<{
    id: number;
    count_date: string;
    status: string;
    submitted_at: string | null;
  }>;
}

export function StaffPage() {
  const [staffList, setStaffList] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffAccount | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<StaffAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [activityData, setActivityData] = useState<StaffActivityDetail | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/users/staff');
      setStaffList(res.data.staff);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load staff accounts'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  useAutoSync(['users', 'movements', 'counts'], () => load(true));

  const openCreate = () => {
    setEditing(null);
    setName('');
    setUsername('');
    setPassword('');
    setEmail('');
    setPhone('');
    setCreateModalOpen(true);
  };

  const openEdit = (s: StaffAccount) => {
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
        await api.patch(`/users/staff/${editing.id}`, {
          name: name.trim(),
          username: username.trim(),
          email: email.trim() || null,
          phone: phone.trim() || null,
        });
        toast.success('Staff updated');
      } else {
        await api.post('/users/staff', {
          name: name.trim(),
          username: username.trim(),
          password,
          email: email.trim() || null,
          phone: phone.trim() || null,
        });
        toast.success('Staff account created');
      }
      setCreateModalOpen(false);
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save staff account'));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (s: StaffAccount) => {
    try {
      await api.patch(`/users/staff/${s.id}/status`, { isActive: !s.is_active });
      toast.success(s.is_active ? 'Staff deactivated' : 'Staff activated');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to change account status'));
    }
  };

  const handleDelete = async (s: StaffAccount) => {
    if (
      !window.confirm(
        `Delete staff "${s.name}" (@${s.username})? If they have recorded stock movements or daily counts, their account will be deactivated instead to preserve audit history.`
      )
    ) {
      return;
    }
    try {
      const res = await api.delete(`/users/staff/${s.id}`);
      toast.success(res.data.message || 'Staff removed');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete staff account'));
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.post(`/users/staff/${resetTarget.id}/reset-password`, { newPassword });
      toast.success(`Password reset for @${resetTarget.username}`);
      setResetModalOpen(false);
      setNewPassword('');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to reset password'));
    }
  };

  const openActivity = async (s: StaffAccount) => {
    try {
      const res = await api.get(`/users/staff/${s.id}/activity`);
      setActivityData(res.data);
      setActivityModalOpen(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load staff activity'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Staff Accounts &amp; Activity</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Create staff credentials, manage access, and inspect stock updates &amp; daily counts done.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold shadow-sm"
        >
          <Plus className="w-4 h-4" />
          <span>Create Staff</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading staff accounts...
        </div>
      ) : staffList.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No staff accounts yet"
          description="Create a staff account so team members can record stock updates and daily counts."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {staffList.map((s) => (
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
                    <p className="text-[11px] text-slate-500">Updates</p>
                    <p className="text-xs font-bold text-[#172554]">{s.stock_updates_count}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Today</p>
                    <p className="text-xs font-bold text-slate-900">{s.today_updates_count}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Counts Done</p>
                    <p className="text-xs font-bold text-[#16A34A]">{s.daily_counts_done}</p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  Last login: {formatDateTime(s.last_login_at)}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => openActivity(s)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Activity</span>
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
                  <button
                    type="button"
                    onClick={() => handleDelete(s)}
                    title="Delete staff"
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-red-50 hover:text-[#DC2626]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Staff Modal */}
      <Modal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={editing ? `Edit Staff @${editing.username}` : 'Create Staff Account'}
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

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Username *</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g., staff2"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
            />
          </div>

          {!editing && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Initial Password * (min 8 chars)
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

      {/* Staff Activity Modal */}
      <Modal
        open={activityModalOpen}
        onClose={() => setActivityModalOpen(false)}
        title={`Staff Activity · ${activityData?.staff.name || ''}`}
        subtitle={`@${activityData?.staff.username || ''} · Last login: ${formatDateTime(activityData?.staff.last_login_at)}`}
        size="xl"
      >
        {activityData && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-xl p-4">
                <h4 className="text-sm font-bold text-[#172554] mb-3">Recent Stock Movements</h4>
                {activityData.recentMovements.length === 0 ? (
                  <p className="text-xs text-slate-500">No stock updates recorded.</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {activityData.recentMovements.map((m) => (
                      <div key={m.id} className="flex justify-between text-xs border-b border-slate-100 pb-1.5">
                        <div className="min-w-0 pr-2">
                          <p className="font-semibold text-slate-900 truncate">{m.product_name}</p>
                          <p className="text-slate-400 truncate">
                            {m.movement_type} · {m.reason}
                          </p>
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

              <div className="border border-slate-200 rounded-xl p-4">
                <h4 className="text-sm font-bold text-[#172554] mb-3">Daily Counts Done</h4>
                {activityData.recentCounts.length === 0 ? (
                  <p className="text-xs text-slate-500">No daily counts recorded.</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {activityData.recentCounts.map((c) => (
                      <div key={c.id} className="flex justify-between items-center text-xs border-b border-slate-100 pb-1.5">
                        <span className="font-semibold text-slate-900">{formatDate(c.count_date)}</span>
                        <StatusBadge variant={c.status === 'SUBMITTED' ? 'success' : 'warning'}>
                          {c.status}
                        </StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
