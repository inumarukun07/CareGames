import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { GameError } from './db';

export const noStore = { 'Cache-Control': 'no-store' };
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });
export function failure(error: unknown) {
  if (error instanceof GameError) return json({ code: error.code, message: error.message }, error.status);
  if (error instanceof ZodError) return json({ code: 'VALIDATION', message: error.issues[0]?.message ?? 'Check your input.' }, 422);
  if (error instanceof SyntaxError) return json({ code: 'JSON', message: 'Invalid request body.' }, 400);
  console.error(error);
  return json({ code: 'SERVER', message: 'The server could not complete the request.' }, 500);
}
