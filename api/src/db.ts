import { Kysely, MssqlDialect, PostgresDialect, sql, type Dialect } from 'kysely';
import * as tarn from 'tarn';
import * as tedious from 'tedious';
import pg from 'pg';

/**
 * Datenbank-Anschluss. Die Datenbank ist austauschbar (DB_KIND = mssql | postgres).
 * Alles andere im API-Code benutzt nur Kysely und keine Sonderfunktionen einer bestimmten Datenbank.
 */
export type DbKind = 'mssql' | 'postgres';

export interface DocsTable {
  col: string;          // „Collection“, auch Pfade wie modelFiles/ABC/chunks
  id: string;
  data: string;         // Inhalt als JSON-Text (portabel, keine 1-MB-Grenze)
  version: number;      // zählt bei jeder Änderung hoch (Konfliktprüfung)
  seq: number;          // globale Änderungsnummer (für den Abgleich)
  deleted: number;      // 1 = gelöscht (Grabstein, damit andere die Löschung mitbekommen)
  updated_at: number;   // ms seit 1970 (Feld updatedAt des Dokuments, sonst Schreibzeit)
}
export interface MetaTable { k: string; v: number }
export interface Database { docs: DocsTable; meta: MetaTable }
export type Db = Kysely<Database>;

export function dialectFor(kind: DbKind, env: NodeJS.ProcessEnv = process.env): Dialect {
  if (kind === 'postgres') {
    return new PostgresDialect({
      pool: new pg.Pool({ connectionString: env.DATABASE_URL, max: 5 }),
    });
  }
  // Azure SQL mit verwalteter Identität (kein Passwort) – oder Passwort für lokale Tests
  const server = env.DB_SERVER ?? 'localhost';
  const database = env.DB_NAME ?? 'konfigurator';
  const useIdentity = !env.DB_PASSWORD;
  return new MssqlDialect({
    tarn: { ...tarn, options: { min: 0, max: 5 } },
    tedious: {
      ...tedious,
      connectionFactory: () => new tedious.Connection({
        server,
        authentication: useIdentity
          ? { type: 'azure-active-directory-default', options: { clientId: env.AZURE_CLIENT_ID } }
          : { type: 'default', options: { userName: env.DB_USER ?? 'sa', password: env.DB_PASSWORD } },
        options: { database, encrypt: true, port: Number(env.DB_PORT ?? 1433), trustServerCertificate: !!env.DB_PASSWORD, connectTimeout: 60_000 },
      }),
    },
  });
}

export function createDb(kind: DbKind): Db {
  return new Kysely<Database>({ dialect: dialectFor(kind) });
}

/** Tabellen anlegen, falls sie fehlen. Läuft bei jedem Start, ändert nichts Vorhandenes. */
export async function migrate(db: Db, kind: DbKind): Promise<void> {
  const tables = (await db.introspection.getTables()).map((t) => t.name);
  if (!tables.includes('docs')) {
    const text = kind === 'mssql' ? sql`nvarchar(max)` : sql`text`;
    await db.schema.createTable('docs')
      .addColumn('col', 'varchar(300)', (c) => c.notNull())
      .addColumn('id', 'varchar(200)', (c) => c.notNull())
      .addColumn('data', text, (c) => c.notNull())
      .addColumn('version', 'integer', (c) => c.notNull())
      .addColumn('seq', 'bigint', (c) => c.notNull())
      .addColumn('deleted', 'integer', (c) => c.notNull().defaultTo(0))
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .addPrimaryKeyConstraint('docs_pk', ['col', 'id'])
      .execute();
    await db.schema.createIndex('docs_seq').on('docs').column('seq').execute();
  }
  if (!tables.includes('meta')) {
    await db.schema.createTable('meta')
      .addColumn('k', 'varchar(50)', (c) => c.primaryKey())
      .addColumn('v', 'bigint', (c) => c.notNull())
      .execute();
    await db.insertInto('meta').values({ k: 'seq', v: 0 }).execute();
  }
}
