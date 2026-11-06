// Einmalig (0.032): Kurzzeichen in Bastis genormter Schreibweise (SE → Se, ZV → Zv).
const { initializeApp, applicationDefault } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
initializeApp(emulator ? { projectId: 'demo-konfigurator' } : { credential: applicationDefault(), projectId: 'konfigurator-74aa5' });
const db = getFirestore();
const MAP = { SE: 'Se', ZV: 'Zv' };
const snap = await db.collection('assets').get();
const w = db.bulkWriter();
const count = {};
for (const d of snap.docs) {
  const k = d.get('kurz');
  if (MAP[k]) { w.update(d.ref, { kurz: MAP[k] }); count[k] = (count[k] ?? 0) + 1; }
}
await w.close();
console.log('geändert:', count);
const after = {};
for (const d of (await db.collection('assets').get()).docs) after[d.get('kurz')] = (after[d.get('kurz')] ?? 0) + 1;
console.log('Kurzzeichen jetzt:', after);
