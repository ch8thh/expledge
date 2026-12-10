import { timingSafeEqual } from 'node:crypto';
import { onRequestPost as account } from '../functions/api/auth/account.js';
import { onRequestPost as password } from '../functions/api/auth/password.js';
import { onRequestPost as restore } from '../functions/api/auth/restore.js';
import { onRequestPost as shortcut } from '../functions/api/auth/shortcut.js';
import { onRequestGet as getSession, onRequestPost as endSession } from '../functions/api/auth/session.js';
import { onRequestPost as categorize } from '../functions/api/categorize.js';
import { onRequestPost as ledger } from '../functions/api/ledger.js';

const routes = {
  'POST /api/auth/account': account,
  'POST /api/auth/password': password,
  'POST /api/auth/restore': restore,
  'POST /api/auth/shortcut': shortcut,
  'GET /api/auth/session': getSession,
  'POST /api/auth/session': endSession,
  'POST /api/categorize': categorize,
  'POST /api/ledger': ledger
};
const error = (message, status) => Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request, env) {
    const secret = env.EXPLEDGE_GATEWAY_SECRET;
    const supplied = request.headers.get('x-expledge-gateway') ?? '';
    if (!/^[a-f0-9]{64}$/.test(secret ?? '') || !/^[a-f0-9]{64}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(secret, 'hex'), Buffer.from(supplied, 'hex'))) return error('Not found.', 404);
    let origin;
    try {
      origin = new URL(env.EXPLEDGE_PUBLIC_ORIGIN);
      if (origin.protocol !== 'https:' || origin.origin !== env.EXPLEDGE_PUBLIC_ORIGIN) throw Error('Invalid origin');
    } catch { return error('Account service is unavailable.', 503); }
    const source = new URL(request.url);
    const handler = routes[request.method + ' ' + source.pathname];
    if (!handler) return error('Not found.', 404);
    const clientIp = request.headers.get('x-expledge-client-ip');
    if (!clientIp) return error('Account service is unavailable.', 503);
    const headers = new Headers(request.headers);
    headers.delete('x-expledge-gateway');
    const target = new URL(source.pathname + source.search, origin);
    const forwarded = new Request(target, {
      method: request.method, headers,
      ...(request.body ? { body: request.body, duplex: 'half' } : {})
    });
    return handler({ request: forwarded, env: { ...env, EXPLEDGE_GATEWAY_MODE: '1' } });
  }
};
