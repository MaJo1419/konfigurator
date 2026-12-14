import { PGlite } from '@electric-sql/pglite';
import { Kysely, PostgresDialect } from 'kysely';
import type { Database } from '../src/db.js';

/** Echte Postgres-Datenbank im Speicher (WASM) für Tests – ohne Server. */
export async function memoryDb(): Promise<Kysely<Database>> {
  const pg = new PGlite();
  await pg.waitReady;
  const client = {
    async query(text: string, params?: unknown[]) {
      const r = await pg.query(text, params as never[]);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length, command: text.trim().split(/\s+/)[0]?.toUpperCase() };
    },
    release() {},
  };
  const pool = { connect: async () => client, end: async () => { await pg.close(); } };
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool: pool as never }) });
}
