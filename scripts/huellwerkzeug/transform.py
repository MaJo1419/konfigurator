# Baut aus Bastis Hüllmodell-Werkzeug.html die Seite public/huellwerkzeug/index.html:
# Bibliotheken lokal statt CDN, Einbettung in den Konfigurator (embed.js), KS aus GLB (glbks.js).
# Aufruf: python3 scripts/huellwerkzeug/transform.py <Hüllmodell-Werkzeug.html> public/huellwerkzeug/index.html
import sys, os
here = os.path.dirname(os.path.abspath(__file__))
src, dst = sys.argv[1], sys.argv[2]
embed = os.path.join(here, 'embed.js')
s = open(src, encoding='utf-8').read()
def rep(a, b, n=None):
    global s
    c = s.count(a)
    assert c >= 1 and (n is None or c == n), (a, c)
    s = s.replace(a, b)
rep('<link rel="preconnect" href="https://fonts.googleapis.com">\n', '')
rep('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap">\n', '')
rep('<meta name="claude:viewport-fit-sides" content="cover">\n', '')
OC = 'https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/'
rep('<script src="' + OC + 'occt-import-js.js"></script>', '<script src="./vendor/occt/occt-import-js.js"></script>', 1)
# Wasm im Hauptfenster: relativ zur Seite
rep("'" + OC + "occt-import-js.wasm' : f });", "new URL('./vendor/occt/occt-import-js.wasm', location.href).href : f });", 1)
# Hintergrund-Thread läuft aus einer Blob-Adresse → absolute Adressen einsetzen
rep(OC, '__OCCT_BASE__', 2)
rep("new Blob([window.__WORKER_SRC]", "new Blob([window.__WORKER_SRC.split('__OCCT_BASE__').join(new URL('./vendor/occt/', location.href).href)]", 1)
rep('"three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"', '"three": "./vendor/three/build/three.module.js"', 1)
rep('"three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"', '"three/addons/": "./vendor/three/addons/"', 1)
rep("'https://cdn.jsdelivr.net/npm/meshoptimizer@0.21.0/meshopt_simplifier.module.js'", "'./vendor/meshoptimizer/meshopt_simplifier.module.js'", 1)
rep("'https://cdn.jsdelivr.net/npm/meshoptimizer@0.21.0/meshopt_encoder.module.js'", "'./vendor/meshoptimizer/meshopt_encoder.module.js'", 1)
rep("'https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js'", "'./vendor/fflate/browser.js'", 1)
rep("  flInit();\n  busy();\n}\nasync function loadFileList", "  flInit();\n  window.__hmAfterLoad?.();\n  busy();\n}\nasync function loadFileList", 1)
rep("\nloadSample();\nwindow.__hm = ", "\n" + open(embed, encoding='utf-8').read() + "\nwindow.__hm = ", 1)
# 0.427: KS aus dem Solid-Edge-GLB (STEP + GLB zusammen laden)
rep('accept=".stp,.step,.igs,.iges,.brep,.brp"', 'accept=".stp,.step,.igs,.iges,.brep,.brp,.glb"', 1)
rep("""async function loadFileList(files) {
  files = [...files].filter(f => /\\.(stp|step|igs|iges|brep|brp)$/i.test(f.name));""", """async function loadFileList(files) {
  const glbs = [...files].filter(f => /\\.glb$/i.test(f.name));
  files = [...files].filter(f => /\\.(stp|step|igs|iges|brep|brp)$/i.test(f.name));
  if (files.length) await readGlbKs(glbs);""", 1)
rep("""  state.manual = new Map(); state.colors = new Map(); state.result = null; state.selType = null; state.filled = new Map();""", """  mergeGlbKs();
  state.manual = new Map(); state.colors = new Map(); state.result = null; state.selType = null; state.filled = new Map();""", 1)
rep("<strong>STEP-Datei hier ablegen</strong> oder klicken zum Auswählen<br>", "<strong>STEP-Datei hier ablegen</strong> oder klicken zum Auswählen<br><span class='note'>Nullpunkt <b>ksy-flincky</b>: Solid Edge schreibt KS einer Baugruppe nicht ins STEP, die eines Teils schon. Also ein kleines Teil mit ksy-flincky an den Nullpunkt der Baugruppe setzen. Oder STEP <b>und</b> ein GLB aus Solid Edge zusammen auswählen (Strg).</span><br>", 1)
rep("\nwindow.__hm = ", "\n" + open(os.path.join(here, 'glbks.js'), encoding='utf-8').read() + "\nwindow.__hm = ", 1)
# 0.427: ksy-flincky darf auch in einem Teil/einer Unterbaugruppe stecken (Solid Edge schreibt Baugruppen-KS nicht ins STEP,
# Teil-KS schon) – dann wird es mit seiner Lage in der Baugruppe übernommen; übrige KS weiter nur von der obersten Ebene
rep("    if (!opts.all && up.has(find(owner))) continue;", "    if (!opts.all && up.has(find(owner)) && !(opts.zero && opts.zero(name))) continue;", 1)
rep("for (const c of stepCoordSystems(txt)) state.frames.push(", "for (const c of pickZeroKs(stepCoordSystems(txt, { zero: isZeroKs }))) state.frames.push(", 1)
# 0.429: schneller laden – Zwischenspeicher im Browser + mehr Kerne, gleichmäßige Pakete
rep("\nwindow.__hm = ", "\n" + open(os.path.join(here, 'speed.js'), encoding='utf-8').read() + "\nwindow.__hm = ", 1)
rep("({ buf: new Uint8Array(await f.arrayBuffer()), name: f.name })", "({ buf: new Uint8Array(await f.arrayBuffer()), name: f.name, mtime: f.lastModified })", 1)
rep("const SPLIT_MIN = 12e6, SPLIT_BUDGET = 8e6;", "const SPLIT_MIN = 4e6;", 1)
rep("  const maxPar = Math.max(1, Math.min(cores >= 8 ? 4 : 3, cores - 1));", "  const maxPar = hmParallel(cores);\n  const budget = hmBudget(total, maxPar);\n  const fromCache = new Set();", 1)
rep("""      const params = tessParams(buf.byteLength);
      const isStep""", """      const params = tessParams(buf.byteLength);
      const hit = await hmCacheGet(hmCacheKey(list[fi], params));
      if (hit) { fromCache.add(fi); hit.forEach((res) => jobs.push({ fi, name, params, res })); continue; }
      const isStep""", 1)
rep("budget: SPLIT_BUDGET }", "budget }", 1)
rep("""    const runOne = async (i) => {
      const j = jobs[i];
""", """    const runOne = async (i) => {
      const j = jobs[i];
      if (j.res) { results[i] = j.res; done++; upd(); return; }
""", 1)
rep("""    const firstSize = jobs[0].buf.byteLength;""", """    const firstSize = jobs[0].buf ? jobs[0].buf.byteLength : 0;""", 1)
rep("""    var readResults = results;""", """    var readResults = results;
    // frisch gelesene Dateien für das nächste Öffnen merken (vor buildParts, das die Daten weiterverwendet)
    list.forEach((f, fi) => {
      if (fromCache.has(fi)) return;
      hmCachePut(hmCacheKey(f, jobs.find((j) => j.fi === fi).params), results.filter((_, i) => jobs[i].fi === fi));
    });""", 1)
assert 'cdn.jsdelivr.net/npm/three' not in s and 'meshoptimizer@' not in s and 'fflate@' not in s
open(dst, 'w', encoding='utf-8').write(s)
print('ok', s.count('cdn.jsdelivr'))
