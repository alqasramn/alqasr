import React, { useEffect, useState } from 'react';
import { DatabaseBackup, Save, Settings } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../lib/api';

export function SettingsPage() {
  const { setShopSettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [shopName, setShopName] = useState('AL QASR');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [defaultMinStock, setDefaultMinStock] = useState('10');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [unitsText, setUnitsText] = useState('pcs, box, pack, dozen, ream, set, roll');
  const [dailyCountReminderTime, setDailyCountReminderTime] = useState('18:00');

  useEffect(() => {
    const load = async () => {
      try {
        const res = await api.get('/settings');
        const s = res.data.settings;
        if (s) {
          setShopName(s.shop_name || 'AL QASR');
          setAddress(s.address || '');
          setPhone(s.phone || '');
          setDefaultMinStock(String(s.default_min_stock ?? 10));
          setCurrencySymbol(s.currency_symbol || '₹');
          if (Array.isArray(s.units_list)) {
            setUnitsText(s.units_list.join(', '));
          }
          setDailyCountReminderTime(s.daily_count_reminder_time || '18:00');
        }
      } catch (err) {
        toast.error(getApiErrorMessage(err, 'Failed to load settings'));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const unitsList = unitsText
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (unitsList.length === 0) {
      toast.error('Please enter at least one unit');
      return;
    }

    setSaving(true);
    try {
      const res = await api.put('/settings', {
        shopName,
        address,
        phone,
        defaultMinStock: Number(defaultMinStock),
        currencySymbol,
        unitsList,
        dailyCountReminderTime,
      });
      setShopSettings(res.data.settings);
      toast.success('Shop settings saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      await downloadAuthenticatedFile(
        '/settings/backup',
        `al-qasr-stock-backup-${new Date().toISOString().slice(0, 10)}.json`
      );
      toast.success('Database backup downloaded');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Backup export failed'));
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        Loading shop settings...
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#172554]">Shop Settings &amp; Backups</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Configure shop details, stock units, daily count reminder time, and download full JSON backups.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadBackup}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#172554] hover:bg-navy-800 text-white text-sm font-semibold shadow-sm"
        >
          <DatabaseBackup className="w-4 h-4" />
          <span>Download JSON Backup</span>
        </button>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5"
      >
        <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
          <Settings className="w-4 h-4 text-[#2563EB]" />
          <h3 className="text-base font-bold text-[#172554]">Shop &amp; Stock Configuration</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Shop Name *</label>
            <input
              type="text"
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Shop Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Default Minimum Stock *
            </label>
            <input
              type="number"
              min="0"
              required
              value={defaultMinStock}
              onChange={(e) => setDefaultMinStock(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Currency Symbol *
            </label>
            <input
              type="text"
              required
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Daily Count Reminder Time *
            </label>
            <input
              type="time"
              required
              value={dailyCountReminderTime}
              onChange={(e) => setDailyCountReminderTime(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Units List (comma-separated) *
            </label>
            <input
              type="text"
              required
              value={unitsText}
              onChange={(e) => setUnitsText(e.target.value)}
              placeholder="pcs, box, pack, dozen, ream, set, roll"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
