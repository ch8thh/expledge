export async function onRequestPost({ request, env }) {
  const send = payload => Response.json(payload, { headers: { 'Cache-Control': 'no-store' } });
  const endpoint = env.APPS_SCRIPT_URL;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint || '')) {
    return send({ ok: false, error: 'Set APPS_SCRIPT_URL in Cloudflare Pages.' });
  }
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: await request.text(), redirect: 'follow'
    });
    if (!upstream.ok) throw new Error('Upstream unavailable');
    return send(await upstream.json());
  } catch {
    return send({ ok: false, retry: true, error: 'Google Sheets is unavailable. Changes stay queued.' });
  }
}
