import { describe, expect, it } from 'vitest';
import { Presence, PRESENCE_TTL, cleanEntry } from '../src/presence.js';
import { authenticatorFor } from '../src/auth.js';
import { migrate } from '../src/db.js';
import { buildApp } from '../src/server.js';
import { memoryDb } from './pglite.js';

const e = (id: string, at: number) => cleanEntry({ id, name: id, head: [0, 0, 1600, 0], hands: [[1, 2, 3], null] }, at)!;

describe('Presence (0.498)', () => {
  it('gibt die anderen im Raum zurück, nicht sich selbst; alte verschwinden', () => {
    const p = new Presence();
    expect(p.put('a', e('anna', 0))).toEqual([]);
    expect(p.put('a', e('bert', 100)).map((x) => x.id)).toEqual(['anna']);
    expect(p.put('b', e('carl', 100))).toEqual([]);
    expect(p.put('a', e('bert', PRESENCE_TTL + 50)).map((x) => x.id)).toEqual([]);
  });
  it('prüft Eingaben', () => {
    expect(cleanEntry({ id: 'x', head: [0, 0, 0, 0] }, 0)).toBeNull();
    expect(cleanEntry({ id: 'abcd', head: [0, 0, 'x', 0] }, 0)).toBeNull();
    expect(cleanEntry({ id: 'abcd', head: [0, 0, 0, 0], hands: [[1, 2], 'x'] }, 0)?.hands).toEqual([null, null]);
  });
  it('Route /api/presence mit Namen aus der Anmeldung', async () => {
    const db = await memoryDb();
    await migrate(db, 'postgres');
    const app = buildApp({ db, auth: authenticatorFor('dev') });
    const post = (name: string, id: string) => app.inject({ method: 'POST', url: '/api/presence', headers: { 'x-dev-role': 'editor', 'x-dev-name': name, 'content-type': 'application/json' },
      payload: JSON.stringify({ room: 'anl1', me: { id, name: 'falsch', head: [1, 2, 3, 0], hands: [] } }) });
    await post('Anna', 'dev-anna');
    const r = await post('Bert', 'dev-bert');
    expect(r.statusCode).toBe(200);
    expect(r.json().others).toHaveLength(1);
    expect(r.json().others[0].name).toBe('Anna');
    const bad = await app.inject({ method: 'POST', url: '/api/presence', headers: { 'x-dev-role': 'editor', 'content-type': 'application/json' }, payload: JSON.stringify({ room: 'a b', me: {} }) });
    expect(bad.statusCode).toBe(400);
  });
});
