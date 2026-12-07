import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client';
import postgres from 'postgres';
import { sqliteSchema } from './sqlite-schema';

type Value = string | number | null;
type Row = Record<string, Value>;
export type Queries = {
  all: (query: string, ...values: Value[]) => Promise<Row[]>;
  get: (query: string, ...values: Value[]) => Promise<Row | undefined>;
  run: (query: string, ...values: Value[]) => Promise<void>;
};
export type Database = {
  transaction: <T>(work: (queries: Queries) => Promise<T>, write?: boolean) => Promise<T>;
  close: () => Promise<void>;
};

export function sqliteDatabase(filename: string): Database {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(sqliteSchema);
  const queries: Queries = {
    all: async (sql, ...values) => db.prepare(sql).all(...values) as Row[],
    get: async (sql, ...values) => db.prepare(sql).get(...values) as Row | undefined,
    run: async (sql, ...values) => { db.prepare(sql).run(...values); },
  };
  let pending: Promise<unknown> = Promise.resolve();
  return {
    transaction(work, write = true) {
      const job = pending.then(async () => {
        db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
        try {
          const result = await work(queries);
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
      pending = job.catch(() => undefined);
      return job;
    },
    async close() { await pending; db.close(); },
  };
}

export function tursoDatabase(url: string, authToken: string): Database {
  const client = createClient({ url, authToken, intMode: 'number', concurrency: 1 });
  const schema = sqliteSchema.replace(/^[ \t]*PRAGMA [^;]+;[ \t\r]*$/gim, '');
  let initialized: Promise<void> | undefined;
  const ensureSchema = () => initialized ??= client.executeMultiple(schema).catch(error => {
    initialized = undefined;
    throw error;
  });

  return {
    async transaction(work, write = true) {
      await ensureSchema();
      const transaction = await client.transaction(write ? 'write' : 'read');
      try {
        const execute = (sql: string, values: Value[]) => transaction.execute({ sql, args: values });
        const result = await work({
          all: async (sql, ...values) => (await execute(sql, values)).rows as unknown as Row[],
          get: async (sql, ...values) => (await execute(sql, values)).rows[0] as unknown as Row | undefined,
          run: async (sql, ...values) => { await execute(sql, values); },
        });
        await transaction.commit();
        return result;
      } catch (error) {
        if (!transaction.closed) await transaction.rollback();
        throw error;
      } finally {
        transaction.close();
      }
    },
    async close() { client.close(); },
  };
}

export function postgresDatabase(url: string, tls = true): Database {
  const ca = tls ? readFileSync(resolve(process.cwd(), 'supabase/prod-ca-2021.crt'), 'utf8') : undefined;
  const sql = postgres(url, {
    prepare: false, max: 1, ssl: tls ? { ca, rejectUnauthorized: true } : false,
    idle_timeout: 20, connect_timeout: 10,
    types: { integer: { to: 20, from: [20], serialize: String, parse: Number } },
  });
  return {
    async transaction(work, write = true) {
      return await sql.begin(write ? 'read write' : 'isolation level repeatable read read only', async connection => {
        await connection.unsafe('SET LOCAL search_path TO care_auction, pg_catalog');
        // Serialize writes across function instances before reading the current revision.
        if (write) await connection.unsafe('SELECT id FROM revision WHERE id=1 FOR UPDATE');
        const execute = async (query: string, values: Value[]) => {
          let index = 0;
          return await connection.unsafe<Row[]>(query.replace(/\?/g, () => '$' + ++index), values);
        };
        return { value: await work({
          all: (query, ...values) => execute(query, values),
          get: async (query, ...values) => (await execute(query, values))[0],
          run: async (query, ...values) => { await execute(query, values); },
        }) };
      }).then(result => result.value);
    },
    async close() { await sql.end(); },
  };
}
