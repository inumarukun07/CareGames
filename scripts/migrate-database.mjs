import { existsSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set the private Supabase DATABASE_URL before applying the migration.');
  process.exit(1);
}

const sql = postgres(url, {
  prepare: false,
  max: 1,
  ssl: { ca: readFileSync(new URL('../supabase/prod-ca-2021.crt', import.meta.url), 'utf8'), rejectUnauthorized: true },
  connect_timeout: 10,
});

try {
  const migration = readFileSync(new URL('../supabase/migrations/20261207000000_care_auction.sql', import.meta.url), 'utf8');
  await sql.unsafe(migration).simple();
  console.log('CARE AUCTION schema is ready.');
} catch (error) {
  const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? ' (' + error.code + ')' : '';
  console.error('Could not apply the database migration' + code + '. Check the connection and database permissions.');
  process.exitCode = 1;
} finally {
  await sql.end();
}
