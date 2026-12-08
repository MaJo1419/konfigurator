
// ---------- 0.427: Koordinatensysteme aus dem Solid-Edge-GLB ----------
// Solid Edge schreibt die KS der Baugruppe (z. B. „ksy-flincky“) nicht ins STEP, wohl aber ins GLB.
// Wird ein GLB zusammen mit der STEP-Datei geladen, kommen die KS aus dem GLB (Form weiter aus dem STEP).
// Ein KS ist im GLB ein benannter Knoten ohne Netz und ohne Unterknoten, „ksy-flincky“ auch mit.
// Gleiche Namensregel wie im Konfigurator (domain/catalog.ts isZeroFrame): nicht z. B. ein Bauteil „ksy-flienky test“.
const isZeroKs = (nm) => /^ksy-flie?nc?ky(?:[-:.#]?\d+)?$/.test(nm.trim().toLowerCase().replace(/[\s_]+/g, '-'));
function glbJson(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('Keine GLB-Datei');
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len)));
}
function nodeLocal(n) {
  if (n.matrix) return new THREE.Matrix4().fromArray(n.matrix);
  const t = n.translation || [0, 0, 0], r = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
  return new THREE.Matrix4().compose(new THREE.Vector3(...t), new THREE.Quaternion(...r), new THREE.Vector3(...s));
}
function glbFrames(buf, fileName) {
  const j = glbJson(buf), nodes = j.nodes || [], out = [];
  const roots = (j.scenes && j.scenes[j.scene || 0] && j.scenes[j.scene || 0].nodes) || nodes.map((_, i) => i);
  const walk = (i, parent) => {
    const n = nodes[i]; if (!n) return;
    const W = parent.clone().multiply(nodeLocal(n));
    const name = (n.name || '').trim();
    const leaf = n.mesh == null && !(n.children && n.children.length);
    if (name && (leaf || isZeroKs(name))) {
      const e = W.elements; // Spalten; glTF m, Y oben → CAD mm, Z oben: (x, -z, y)
      const cad = (x, y, z) => [x, -z, y];
      const nrm = (v) => { const l = Math.hypot(...v) || 1; return v.map(a => a / l); };
      const x = nrm(cad(e[0], e[1], e[2])), z0 = nrm(cad(e[8], e[9], e[10]));
      const d = x[0] * z0[0] + x[1] * z0[1] + x[2] * z0[2];
      const z = nrm([z0[0] - d * x[0], z0[1] - d * x[1], z0[2] - d * x[2]]);
      const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      const o = cad(e[12] * 1000, e[13] * 1000, e[14] * 1000);
      const m = [x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2], 0, 0, 0, 1];
      out.push({ name, m, ...matToTQ(m), path: [], src: fileName });
    }
    for (const c of n.children || []) walk(c, W);
  };
  for (const r of roots) walk(r, new THREE.Matrix4());
  return out.slice(0, 500);
}
let glbKs = [];
async function readGlbKs(files) {
  glbKs = [];
  for (const f of files) {
    try { glbKs.push(...glbFrames(new Uint8Array(await f.arrayBuffer()), f.name)); }
    catch (e) { console.warn('KS aus GLB nicht lesbar', f.name, e); toast(f.name + ': Koordinatensysteme nicht lesbar (' + (e.message || e) + ')', 8000); }
  }
}
function mergeGlbKs() {
  if (!glbKs.length) return;
  const have = new Set(state.frames.map(f => f.name.toLowerCase()));
  const add = glbKs.filter(f => !have.has(f.name.toLowerCase()));
  state.frames.push(...add);
  const zero = add.find(f => isZeroKs(f.name));
  toast(add.length + (add.length === 1 ? ' Koordinatensystem' : ' Koordinatensysteme') + ' aus dem GLB übernommen' + (zero ? ', darunter „' + zero.name + '“.' : '. Kein „ksy-flincky“ dabei.'), 7000);
}

// ksy-flincky aus Teilen: steht es auf der obersten Ebene, gilt nur das. Sonst das am höchsten liegende
// (kürzester Pfad, z. B. ein Hilfsteil direkt in der Baugruppe); stecken mehrere gleich hoch, das erste mit Hinweis.
function pickZeroKs(list) {
  const top = list.filter(c => !c.path.length), deep = list.filter(c => c.path.length);
  if (top.some(c => isZeroKs(c.name)) || !deep.length) return top;
  const min = Math.min(...deep.map(c => c.path.length));
  const best = deep.filter(c => c.path.length === min);
  const z = best[0];
  setTimeout(() => toast('„' + z.name + '“ aus dem Teil „' + z.path.join(' / ') + '“ übernommen' + (best.length > 1 ? ' (' + best.length + ' gefunden, das erste gilt)' : '') + '.', 8000), 0);
  return top.concat([z]);
}
