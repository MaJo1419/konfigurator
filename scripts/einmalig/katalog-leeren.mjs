// Einmalig: löscht alle Assets (inkl. 3D-Dateien), NGO, Infofelder und Asset-Zähler.
// Kategorien, Typen, Anlagen (projects) und Zugangsdaten bleiben unangetastet.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp({ credential: applicationDefault(), projectId: 'konfigurator-74aa5' });
const db = getFirestore();
const dryRun = process.env.DRY_RUN === '1';

const count = async (c) => (await db.collection(c).count().get()).data().count;
const report = async (label) => {
  console.log(`--- ${label} ---`);
  for (const c of ['assets', 'ngos', 'fieldDefs', 'counters', 'modelFiles', 'categories', 'assetTypes', 'projects', 'templates']) {
    console.log(c.padEnd(12), await count(c));
  }
};

await report('vorher');
const assets = (await db.collection('assets').get()).docs;
console.log('Assets:', assets.map((d) => `${d.id} ${d.get('name') ?? ''}`).join(' | '));
const ids = new Set(assets.map((d) => d.id));
const projects = (await db.collection('projects').get()).docs;
for (const p of projects) {
  const s = JSON.stringify(p.data());
  const used = [...ids].filter((id) => s.includes(id));
  console.log(`Anlage ${p.id} "${p.get('name') ?? ''}": verweist auf ${used.length} Assets`);
}

if (!dryRun) {
  for (const c of ['assets', 'ngos', 'fieldDefs', 'counters', 'modelFiles']) {
    await db.recursiveDelete(db.collection(c));
  }
  await report('nachher');
}
