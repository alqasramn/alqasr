import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import {
  Bell,
  BookOpen,
  FileText,
  Image as ImageIcon,
  Lock,
  LogOut,
  Paperclip,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime } from '../lib/format';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const DEV_SESSION_KEY = 'al_qasr_dev_secret';
const MAX_BYTES = Math.floor(3.5 * 1024 * 1024);

interface DevNotificationRow {
  id: number;
  type: string;
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
  target_role: 'ALL' | 'ADMIN' | 'STAFF';
  attachment_id: number | null;
  is_manual: boolean;
  attachment_name?: string | null;
  attachment_mime?: string | null;
  attachment_size?: number | null;
  created_at: string;
}

const devClient = axios.create({ baseURL: API_BASE_URL });

function formatFileSize(bytes?: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DeveloperPortalPage() {
  const [secretInput, setSecretInput] = useState('');
  const [secret, setSecret] = useState(() => sessionStorage.getItem(DEV_SESSION_KEY) || '');
  const [unlocked, setUnlocked] = useState(false);
  const [verifying, setVerifying] = useState(Boolean(sessionStorage.getItem(DEV_SESSION_KEY)));

  const [notifications, setNotifications] = useState<DevNotificationRow[]>([]);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [pushSubscribers, setPushSubscribers] = useState(0);
  const [loadingList, setLoadingList] = useState(false);

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetRole, setTargetRole] = useState<'ALL' | 'ADMIN' | 'STAFF'>('ALL');
  const [severity, setSeverity] = useState<'INFO' | 'WARNING' | 'SUCCESS'>('INFO');
  const [isManual, setIsManual] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);

  const loadList = useCallback(async (activeSecret: string) => {
    setLoadingList(true);
    try {
      const res = await devClient.get('/developer/notifications', {
        headers: { 'x-developer-secret': activeSecret },
      });
      setNotifications(res.data.notifications || []);
      setPushConfigured(Boolean(res.data.pushConfigured));
      setPushSubscribers(Number(res.data.pushSubscribers || 0));
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        sessionStorage.removeItem(DEV_SESSION_KEY);
        setSecret('');
        setUnlocked(false);
      } else {
        toast.error('Failed to load sent updates');
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  const verifySecret = useCallback(
    async (candidate: string, silent = false) => {
      setVerifying(true);
      try {
        const res = await devClient.post(
          '/developer/verify',
          {},
          { headers: { 'x-developer-secret': candidate } }
        );
        if (res.data?.ok) {
          sessionStorage.setItem(DEV_SESSION_KEY, candidate);
          setSecret(candidate);
          setUnlocked(true);
          setPushConfigured(Boolean(res.data.pushConfigured));
          await loadList(candidate);
        }
      } catch (err) {
        sessionStorage.removeItem(DEV_SESSION_KEY);
        setSecret('');
        setUnlocked(false);
        if (!silent) {
          const msg = axios.isAxiosError(err)
            ? (err.response?.data as { error?: string })?.error || 'Invalid developer passcode'
            : 'Verification failed';
          toast.error(msg);
        }
      } finally {
        setVerifying(false);
      }
    },
    [loadList]
  );

  useEffect(() => {
    const saved = sessionStorage.getItem(DEV_SESSION_KEY);
    if (saved) {
      verifySecret(saved, true);
    } else {
      setVerifying(false);
    }
  }, [verifySecret]);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim()) return;
    void verifySecret(secretInput.trim());
  };

  const handleLock = () => {
    sessionStorage.removeItem(DEV_SESSION_KEY);
    setSecret('');
    setSecretInput('');
    setUnlocked(false);
    setNotifications([]);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0] || null;
    if (!chosen) {
      setFile(null);
      return;
    }
    if (chosen.size > MAX_BYTES) {
      toast.error('File must be 3.5 MB or smaller (PDF, JPG, PNG, WEBP, or GIF)');
      e.target.value = '';
      return;
    }
    setFile(chosen);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('message', message.trim());
      form.append('targetRole', targetRole);
      form.append('severity', severity);
      form.append('isManual', isManual ? 'true' : 'false');
      if (file) {
        form.append('file', file);
      }

      const res = await devClient.post('/developer/notifications', form, {
        headers: { 'x-developer-secret': secret },
      });

      const pushedCount = Number(res.data?.push?.sent || 0);
      toast.success(
        pushedCount > 0
          ? `Sent update + pushed to ${pushedCount} device(s)`
          : 'Developer notification published'
      );

      setTitle('');
      setMessage('');
      setIsManual(false);
      setFile(null);
      await loadList(secret);
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { error?: string })?.error || 'Failed to publish update'
        : 'Failed to publish update';
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (row: DevNotificationRow) => {
    if (!window.confirm(`Delete "${row.title}"? This removes it for Admin and Staff too.`)) return;
    try {
      await devClient.delete(`/developer/notifications/${row.id}`, {
        headers: { 'x-developer-secret': secret },
      });
      toast.success('Notification removed');
      await loadList(secret);
    } catch {
      toast.error('Failed to delete notification');
    }
  };

  const openAttachment = async (attachmentId: number, fileName: string, download: boolean) => {
    try {
      const res = await devClient.get(`/developer/attachments/${attachmentId}`, {
        params: download ? { download: '1' } : undefined,
        headers: { 'x-developer-secret': secret },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(res.data);
      if (download) {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
    } catch {
      toast.error('Could not load attachment');
    }
  };

  if (verifying) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-[#172554]">
        <p className="text-sm font-semibold">Checking developer access...</p>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#172554] text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#172554]">AL QASR Developer Updates</h1>
              <p className="text-xs text-slate-500">
                Enter your `DEVELOPER_SECRET` passcode to send updates &amp; manuals.
              </p>
            </div>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Developer Passcode *
              </label>
              <input
                type="password"
                required
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                placeholder="Enter DEVELOPER_SECRET"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#172554] hover:bg-blue-950 text-white text-sm font-semibold"
            >
              Unlock Developer Console
            </button>
          </form>

          <div className="text-center pt-1">
            <Link to="/login" className="text-xs font-semibold text-[#2563EB] hover:underline">
              Back to Shop Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <header className="bg-[#172554] text-white px-4 sm:px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-blue-300" />
          <div>
            <h1 className="text-sm sm:text-base font-bold">AL QASR Developer Console</h1>
            <p className="text-[11px] text-blue-200 hidden sm:block">
              Send release updates &amp; upload PDF / Image user manuals to Admin and Staff
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              pushConfigured
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                : 'bg-white/10 text-blue-100'
            }`}
          >
            {pushConfigured ? `Push Ready · ${pushSubscribers} device(s)` : 'In-App Only (No VAPID)'}
          </span>
          <button
            type="button"
            onClick={handleLock}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Publish Form */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm h-fit">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
            <Send className="w-4 h-4 text-[#2563EB]" />
            <h2 className="text-base font-bold text-[#172554]">Send Update or User Manual</h2>
          </div>

          <form onSubmit={handleSend} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., New Staff Delete Feature & Guide"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Message / Details *
              </label>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Explain what changed or how to use the attached manual..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Send To</label>
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value as 'ALL' | 'ADMIN' | 'STAFF')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="ALL">Admin &amp; Staff</option>
                  <option value="ADMIN">Admin Only</option>
                  <option value="STAFF">Staff Only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Type / Tone</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as 'INFO' | 'WARNING' | 'SUCCESS')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="INFO">Update Info</option>
                  <option value="SUCCESS">New Feature</option>
                  <option value="WARNING">Important Notice</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isManual}
                onChange={(e) => setIsManual(e.target.checked)}
                className="rounded border-slate-300 text-[#2563EB]"
              />
              <span className="text-xs font-semibold text-[#172554]">
                Pin in User Manuals &amp; Guides section
              </span>
            </label>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Attachment (Optional PDF or Image, max 3.5 MB)
              </label>
              {file ? (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Paperclip className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span className="truncate font-medium text-slate-800">{file.name}</span>
                    <span className="text-slate-400 shrink-0">({formatFileSize(file.size)})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="p-1 text-slate-400 hover:text-[#DC2626]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-xl border-2 border-dashed border-slate-300 hover:border-[#2563EB] bg-slate-50/50 cursor-pointer text-center">
                  <Upload className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-medium text-slate-700">
                    Choose PDF or Image (JPG, PNG, WEBP)
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={sending}
              className="w-full py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm"
            >
              {sending ? 'Sending...' : 'Publish to Admin & Staff'}
            </button>
          </form>
        </section>

        {/* History List */}
        <section className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#172554]">Published Updates &amp; Manuals</h2>
            <span className="text-xs text-slate-500">{notifications.length} item(s)</span>
          </div>

          {loadingList ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Loading sent updates...
            </div>
          ) : notifications.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
              <Bell className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No developer updates sent yet</p>
              <p className="text-xs text-slate-500">
                Use the form to notify Admin &amp; Staff or upload a PDF/image user manual.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-[#172554]">{n.title}</h3>
                        <StatusBadge variant={n.is_manual ? 'info' : 'neutral'}>
                          {n.is_manual ? 'MANUAL' : 'UPDATE'}
                        </StatusBadge>
                        <StatusBadge variant="neutral">Audience: {n.target_role}</StatusBadge>
                      </div>
                      <p className="text-xs text-slate-400">{formatDateTime(n.created_at)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(n)}
                      title="Delete notification"
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 whitespace-pre-line">{n.message}</p>

                  {n.attachment_id && n.attachment_name && (
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
                      <div className="flex items-center gap-2 text-xs text-slate-600 min-w-0">
                        {n.attachment_mime === 'application/pdf' ? (
                          <FileText className="w-4 h-4 text-[#DC2626] shrink-0" />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-[#2563EB] shrink-0" />
                        )}
                        <span className="truncate font-medium">{n.attachment_name}</span>
                        <span className="text-slate-400 shrink-0">
                          ({formatFileSize(n.attachment_size)})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openAttachment(n.attachment_id!, n.attachment_name!, false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openAttachment(n.attachment_id!, n.attachment_name!, true)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                        >
                          Download
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
