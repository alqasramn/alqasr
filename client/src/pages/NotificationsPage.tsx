import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  BookOpen,
  CheckCheck,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Megaphone,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useAutoSync } from '../context/SyncContext';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { NotificationItem, UserManualItem } from '../types';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function NotificationsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [manuals, setManuals] = useState<UserManualItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyUnread, setOnlyUnread] = useState(false);

  const [annOpen, setAnnOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetRole, setTargetRole] = useState<'ALL' | 'ADMIN' | 'STAFF'>('ALL');
  const [severity, setSeverity] = useState<'INFO' | 'WARNING'>('INFO');

  const [pushEnabledOnServer, setPushEnabledOnServer] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<{
    url: string;
    name: string;
    mime: string;
    attachmentId: number;
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [notifRes, manualsRes] = await Promise.all([
        api.get('/notifications', {
          params: { unread: onlyUnread ? 'true' : undefined },
        }),
        api.get('/notifications/manuals'),
      ]);
      setNotifications(notifRes.data.notifications);
      setManuals(manualsRes.data.manuals || []);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Failed to load notifications'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onlyUnread]);

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    let active = true;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

    api
      .get('/notifications/push-config')
      .then(async (res) => {
        if (!active) return;
        setPushEnabledOnServer(Boolean(res.data.enabled));
        setVapidPublicKey(res.data.publicKey || null);
        if (res.data.enabled) {
          const reg = await navigator.serviceWorker.ready;
          const existing = await reg.pushManager.getSubscription();
          if (active) setPushSubscribed(Boolean(existing));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewDoc?.url) {
        window.URL.revokeObjectURL(previewDoc.url);
      }
    };
  }, [previewDoc]);

  const togglePhonePush = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      toast.error('Push notifications are not supported on this browser');
      return;
    }
    if (!vapidPublicKey) return;

    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();

      if (existing) {
        await api.post('/notifications/push-unsubscribe', { endpoint: existing.endpoint });
        await existing.unsubscribe();
        setPushSubscribed(false);
        toast.success('Phone push alerts turned off');
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        toast.error('Please allow notification permission in your browser settings');
        return;
      }

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error('Incomplete browser push subscription');
      }

      await api.post('/notifications/push-subscribe', {
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      });
      setPushSubscribed(true);
      toast.success('Phone push alerts enabled');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update push notification settings'));
    } finally {
      setPushBusy(false);
    }
  };

  const openAttachmentPreview = async (attachmentId: number, name: string, mime: string) => {
    setLoadingPreview(true);
    try {
      const res = await api.get(`/notifications/attachments/${attachmentId}`, {
        responseType: 'blob',
      });
      if (previewDoc?.url) {
        window.URL.revokeObjectURL(previewDoc.url);
      }
      const blob = new Blob([res.data], { type: mime });
      const blobUrl = window.URL.createObjectURL(blob);
      setPreviewDoc({ url: blobUrl, name, mime, attachmentId });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load attachment'));
    } finally {
      setLoadingPreview(false);
    }
  };

  const closePreview = () => {
    if (previewDoc?.url) {
      window.URL.revokeObjectURL(previewDoc.url);
    }
    setPreviewDoc(null);
  };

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
            Low-stock &amp; out-of-stock alerts, stock updates, and announcements.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {pushEnabledOnServer && (
            <button
              type="button"
              disabled={pushBusy}
              onClick={togglePhonePush}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border ${
                pushSubscribed
                  ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                  : 'bg-white text-[#172554] border-slate-300 hover:bg-slate-50'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>{pushSubscribed ? 'Phone Alerts On' : 'Enable Phone Alerts'}</span>
            </button>
          )}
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

      {manuals.length > 0 && (
        <div className="bg-white rounded-xl border border-blue-200/80 p-4 shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#2563EB]" />
            <h3 className="text-sm font-bold text-[#172554]">User Manuals &amp; Guides</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {manuals.map((m) => (
              <div
                key={m.notification_id}
                className="flex items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200/80"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {m.mime_type === 'application/pdf' ? (
                    <FileText className="w-5 h-5 text-[#DC2626] shrink-0" />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-[#2563EB] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{m.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">{m.file_name}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={loadingPreview}
                    onClick={() => openAttachmentPreview(m.attachment_id, m.file_name, m.mime_type)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadAuthenticatedFile(
                        `/notifications/attachments/${m.attachment_id}?download=1`,
                        m.file_name
                      )
                    }
                    title="Download"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading notifications...
        </div>
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications"
          description="You're all caught up! Stock alerts and announcements will appear here."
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
              <p className="text-xs sm:text-sm text-slate-600 mt-1.5 whitespace-pre-line">{n.message}</p>
              {n.attachment_id && n.attachment_name && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 text-xs text-slate-600 min-w-0">
                    {n.attachment_mime === 'application/pdf' ? (
                      <FileText className="w-4 h-4 text-[#DC2626] shrink-0" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-[#2563EB] shrink-0" />
                    )}
                    <span className="truncate font-medium">{n.attachment_name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingPreview}
                      onClick={() =>
                        openAttachmentPreview(
                          n.attachment_id!,
                          n.attachment_name!,
                          n.attachment_mime || 'application/pdf'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>
                        {n.attachment_mime === 'application/pdf' ? 'View PDF' : 'View Image'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedFile(
                          `/notifications/attachments/${n.attachment_id}?download=1`,
                          n.attachment_name!
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                  </div>
                </div>
              )}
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

      <Modal
        open={Boolean(previewDoc)}
        onClose={closePreview}
        title={previewDoc?.name || 'Attachment'}
        size="xl"
      >
        {previewDoc && (
          <div className="space-y-3">
            {previewDoc.mime === 'application/pdf' ? (
              <iframe
                src={previewDoc.url}
                title={previewDoc.name}
                className="w-full h-[70vh] rounded-lg border border-slate-200"
              />
            ) : (
              <div className="flex justify-center bg-slate-50 rounded-xl p-3 border border-slate-200">
                <img
                  src={previewDoc.url}
                  alt={previewDoc.name}
                  className="max-h-[70vh] w-auto object-contain rounded-lg"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <a
                href={previewDoc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open in New Tab</span>
              </a>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/notifications/attachments/${previewDoc.attachmentId}?download=1`,
                    previewDoc.name
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
