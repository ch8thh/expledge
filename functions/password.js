import { scrypt, timingSafeEqual } from 'node:crypto';
import { digest, seconds } from './auth.js';

export const usernamePattern = /^[a-z0-9][a-z0-9_.-]{2,29}$/;
export const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;

export function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key.toString('hex'));
    });
  });
}

export function equalHash(a, b) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export async function allowAttempt(db, bucket, identifier, limit, window) {
  const now = seconds();
  const key = await digest(bucket + ':' + identifier);
  const row = await db.prepare(`INSERT INTO ledger_auth_attempts (bucket, expires, attempts) VALUES (?, ?, 1)
    ON CONFLICT (bucket) DO UPDATE SET
      attempts = CASE WHEN expires <= ? THEN 1 ELSE attempts + 1 END,
      expires = CASE WHEN expires <= ? THEN excluded.expires ELSE expires END
    WHERE expires <= ? OR attempts < ?
    RETURNING attempts`).bind(key, now + window, now, now, now, limit).first();
  return Boolean(row);
}
