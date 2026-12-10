import { isIP } from 'node:net';

const unavailable = () => Response.json({ error: 'Account service is unavailable. Try again shortly.' }, {
  status: 503, headers: { 'Cache-Control': 'no-store' }
});

// Vercel is the only party that holds the Worker gateway secret.
export async function proxy(request, env = process.env, send = fetch) {
  const secret = env.EXPLEDGE_GATEWAY_SECRET;
  let publicOrigin, workerOrigin;
  try {
    publicOrigin = new URL(env.EXPLEDGE_PUBLIC_ORIGIN);
    workerOrigin = new URL(env.EXPLEDGE_API_ORIGIN);
    if (publicOrigin.protocol !== 'https:' || workerOrigin.protocol !== 'https:' ||
        publicOrigin.origin !== env.EXPLEDGE_PUBLIC_ORIGIN || workerOrigin.origin !== env.EXPLEDGE_API_ORIGIN ||
        !/^[a-f0-9]{64}$/.test(secret ?? '')) return unavailable();
  } catch { return unavailable(); }
  const incoming = new URL(request.url);
  if (incoming.origin !== publicOrigin.origin || !incoming.pathname.startsWith('/api/')) {
    return Response.json({ error: 'Invalid request origin.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!['GET', 'POST'].includes(request.method)) {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET, POST' } });
  }
  // Vercel sets this header; never forward browser-supplied forwarding headers.
  const clientIp = request.headers.get('x-vercel-forwarded-for');
  if (!clientIp || !isIP(clientIp)) return unavailable();
  const headers = new Headers({ 'x-expledge-gateway': secret, 'x-expledge-client-ip': clientIp });
  for (const name of ['content-type', 'cookie', 'origin']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const destination = new URL(incoming.pathname + incoming.search, workerOrigin);
  try {
    const response = await send(destination, {
      method: request.method, headers, redirect: 'error', signal: AbortSignal.timeout(45000),
      ...(request.method === 'POST' ? { body: await request.arrayBuffer() } : {})
    });
    const responseHeaders = new Headers({ 'Cache-Control': 'no-store' });
    const type = response.headers.get('content-type');
    if (type) responseHeaders.set('Content-Type', type);
    for (const cookie of response.headers.getSetCookie()) responseHeaders.append('Set-Cookie', cookie);
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch { return unavailable(); }
}

export default { fetch: request => proxy(request) };
