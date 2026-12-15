// 0.429: schneller laden
// 1) Zwischenspeicher: gelesene STEP-Dateien bleiben im Browser (IndexedDB). Dieselbe Datei
//    (Name + Größe + Änderungsdatum + Feinheit) ist beim nächsten Öffnen sofort da.
const HM_CACHE_MAX = 3;            // so viele Dateien merken
const HM_CACHE_MAX_BYTES = 600e6;  // größere Ergebnisse nicht speichern
function hmDb() {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  return hmDb.p || (hmDb.p = new Promise((res) => {
    const r = indexedDB.open('huellwerkzeug-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('reads');
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
    r.onblocked = () => res(null);
  }));
}
function hmCacheKey(f, params) {
  return [f.name, f.buf.byteLength, f.mtime || 0, JSON.stringify(params)].join('|');
}
async function hmCacheGet(key) {
  try {
    const db = await hmDb(); if (!db) return null;
    return await new Promise((res) => {
      const r = db.transaction('reads').objectStore('reads').get(key);
      r.onsuccess = () => res(r.result && r.result.list || null);
      r.onerror = () => res(null);
    });
  } catch (e) { return null; }
}
function hmResBytes(list) {
  let b = 0;
  for (const res of list) for (const m of res.meshes || []) {
    for (const k of ['position', 'normal']) b += m.attributes?.[k]?.array?.byteLength || 0;
    b += m.index?.array?.byteLength || 0;
  }
  return b;
}
async function hmCachePut(key, list) {
  try {
    if (hmResBytes(list) > HM_CACHE_MAX_BYTES) return;
    const db = await hmDb(); if (!db) return;
    const st = db.transaction('reads', 'readwrite').objectStore('reads');
    st.put({ list, at: Date.now() }, key);
    // älteste Einträge entfernen
    const all = [];
    st.openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (c) { all.push([c.key, c.value.at]); c.continue(); return; }
      all.sort((a, b) => b[1] - a[1]).slice(HM_CACHE_MAX).forEach(([k]) => st.delete(k));
    };
  } catch (e) { console.warn('Zwischenspeicher', e); }
}
// 2) Aufteilen: so viele Pakete, dass alle Kerne gleichmäßig zu tun haben
// je Paket bis ~1 GB Arbeitsspeicher: bei wenig Speicher (navigator.deviceMemory < 8 GB) höchstens 3 gleichzeitig
function hmParallel(cores) {
  const mem = navigator.deviceMemory || 8;
  return Math.max(1, Math.min(6, cores, mem < 8 ? 3 : 6));
}
function hmBudget(total, par) { return Math.max(2e6, Math.min(8e6, total / (2 * par))); }
