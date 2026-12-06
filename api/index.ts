import type { IncomingMessage, ServerResponse } from 'http';
import { createApp } from '../server/src/app.js';

const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url && req.url.startsWith('/api/index')) {
    const parsed = new URL(req.url, 'http://localhost');
    const subPath = parsed.searchParams.get('__path') || '';
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    req.url = `/api/${subPath}${qs ? `?${qs}` : ''}`;
  }
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
