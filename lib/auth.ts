import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { GameError, store } from './db';

export const cookieName = 'care_auction_admin';
export const adminCodePattern = /^[a-zA-Z0-9]{4,64}$/;
export const sessionSeconds = 12 * 60 * 60;
const secret = () => process.env.SESSION_SECRET ?? '';
const digest = (text: string) => createHmac('sha256', secret()).update(text).digest('hex');

export function requireOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  let url: URL | undefined;
  try { if (origin) url = new URL(origin); } catch { /* Invalid origins are rejected below. */ }
  if (!url || url.host !== host || !['http:', 'https:'].includes(url.protocol)) {
    throw new GameError(403, 'ORIGIN', 'Open the admin page directly on the auction server.');
  }
}

export async function login(pin: string) {
  const expected = process.env.ADMIN_PIN ?? '';
  if (!adminCodePattern.test(expected) || secret().length < 32) {
    throw new GameError(503, 'ADMIN_CONFIG', 'Set ADMIN_PIN and SESSION_SECRET in .env.local, then restart the server.');
  }
  const token = await store().transaction(async db => {
    const time = Date.now();
    await db.run('DELETE FROM login_attempts WHERE at <= ?', time - 60_000);
    const attempts = (await db.get('SELECT COUNT(*) AS count FROM login_attempts'))!;
    if (Number(attempts.count) >= 8) throw new GameError(429, 'RATE_LIMIT', 'Too many attempts. Wait one minute and try again.');
    if (!timingSafeEqual(Buffer.from(digest(pin)), Buffer.from(digest(expected)))) {
      await db.run('INSERT INTO login_attempts(at) VALUES(?)', time);
      return null;
    }
    await db.run('DELETE FROM auth_sessions WHERE expires <= ?', time);
    const token = randomBytes(32).toString('hex');
    await db.run('INSERT INTO auth_sessions VALUES(?,?)', digest(token), time + sessionSeconds * 1000);
    return token;
  });
  if (!token) throw new GameError(401, 'INVALID_PIN', 'Incorrect PIN.');
  return token;
}

export async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  if (secret().length < 32 || !token || !/^[a-f0-9]{64}$/.test(token)
    || !(await store().transaction(db => db.get('SELECT 1 FROM auth_sessions WHERE digest=? AND expires>?', digest(token), Date.now()), false))) {
    throw new GameError(401, 'UNAUTHORIZED', 'Sign in to control the auction.');
  }
  return digest(token);
}
