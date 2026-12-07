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

export function login(pin: string) {
  const expected = process.env.ADMIN_PIN ?? '';
  if (!adminCodePattern.test(expected) || secret().length < 32) {
    throw new GameError(503, 'ADMIN_CONFIG', 'Set ADMIN_PIN and SESSION_SECRET in .env.local, then restart the server.');
  }
  const { db, transaction } = store();
  const token = transaction(() => {
    const time = Date.now();
    db.prepare('DELETE FROM login_attempts WHERE at <= ?').run(time - 60_000);
    const attempts = db.prepare('SELECT COUNT(*) AS count FROM login_attempts').get()!;
    if (Number(attempts.count) >= 8) throw new GameError(429, 'RATE_LIMIT', 'Too many attempts. Wait one minute and try again.');
    if (!timingSafeEqual(Buffer.from(digest(pin)), Buffer.from(digest(expected)))) {
      db.prepare('INSERT INTO login_attempts(at) VALUES(?)').run(time);
      return null;
    }
    db.prepare('DELETE FROM auth_sessions WHERE expires <= ?').run(time);
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO auth_sessions VALUES(?,?)').run(digest(token), time + sessionSeconds * 1000);
    return token;
  });
  if (!token) throw new GameError(401, 'INVALID_PIN', 'Incorrect PIN.');
  return token;
}

export function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  if (secret().length < 32 || !token || !/^[a-f0-9]{64}$/.test(token)
    || !store().db.prepare('SELECT 1 FROM auth_sessions WHERE digest=? AND expires>?').get(digest(token), Date.now())) {
    throw new GameError(401, 'UNAUTHORIZED', 'Sign in to control the auction.');
  }
  return digest(token);
}
