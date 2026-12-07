import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { mutation } from '../../../../lib/actions';
import { adminCodePattern, cookieName, login, requireAdmin, requireOrigin, sessionSeconds } from '../../../../lib/auth';
import { resultsCsv } from '../../../../lib/csv';
import { GameError, store } from '../../../../lib/db';
import { failure, json, noStore } from '../../../../lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ operation: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  try {
    requireAdmin(request);
    const { operation } = await params;
    if (operation === 'state') return json(store().adminState());
    if (operation === 'export') {
      const date = new Date().toISOString().slice(0, 10);
      return new Response(resultsCsv(store().publicState()), {
        headers: { ...noStore, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="care-auction-results-' + date + '.csv"' },
      });
    }
    throw new GameError(404, 'NOT_FOUND', 'Unknown operation.');
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    requireOrigin(request);
    const { operation } = await params;
    if (operation === 'login') {
      const { pin } = z.object({ pin: z.string().regex(adminCodePattern, 'Enter an access code with 4–64 letters or digits.') }).parse(await request.json());
      const token = login(pin);
      const response = json(store().adminState());
      response.cookies.set(cookieName, token, { httpOnly: true, sameSite: 'strict', path: '/',
        secure: process.env.COOKIE_SECURE === 'true', maxAge: sessionSeconds });
      return response;
    }
    const digest = requireAdmin(request);
    if (operation === 'logout') {
      store().db.prepare('DELETE FROM auth_sessions WHERE digest=?').run(digest);
      const response = json({ ok: true });
      response.cookies.delete(cookieName);
      return response;
    }
    if (operation === 'action') return json(store().apply(mutation.parse(await request.json())));
    throw new GameError(404, 'NOT_FOUND', 'Unknown operation.');
  } catch (error) { return failure(error); }
}
