import Fastify, { type FastifyInstance } from 'fastify';
import { authenticatorFor, type Authenticator, type Caller } from './auth.js';
import { createDb, migrate, type Db, type DbKind } from './db.js';
import { blobStoreFromEnv, type BlobStore } from './blob.js';
import { canRead, canWrite } from './rules.js';
import { ConflictError, NotFoundError, Store, type Op } from './store.js';
import { Presence, cleanEntry } from './presence.js';

declare module 'fastify' { interface FastifyRequest { caller?: Caller } }

export interface AppDeps { db: Db; auth: Authenticator; allowedOrigins?: string[]; blobs?: BlobStore }

export function buildApp({ db, auth, allowedOrigins = [], blobs }: AppDeps): FastifyInstance {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test', bodyLimit: 25 * 1024 * 1024 });
  const store = new Store(db, blobs);

  // CORS: nur die eigene Webseite darf (siehe ALLOWED_ORIGINS)
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      reply.header('access-control-allow-origin', origin).header('vary', 'origin')
        .header('access-control-allow-headers', 'authorization, content-type, x-dev-role, x-dev-name')
        .header('access-control-allow-methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return reply.code(204).send();
    reply.header('x-content-type-options', 'nosniff').header('cache-control', 'no-store');
  });

  // Alles unter /api braucht eine Anmeldung
  app.addHook('preHandler', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    const caller = await auth(req);
    if (!caller) return reply.code(401).send({ error: 'Nicht angemeldet' });
    req.caller = caller;
  });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof ConflictError) return reply.code(409).send({ error: 'conflict', col: err.col, id: err.id });
    if (err instanceof NotFoundError) return reply.code(404).send({ error: 'not-found', col: err.col, id: err.id });
    const e = err as { statusCode?: number; message?: string };
    const status = e.statusCode && e.statusCode < 500 ? e.statusCode : 500;
    if (status === 500) app.log.error(err);
    // Nur in Test-/Entwicklungsumgebungen: Ursache des Fehlers mitschicken (zum Eingrenzen); in prod nie
    const detail = status === 500 && process.env.APP_ENV !== 'prod' ? e.message : undefined;
    return reply.code(status).send({ error: status === 500 ? 'Interner Fehler' : e.message, ...(detail ? { detail } : {}) });
  });

  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/health/db', async (_req, reply) => {
    try { return { status: 'ok', seq: await store.currentSeq() }; } catch { return reply.code(503).send({ status: 'db-unreachable' }); }
  });

  const need = (ok: boolean, what: string) => { if (!ok) throw Object.assign(new Error(`Kein Zugriff: ${what}`), { statusCode: 403 }); };
  const str = (v: unknown, name: string): string => {
    if (typeof v !== 'string' || !v || v.length > 300) throw Object.assign(new Error(`Parameter ${name} fehlt`), { statusCode: 400 });
    return v;
  };

  app.get('/api/me', async (req) => req.caller);

  // 0.498: VR mit mehreren Personen – eigener Stand rein, die anderen im selben Raum (Anlage) zurück
  const presence = new Presence();
  app.post<{ Body: { room?: string; me?: unknown; leave?: boolean } }>('/api/presence', async (req) => {
    const room = str(req.body?.room, 'room');
    if (!/^[\w-]{1,80}$/.test(room)) throw Object.assign(new Error('room ungültig'), { statusCode: 400 });
    const me = cleanEntry(req.body?.me, Date.now());
    if (!me) throw Object.assign(new Error('me ungültig'), { statusCode: 400 });
    if (req.body?.leave) { presence.leave(room, me.id); return { others: [] }; }
    // Name aus der Anmeldung, nicht vom Gerät (kann sich niemand als jemand anderes ausgeben)
    return { others: presence.put(room, { ...me, name: req.caller!.name || me.name }) };
  });

  app.get<{ Querystring: { col?: string; id?: string } }>('/api/doc', async (req) => {
    const col = str(req.query.col, 'col'); const id = str(req.query.id, 'id');
    need(canRead(req.caller!.role, col), col);
    const seq = await store.currentSeq(); // erst die Änderungsnummer, dann lesen: so geht zwischen beiden nichts verloren
    return { doc: await store.get(col, id), seq };
  });

  app.get<{ Querystring: { col?: string; sort?: string } }>('/api/docs', async (req) => {
    const col = str(req.query.col, 'col');
    need(canRead(req.caller!.role, col), col);
    const seq = await store.currentSeq(); // vor dem Lesen, siehe oben
    return { docs: await store.list(col, req.query.sort === 'updatedAt' ? 'updatedAt' : undefined), seq };
  });

  app.get<{ Querystring: { col?: string } }>('/api/ids', async (req) => {
    const col = str(req.query.col, 'col');
    need(canRead(req.caller!.role, col), col);
    return { ids: await store.ids(col) };
  });

  app.post<{ Body: { ops?: Op[] } }>('/api/apply', async (req) => {
    const ops = req.body?.ops;
    if (!Array.isArray(ops)) throw Object.assign(new Error('ops fehlt'), { statusCode: 400 });
    for (const o of ops) {
      str(o?.col, 'col'); str(o?.id, 'id');
      if (!['set', 'update', 'delete'].includes(o.op)) throw Object.assign(new Error('Unbekannte Aktion'), { statusCode: 400 });
      need(canWrite(req.caller!.role, o.col), o.col);
    }
    return store.apply(ops);
  });

  app.get<{ Querystring: { since?: string; cols?: string; limit?: string } }>('/api/changes', async (req) => {
    const since = Number(req.query.since ?? 0);
    if (!Number.isFinite(since) || since < 0) throw Object.assign(new Error('since ungültig'), { statusCode: 400 });
    const cols = req.query.cols ? req.query.cols.split(',').filter(Boolean) : undefined;
    const role = req.caller!.role;
    const res = await store.changes(since, cols, Math.min(Number(req.query.limit ?? 500), 1000));
    return { ...res, changes: res.changes.filter((c) => canRead(role, c.col)) };
  });

  // Einmalig/wiederholbar (nur Admin): bestehende Modell-/Hintergrund-Teile ins Blob-Lager verschieben
  app.post('/api/admin/migrate-blobs', async (req) => {
    need(req.caller!.role === 'admin', 'admin');
    return store.migrateBlobs();
  });

  return app;
}

export async function main() {
  const kind = (process.env.DB_KIND ?? 'mssql') as DbKind;
  const db = createDb(kind);
  await migrate(db, kind);
  const app = buildApp({
    db,
    auth: authenticatorFor(process.env.AUTH_MODE ?? 'lockdown'),
    blobs: blobStoreFromEnv(),
    allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean),
  });
  await app.listen({ port: Number(process.env.PORT ?? 80), host: '0.0.0.0' });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
