/**
 * Animation (0.144): Abspielleiste im Konfigurator.
 * Stämme laufen im Takt (Stammlänge + Lücke bei Vorschub) über den Weg, den die Kette vorgibt.
 * An Hauptmaschinen mit Bearbeitung (Admin → Assets → Maschine → Reiter „Bearbeitung“) ändert sich der Querschnitt.
 */
import type { PlantScene } from '@/render3d/plant-scene';
import type { LogAnimation } from '@/render3d/log-animation';
import { buildPath, cleanSim, logPeriod, logsAt, mainLine, type FlowPath, type SimSettings } from '@/domain/simulation/flow';
import type { ProcessDef } from '@/domain/simulation/process';
import type { LineInfo } from '@/domain/catalog';
import { esc } from '@/ui/dom';

export interface AnimationOpts {
  host: HTMLElement;
  scene: PlantScene;
  /** gespeicherte Einstellungen der Anlage + Verkaufs-Infos (für Standardwerte) */
  stored(): { sim?: Partial<SimSettings>; line?: LineInfo };
  processOf(uid: string): ProcessDef | undefined;
  categoryOf(uid: string): string | undefined;
  save(sim: Partial<SimSettings>): void;
  onClose(): void;
}

export interface AnimationBar { close(): void }

const TEMPOS = [1, 2, 5, 10, 20];
const fmt = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });

export async function openAnimation(o: AnimationOpts): Promise<AnimationBar> {
  const { createLogAnimation } = await import('@/render3d/log-animation');
  const anim: LogAnimation = createLogAnimation();
  o.scene.setLayer(anim.group);

  let s: SimSettings = cleanSim(o.stored().sim, o.stored().line);
  let playing = true, t = 0, tempo = 1, follow = false, followN = -1;
  let path: FlowPath | null = null, key = '', autoHeight = 800, sinceCheck = 1;

  const bar = document.createElement('section');
  bar.className = 'anim-bar';
  bar.setAttribute('aria-label', 'Animation');
  bar.innerHTML = `
    <div class="anim-row">
      <button type="button" class="pill-btn round" data-a="play" title="Abspielen / Anhalten (Leertaste)" aria-label="Abspielen oder anhalten">⏸</button>
      <button type="button" class="pill-btn round" data-a="restart" title="Von vorn" aria-label="Von vorn">⏮</button>
      <label class="anim-f" title="Zeitraffer">Tempo <select data-tempo>${TEMPOS.map((x) => `<option value="${x}">×${x}</option>`).join('')}</select></label>
      <label class="anim-chk" title="Kamera fährt mit dem Stamm mit"><input type="checkbox" data-follow /> Kamera folgt</label>
      <span class="anim-info muted" data-info></span>
      <button type="button" class="pill-btn round" data-a="more" title="Werte: Vorschub, Stamm, Lücke, Förderhöhe" aria-label="Werte einstellen" aria-expanded="false">⚙</button>
      <button type="button" class="pill-btn round" data-a="close" title="Animation beenden" aria-label="Animation beenden">✕</button>
    </div>
    <div class="anim-row anim-vals" data-vals hidden>
      <label class="anim-f">Vorschub <input type="number" inputmode="decimal" min="1" step="1" data-k="feed" /> m/min</label>
      <label class="anim-f">Stammlänge <input type="number" inputmode="decimal" min="0.5" step="0.1" data-k="length" data-scale="1000" /> m</label>
      <label class="anim-f">Ø Stockende <input type="number" inputmode="numeric" min="50" step="10" data-k="diaButt" /> mm</label>
      <label class="anim-f">Ø Zopf <input type="number" inputmode="numeric" min="50" step="10" data-k="diaTop" /> mm</label>
      <label class="anim-f">Stammlücke <input type="number" inputmode="decimal" min="0" step="0.1" data-k="gap" data-scale="1000" /> m</label>
      <label class="anim-f" title="Höhe, auf der der Stamm liegt (über dem Einfügepunkt). Leer = automatisch: Oberkante der Fördertechnik">Förderhöhe <input type="number" inputmode="numeric" min="0" step="10" data-k="height" /> mm</label>
    </div>`;
  o.host.append(bar);
  const $ = <T extends HTMLElement>(q: string) => bar.querySelector<T>(q)!;
  const info = $('[data-info]');

  const fill = () => {
    bar.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) => {
      const k = inp.dataset.k as keyof SimSettings, sc = Number(inp.dataset.scale ?? 1);
      const v = s[k];
      inp.value = v === undefined ? '' : String(Math.round((v / sc) * 1000) / 1000);
      if (k === 'height') inp.placeholder = `auto ${fmt(autoHeight, 0)}`;
    });
  };
  fill();

  let saveTimer = 0, unsaved = false;
  bar.addEventListener('change', (e) => {
    const el = e.target as HTMLElement;
    if (el.matches('[data-tempo]')) { tempo = Number((el as HTMLSelectElement).value) || 1; return; }
    if (el.matches('[data-follow]')) { follow = (el as HTMLInputElement).checked; followN = -1; if (!follow) o.scene.follow(null); return; }
    if (!el.matches('[data-k]')) return;
    const next: Partial<SimSettings> = {};
    bar.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) => {
      const k = inp.dataset.k as keyof SimSettings, sc = Number(inp.dataset.scale ?? 1);
      const raw = inp.value.trim().replace(',', '.');
      if (raw !== '') next[k] = Number(raw) * sc;
    });
    s = cleanSim(next, o.stored().line);
    fill();
    key = ''; // Weg/Bearbeitung neu aufbauen
    clearTimeout(saveTimer);
    unsaved = true;
    saveTimer = window.setTimeout(() => { unsaved = false; o.save({ ...s }); }, 500);
  });
  const setPlay = (on: boolean) => { playing = on; $('[data-a=play]').textContent = on ? '⏸' : '▶'; };
  bar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'play') setPlay(!playing);
    else if (a === 'restart') { t = 0; followN = -1; }
    else if (a === 'more') { const v = $('[data-vals]'); v.hidden = !v.hidden; b.setAttribute('aria-expanded', String(!v.hidden)); }
    else if (a === 'close') close();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || (e.target as HTMLElement).closest('input, select, textarea')) return;
    e.preventDefault();
    setPlay(!playing);
  };
  document.addEventListener('keydown', onKey);

  /** Weg aus der Kette (alle halbe Sekunde prüfen – Maschinen können verschoben, getauscht, eingestellt werden) */
  function rebuild() {
    const items = o.scene.flowItems();
    const stations = mainLine(items);
    const tops = stations.map((st) => items.find((i) => i.uid === st.uid))
      .filter((i) => i && o.categoryOf(i.uid) === 'FT' && (i.top ?? 0) > 0).map((i) => i!.top!).sort((a, b) => a - b);
    autoHeight = tops.length ? Math.round(tops[Math.floor(tops.length / 2)]) : 800;
    const proc = new Map(stations.map((st) => [st.uid, o.processOf(st.uid)]));
    const k = JSON.stringify([stations, s, autoHeight, [...proc]]);
    if (k === key) return;
    key = k;
    path = buildPath(stations);
    anim.setLine(path, proc, s, s.height ?? autoHeight);
    fill();
  }

  o.scene.onFrame((dt) => {
    sinceCheck += dt;
    if (sinceCheck > 0.5) { sinceCheck = 0; rebuild(); }
    if (!path || path.length <= 0) { anim.draw([]); info.textContent = 'Noch keine Maschinen in der Anlage'; return; }
    if (playing) t += dt * tempo;
    const logs = logsAt(s, path.length, t);
    anim.draw(logs);
    if (follow) {
      let c = anim.centerOf(logs, followN);
      if (!c && logs.length) { followN = logs[logs.length - 1].n; c = anim.centerOf(logs, followN); }
      o.scene.follow(c);
    }
    const T = logPeriod(s);
    info.innerHTML = `Takt <b>${esc(fmt(T))} s</b> · ${esc(fmt(60 / T))} Stämme/min · ${esc(fmt(path.length / 1000))} m Weg`;
  });

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(saveTimer);
    if (unsaved) o.save({ ...s });
    document.removeEventListener('keydown', onKey);
    o.scene.onFrame(null);
    o.scene.follow(null);
    o.scene.setLayer(null);
    anim.dispose();
    bar.remove();
    o.onClose();
  }
  return { close };
}
