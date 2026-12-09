import type WebPushType from 'web-push';
import { env } from '../config/env.js';
import { execute, query } from '../db/pool.js';

let vapidInitialized = false;
let webpushInstance: typeof WebPushType | null = null;

export function isWebPushConfigured(): boolean {
  return Boolean(env.vapid.publicKey && env.vapid.privateKey);
}

async function getWebPush(): Promise<typeof WebPushType | null> {
  if (!isWebPushConfigured()) return null;
  if (!webpushInstance) {
    const mod = await import('web-push');
    webpushInstance = ((mod as unknown as { default?: typeof WebPushType }).default ??
      mod) as unknown as typeof WebPushType;
  }
  if (!vapidInitialized) {
    webpushInstance.setVapidDetails(env.vapid.subject, env.vapid.publicKey, env.vapid.privateKey);
    vapidInitialized = true;
  }
  return webpushInstance;
}

export async function sendPushToAudience(params: {
  targetRole: 'ALL' | 'ADMIN' | 'STAFF';
  title: string;
  body: string;
  url?: string;
}): Promise<{ sent: number; failed: number }> {
  const webpush = await getWebPush();
  if (!webpush) {
    return { sent: 0, failed: 0 };
  }

  const rows =
    params.targetRole === 'ALL'
      ? await query<{ id: number; endpoint: string; p256dh: string; auth: string }>(
          'SELECT id, endpoint, p256dh, auth FROM push_subscriptions'
        )
      : await query<{ id: number; endpoint: string; p256dh: string; auth: string }>(
          'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_role = ?',
          [params.targetRole]
        );

  if (rows.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const payload = JSON.stringify({
    title: params.title,
    body: params.body,
    url: params.url || '/notifications',
  });

  let sent = 0;
  let failed = 0;

  await Promise.all(
    rows.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await execute('DELETE FROM push_subscriptions WHERE id = ?', [sub.id]).catch(() => {});
        }
      }
    })
  );

  return { sent, failed };
}
