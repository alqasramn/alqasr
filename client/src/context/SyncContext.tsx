import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { api } from '../lib/api';

export type SyncTopic =
  | 'products'
  | 'movements'
  | 'counts'
  | 'notifications'
  | 'users'
  | 'settings'
  | 'activity';

type VersionCounters = Record<SyncTopic, number>;

interface SyncContextValue {
  versions: VersionCounters;
  unreadCount: number;
  lastSyncedAt: Date | null;
  triggerSyncNow: () => Promise<void>;
}

const INITIAL_COUNTERS: VersionCounters = {
  products: 0,
  movements: 0,
  counts: 0,
  notifications: 0,
  users: 0,
  settings: 0,
  activity: 0,
};

const SyncContext = createContext<SyncContextValue | undefined>(undefined);

const SYNC_INTERVAL_MS = 4000;

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user, refreshSession } = useAuth();
  const [versions, setVersions] = useState<VersionCounters>(INITIAL_COUNTERS);
  const [unreadCount, setUnreadCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const stampsRef = useRef<Record<SyncTopic, string> | null>(null);
  const inFlightRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const checkSync = useCallback(async () => {
    if (!user || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await api.get('/sync');
      const serverStamps = res.data.versions as Record<SyncTopic, string>;
      setUnreadCount(Number(res.data.unreadCount || 0));
      setLastSyncedAt(new Date());

      if (!stampsRef.current) {
        stampsRef.current = serverStamps;
        return;
      }

      const prev = stampsRef.current;
      const changed: SyncTopic[] = [];
      (Object.keys(serverStamps) as SyncTopic[]).forEach((topic) => {
        if (prev[topic] !== serverStamps[topic]) {
          changed.push(topic);
        }
      });

      stampsRef.current = serverStamps;

      if (changed.length > 0) {
        setVersions((curr) => {
          const next = { ...curr };
          for (const topic of changed) {
            next[topic] = curr[topic] + 1;
          }
          return next;
        });

        if (changed.includes('settings')) {
          refreshSession();
        }
      }
    } catch {
      // Ignore transient network errors during background poll
    } finally {
      inFlightRef.current = false;
    }
  }, [user, refreshSession]);

  useEffect(() => {
    if (!user) {
      stampsRef.current = null;
      setVersions(INITIAL_COUNTERS);
      setUnreadCount(0);
      setLastSyncedAt(null);
      return;
    }

    checkSync();

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkSync();
      }
    }, SYNC_INTERVAL_MS);

    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        checkSync();
      }
    };

    const handleFocus = () => {
      checkSync();
    };

    const handleMutation = () => {
      checkSync();
      try {
        channelRef.current?.postMessage({ type: 'MUTATED' });
      } catch {
        // ignore
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      channelRef.current = new BroadcastChannel('al-qasr-sync');
      channelRef.current.onmessage = (evt) => {
        if (evt.data?.type === 'MUTATED') {
          checkSync();
        }
      };
    }

    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('al-qasr-mutated', handleMutation);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('al-qasr-mutated', handleMutation);
      channelRef.current?.close();
      channelRef.current = null;
    };
  }, [user, checkSync]);

  return (
    <SyncContext.Provider
      value={{ versions, unreadCount, lastSyncedAt, triggerSyncNow: checkSync }}
    >
      {children}
    </SyncContext.Provider>
  );
}

export function useSync() {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used inside SyncProvider');
  return ctx;
}

/**
 * Automatically invokes `onSync` whenever any of the specified SyncTopics changes in the database.
 * Skips initial mount so the component's own mount loader handles the first fetch cleanly.
 */
export function useAutoSync(topics: SyncTopic[], onSync: () => void) {
  const { versions } = useSync();
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  const signature = topics.map((t) => versions[t]).join('|');
  const prevSigRef = useRef<string>(signature);

  useEffect(() => {
    if (prevSigRef.current === signature) return;
    prevSigRef.current = signature;
    callbackRef.current();
  }, [signature]);
}
