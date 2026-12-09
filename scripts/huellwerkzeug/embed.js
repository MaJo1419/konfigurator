
// ---------- 0.422: eingebettet im Konfigurator (Admin → Asset → 3D-Datei) ----------
// Der Konfigurator öffnet das Werkzeug in einem Rahmen. Einstellungen kommen je Asset von dort,
// „Fertig“ schickt GLB + STEP zurück, statt herunterzuladen.
const EMBED = window.parent !== window && new URLSearchParams(location.search).has('embed');
const SETTING_IDS = ['tess', 'sizeOn', 'minDiag', 'normOn', 'cableOn', 'slenderOn', 'minVol', 'normRe', 'cableRe', 'slender', 'mustList', 'keepRe',
  'perPart', 'preset', 'mode', 'split', 'fillCyl', 'holeD', 'colOrig', 'colOne', 'oneColor', 'voxel', 'tol', 'smooth', 'exGlb', 'exKs', 'exStep', 'quant', 'mopt', 'normals'];
const partKey = (p) => p.path.concat([p.name]).join('/');
function collectSettings() {
  const form = {};
  for (const id of SETTING_IDS) { const el = $(id); if (!el) continue; form[id] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value; }
  let floor = null; try { floor = JSON.parse(localStorage.getItem(flKey_()) || 'null'); } catch (e) { floor = null; }
  const parts = {};
  for (const [id, v] of state.manualPart) { const p = state.parts[id]; if (p) parts[partKey(p)] = v; }
  return { v: 1, form, floor, parts };
}
function setForm(form, ids) {
  for (const id of ids) {
    const el = $(id); if (!el || !(id in form)) continue;
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!form[id]; else el.value = form[id];
    if (id !== 'preset' && !['voxel', 'tol', 'smooth', 'holeD'].includes(id)) el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
let embedSettings = null;
function applyAfterLoad() {
  const s = embedSettings; if (!s) return;
  if (s.floor) { try { localStorage.setItem(flKey_(), JSON.stringify(s.floor)); } catch (e) {} flInit(); }
  if (s.form) setForm(s.form, SETTING_IDS.filter(id => id !== 'tess'));
  if (s.parts) {
    const byKey = new Map(state.parts.map(p => [partKey(p), p]));
    for (const [k, v] of Object.entries(s.parts)) { const p = byKey.get(k); if (p) state.manualPart.set(p.id, v); }
  }
  refilter(true); updateGridInfo(); updateSteps();
  toast('Einstellungen dieses Assets übernommen.', 3000);
}
if (EMBED) {
  document.documentElement.classList.add('embedded');
  $('sample').hidden = true;
  $('dl').textContent = 'Fertig – ins Asset übernehmen';
  $('dl').onclick = () => {
    const R = state.result; if (!R || state.stale) return;
    const glb = R.glb.slice(), step = $('exStep').checked && R.step ? R.step.slice() : null;
    const base = ($('fname').value || 'huellmodell').replace(/[\\/:*?"<>|]/g, '_');
    window.parent.postMessage({ type: 'hm-done', name: base, glb, step, settings: collectSettings() }, location.origin, [glb.buffer, ...(step ? [step.buffer] : [])]);
    $('dlInfo').textContent = 'An das Asset übergeben …';
  };
  window.__hmAfterLoad = applyAfterLoad;
  window.addEventListener('message', (ev) => {
    if (ev.origin !== location.origin || ev.source !== window.parent) return;
    const m = ev.data || {};
    if (m.type === 'hm-init') {
      if (m.theme) document.documentElement.setAttribute('data-theme', m.theme);
      embedSettings = m.settings || null;
      if (embedSettings?.form) setForm(embedSettings.form, ['tess']);
      // STEP der Hülle ist rund 20× größer als das GLB (Dreiecke als Flächen) – im Konfigurator erst auf Wunsch.
      // Koordinatensysteme (ksy-flincky) stehen auch im GLB.
      if (!embedSettings?.form || !('exStep' in embedSettings.form)) $('exStep').checked = false;
    }
  });
  // 0.435 (Basti): Sammel-Import – der Konfigurator schickt je Asset eine STEP-Datei mit den Einstellungen des Imports,
  // das Werkzeug liest sie, erzeugt die Hülle und schickt GLB (+ STEP) zurück. Boden und einzelne Teile gehören zu einer
  // Datei und werden hier nicht übernommen; „Ziel“ (Ausgewogen …) rechnet das Raster je Modell neu.
  let lastErr = null;
  const showErr0 = showErr;
  showErr = (err) => { lastErr = err; showErr0(err); };
  window.addEventListener('message', async (ev) => {
    if (ev.origin !== location.origin || ev.source !== window.parent) return;
    const m = ev.data || {};
    if (m.type === 'hm-get-settings') { window.parent.postMessage({ type: 'hm-settings', settings: collectSettings() }, location.origin); return; }
    if (m.type !== 'hm-batch') return;
    const reply = (msg, tr) => window.parent.postMessage({ ...msg, id: m.id }, location.origin, tr || []);
    try {
      lastErr = null;
      if (m.theme) document.documentElement.setAttribute('data-theme', m.theme);
      const form = m.settings?.form || null;
      embedSettings = form ? { form } : null;
      if (form) setForm(form, ['tess']);
      if (!form || !('exStep' in form)) $('exStep').checked = false;
      await loadFileList(m.files || []);
      if (lastErr) throw lastErr;
      if (!state.parts.length) throw new Error('In der Datei wurden keine Teile gefunden.');
      if (PRESETS[$('preset').value]) applyPreset();
      if (!state.parts.some((p) => state.status[p.id]?.keep)) throw new Error('Alle Teile wurden ausgeblendet (z. B. kleiner als die Kleinteil-Grenze) – Einstellungen des Hüllwerkzeugs prüfen.');
      await run();
      if (lastErr) throw lastErr;
      const R = state.result;
      if (!R || state.stale) throw new Error('Das Hüllmodell wurde nicht erzeugt.');
      const glb = R.glb.slice(), step = $('exStep').checked && R.step ? R.step.slice() : null;
      reply({ type: 'hm-batch-done', glb, step, settings: collectSettings() }, [glb.buffer, ...(step ? [step.buffer] : [])]);
    } catch (err) {
      reply({ type: 'hm-batch-error', message: String((err && err.message) || err) });
    }
  });
  window.parent.postMessage({ type: 'hm-ready' }, location.origin);
} else loadSample();
