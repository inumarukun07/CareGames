import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
  const directory = new URL('../supabase/migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    await sql.unsafe(readFileSync(new URL(name, directory), 'utf8')).simple();
  }
  console.log('CARE AUCTION schema is ready.');
} catch (error) {
  const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? ' (' + error.code + ')' : '';
  console.error('Could not apply the database migration' + code + '. Check the connection and database permissions.');
  process.exitCode = 1;
} finally {
  await sql.end();
}
