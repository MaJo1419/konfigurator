// Einmalig (0.031): Assets/Zähler neu, Bastis Maschinenliste mit laufender Nummer 00001… anlegen.
// Reihenfolge wie in der Liste: je Maschinenart erst alle WWR, dann alle WWL.
import { readFileSync } from 'node:fs';

const dryRun = process.env.DRY_RUN === '1';
const CATS = [{ code: 'HM', name: 'Hauptmaschinen', sort: 10 }, { code: 'ZV', name: 'Zuführvorrichtung', sort: 20 }];
const now = Date.now();
const assets = [];
const types = [];
const counters = new Map();
const add = (category, type, name, kurz, wwSeite, description) => {
  const n = (counters.get('global') ?? 0) + 1;
  counters.set('global', n);
  const id = String(n).padStart(5, '0');
  assets.push({ id, category, type, name, kurz, ...(wwSeite ? { wwSeite } : {}), description, price: 0, fields: {}, ngoIds: [], ngoChoices: {}, createdAt: now, updatedAt: now });
};
for (const line of readFileSync(new URL('./liste.txt', import.meta.url), 'utf8').trim().split('\n')) {
  const [category, code, typeName, kurz, names, mode] = line.split('|');
  types.push({ id: `${category}-${code}`, category, code, name: typeName });
  const list = names.split(',').map((x) => { const [name, k] = x.split(':'); return { name, kurz: k ?? kurz }; });
  const sides = mode === '-' ? [null] : ['WWR', 'WWL'];
  for (const s of sides) for (const m of list) add(category, code, m.name, m.kurz, s, '');
  if (mode === 'EXTRA') {
    let nr = 235;
    for (const s of sides) for (const m of list) add(category, code, m.name, m.kurz, s, `vor CSMK 285/${nr++}`);
  }
}
console.log('Maschinen:', assets.length, 'Maschinenarten:', types.length);
for (const [k, n] of counters) console.log(' ', k, n);
for (const a of assets) console.log([a.id, a.kurz, a.name, a.wwSeite].filter(Boolean).join('-').padEnd(32), a.description);

if (process.env.NUR_LISTE) process.exit(0);
const { initializeApp, applicationDefault } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');
initializeApp({ credential: applicationDefault(), projectId: 'konfigurator-74aa5' });
const db = getFirestore();
const cats = (await db.collection('categories').get()).docs;
const oldTypes = (await db.collection('assetTypes').get()).docs;
console.log('Alte Kategorien:', cats.map((d) => d.id).join(', '), '| alte Typen:', oldTypes.map((d) => d.id).join(', '));
console.log('Anlagen:', (await db.collection('projects').get()).docs.map((d) => `${d.id} "${d.get('name')}"`).join(', '));
if (dryRun) process.exit(0);

await db.recursiveDelete(db.collection('projects'));
await db.recursiveDelete(db.collection('assets'));
await db.recursiveDelete(db.collection('counters'));
const w = db.bulkWriter();
for (const d of cats) if (d.id !== 'MG') w.delete(d.ref);
for (const d of oldTypes) if (!d.id.startsWith('MG-')) w.delete(d.ref);
await w.flush();
const w2 = db.bulkWriter();
for (const c of CATS) w2.set(db.doc(`categories/${c.code}`), c);
for (const t of types) w2.set(db.doc(`assetTypes/${t.id}`), t);
for (const a of assets) w2.set(db.doc(`assets/${a.id}`), a);
for (const [k, n] of counters) w2.set(db.doc(`counters/${k}`), { last: n });
await w2.close();
for (const c of ['categories', 'assetTypes', 'assets', 'counters', 'projects']) console.log(c, (await db.collection(c).count().get()).data().count);
