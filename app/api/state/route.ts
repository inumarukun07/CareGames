import { store } from '../../../lib/db';
import { failure, json } from '../../../lib/http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { return json(await store().publicState()); }
  catch (error) { return failure(error); }
}
