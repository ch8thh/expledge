import { seconds } from './auth.js';

const googleKeys = 'https://www.googleapis.com/oauth2/v3/certs';
const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const decode = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
const parse = value => JSON.parse(new TextDecoder().decode(decode(value)));

export async function verifyGoogleIdentity(token, clientId, nonce) {
  if (typeof token !== 'string' || token.length > 16000 ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  const [header, payload, signature] = token.split('.');
  const { alg, kid } = parse(header);
  if (alg !== 'RS256' || typeof kid !== 'string' || !kid) return null;

  const claims = parse(payload);
  const { iss, aud, azp, exp, sub, email, email_verified: verified } = claims;
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(iss) || aud !== clientId ||
      (azp !== undefined && azp !== clientId) || !Number.isSafeInteger(exp) || exp <= seconds() ||
      claims.nonce !== nonce || typeof sub !== 'string' || !sub || typeof email !== 'string' ||
      !email || (verified !== true && verified !== 'true')) return null;

  const response = await fetch(googleKeys, { redirect: 'error' });
  if (!response.ok) return null;
  const { keys } = await response.json();
  if (!Array.isArray(keys)) return null;
  const jwk = keys.find(key => key.kid === kid && key.kty === 'RSA' && key.use === 'sig' && key.alg === 'RS256');
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
  const signed = new TextEncoder().encode(header + '.' + payload);
  if (!await crypto.subtle.verify(algorithm.name, key, decode(signature), signed)) return null;
  return { sub, email };
}
