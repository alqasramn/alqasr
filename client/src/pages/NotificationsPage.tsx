import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Megaphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, getApiErrorMessage } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { NotificationItem } from '../types';

export function NotificationsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyUnread, setOnlyUnread] = useState(false);

  const [annOpen, setAnnOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetRole, setTargetRole] = useState<'ALL' | 'ADMIN' | 'STAFF'>('ALL');
  const [severity, setSeverity] = useState<'INFO' | 'WARNING'>('INFO');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/notifications', {
        params: { unread: onlyUnread ? 'true' : undefined },
      });
      setNotifications(res.data.notifications);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load notifications'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onlyUnread]);

  useEffect(() => {
    load(false);
  }, [load]);

  useAutoSync(['notifications'], () => load(true));

  const markRead = async (id: number) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    } catch {
      // silent
    }
  };

  const markAllRead = async () => {
    try {
      await api.post('/notifications/read-all');
      toast.success('All notifications marked as read');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to mark all as read'));
    }
  };

  const postAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/notifications/announcement', {
        title: title.trim(),
        message: message.trim(),
        targetRole,
        severity,
      });
      toast.success('Announcement published');
      setAnnOpen(false);
      setTitle('');
      setMessage('');
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to post announcement'));
    }
  };

  const severityVariant = (sev: NotificationItem['severity']) => {
    if (sev === 'CRITICAL') return 'danger';
    if (sev === 'WARNING') return 'warning';
    if (sev === 'SUCCESS') return 'success';
    return 'info';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Notifications &amp; Stock Alerts</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Low-stock &amp; out-of-stock alerts, daily count reminders, stock updates, and announcements.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setOnlyUnread((u) => !u)}
            className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
              onlyUnread
                ? 'bg-[#172554] text-white border-[#172554]'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            {onlyUnread ? 'Showing Unread' : 'Filter Unread'}
          </button>
          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <CheckCheck className="w-4 h-4 text-[#16A34A]" />
            Mark All Read
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAnnOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold"
            >
              <Megaphone className="w-4 h-4" />
              Post Announcement
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading notifications...
        </div>
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications"
          description="You're all caught up! Stock alerts and daily count reminders will appear here."
        />
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <div
              key={n.id}
              onClick={() => !n.is_read && markRead(n.id)}
              className={`bg-white rounded-xl border p-4 shadow-xs transition-colors cursor-pointer ${
                n.is_read ? 'border-slate-200 opacity-80' : 'border-[#2563EB]/40 bg-blue-50/20'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  {!n.is_read && <span className="w-2 h-2 rounded-full bg-[#2563EB]" />}
                  <h3 className="text-sm font-bold text-slate-900">{n.title}</h3>
                  <StatusBadge variant={severityVariant(n.severity)}>{n.type}</StatusBadge>
                  {n.is_resolved && <StatusBadge variant="neutral">Resolved</StatusBadge>}
                </div>
                <span className="text-xs text-slate-400 shrink-0">{formatDateTime(n.created_at)}</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-1.5">{n.message}</p>
            </div>
          ))}
        </div>
      )}

      {isAdmin && (
        <Modal
          open={annOpen}
          onClose={() => setAnnOpen(false)}
          title="Post Shop Announcement"
        >
          <form onSubmit={postAnnouncement} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Message *</label>
              <textarea
                rows={3}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Audience</label>
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value as 'ALL' | 'ADMIN' | 'STAFF')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="ALL">Everyone</option>
                  <option value="STAFF">Staff Only</option>
                  <option value="ADMIN">Admin Only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as 'INFO' | 'WARNING')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="INFO">Info</option>
                  <option value="WARNING">Important</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAnnOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
              >
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#2563EB] text-white text-sm font-semibold">
                Publish
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
