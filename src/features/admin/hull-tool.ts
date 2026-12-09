/**
 * 0.422: Bastis Hüllmodell-Werkzeug (public/huellwerkzeug/index.html) im Asset-Reiter „3D-Datei“.
 * Läuft als eigene Seite in einem Rahmen über dem ganzen Fenster; Austausch per postMessage (gleiche Herkunft):
 *   Werkzeug → hm-ready, Konfigurator → hm-init { settings, theme }, Werkzeug → hm-done { glb, step, name, settings }.
 */
import { esc } from '@/ui/dom';
import { currentTheme } from '@/ui/theme';

export interface HullResult {
  /** GLB (+ STEP), fertig für den normalen Modell-Upload */
  files: File[];
  /** Einstellungen des Werkzeugs als JSON (je Asset gemerkt) */
  settings: string;
}

let open: HTMLElement | null = null;

export function openHullTool(o: {
  assetName: string; settings?: string; onDone: (r: HullResult) => Promise<void> | void;
  /** 0.435 Sammel-Import: nur Einstellungen wählen – Knopf oben „Einstellungen übernehmen“ (ohne Hülle zu erzeugen) */
  onSettings?: (settings: string) => void;
}): void {
  if (open) return;
  const root = document.createElement('div');
  root.className = 'hull-tool';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Hüllmodell-Werkzeug');
  root.innerHTML = `<div class="hull-tool-bar">
      <strong>Hüllmodell erzeugen</strong><span class="muted small">für ${esc(o.assetName)}</span>
      <span class="grow"></span>
      ${o.onSettings ? '<button type="button" class="btn accent" data-take-settings title="Die eingestellten Werte für alle Dateien des Sammel-Imports nehmen">✓ Einstellungen übernehmen</button>' : ''}
      <button type="button" class="btn ghost" data-close title="Werkzeug schließen, nichts wird gespeichert">✕ Schließen</button>
    </div>
    <iframe title="Hüllmodell-Werkzeug" src="/huellwerkzeug/index.html?embed=1&v=${encodeURIComponent(__APP_VERSION__)}"></iframe>`;
  document.body.append(root);
  open = root;
  const frame = root.querySelector('iframe')!;

  const close = () => { window.removeEventListener('message', onMsg); root.remove(); open = null; };
  root.querySelector('[data-close]')!.addEventListener('click', close);
  root.querySelector('[data-take-settings]')?.addEventListener('click', () => frame.contentWindow?.postMessage({ type: 'hm-get-settings' }, location.origin));

  async function onMsg(ev: MessageEvent) {
    if (ev.origin !== location.origin || ev.source !== frame.contentWindow) return;
    const m = ev.data as { type?: string; glb?: Uint8Array; step?: Uint8Array | null; name?: string; settings?: unknown };
    if (m.type === 'hm-ready') {
      let settings: unknown = null;
      try { settings = o.settings ? JSON.parse(o.settings) : null; } catch { settings = null; }
      frame.contentWindow?.postMessage({ type: 'hm-init', settings, theme: currentTheme() }, location.origin);
    } else if (m.type === 'hm-settings' && o.onSettings) {
      close();
      o.onSettings(JSON.stringify(m.settings ?? null));
    } else if (m.type === 'hm-done' && m.glb) {
      const name = (m.name || 'huellmodell').replace(/[\\/:*?"<>|]/g, '_');
      const files = [new File([m.glb as BlobPart], `${name}.glb`, { type: 'model/gltf-binary' })];
      if (m.step) files.push(new File([m.step as BlobPart], `${name}.stp`, { type: 'application/step' }));
      close();
      await o.onDone({ files, settings: JSON.stringify(m.settings ?? null) });
    }
  }
  window.addEventListener('message', onMsg);
}


/**
 * 0.435 (Basti): Sammel-Import – das Werkzeug läuft sichtbar in einem Rahmen (z. B. im Import-Fenster) und wandelt
 * eine STEP-Datei nach der anderen mit denselben Einstellungen um.
 */
export class HullBatch {
  readonly frame: HTMLIFrameElement;
  private ready: Promise<void>;
  private seq = 0;
  private waiting = new Map<number, { ok: (r: HullResult) => void; err: (e: Error) => void }>();
  private onMsg = (ev: MessageEvent) => {
    if (ev.origin !== location.origin || ev.source !== this.frame.contentWindow) return;
    const m = ev.data as { type?: string; id?: number; glb?: Uint8Array; step?: Uint8Array | null; settings?: unknown; message?: string };
    if (m.type === 'hm-ready') { this.readyOk(); return; }
    const w = m.id !== undefined ? this.waiting.get(m.id) : undefined;
    if (!w) return;
    this.waiting.delete(m.id!);
    if (m.type === 'hm-batch-done' && m.glb) {
      const files = [new File([m.glb as BlobPart], 'huellmodell.glb', { type: 'model/gltf-binary' })];
      if (m.step) files.push(new File([m.step as BlobPart], 'huellmodell.stp', { type: 'application/step' }));
      w.ok({ files, settings: JSON.stringify(m.settings ?? null) });
    } else w.err(new Error(m.message || 'Umwandlung fehlgeschlagen'));
  };
  private readyOk: () => void = () => {};
  private win: Window;

  constructor(host: HTMLElement) {
    this.frame = document.createElement('iframe');
    this.frame.title = 'Hüllmodell-Werkzeug (Sammel-Import)';
    this.frame.className = 'hull-batch-frame';
    this.ready = new Promise((r) => { this.readyOk = r; });
    // Fenster kann auch in der Funktionszentrale (zweiter Bildschirm) offen sein
    this.win = host.ownerDocument.defaultView ?? window;
    this.win.addEventListener('message', this.onMsg);
    this.frame.src = `/huellwerkzeug/index.html?embed=1&v=${encodeURIComponent(__APP_VERSION__)}`;
    host.append(this.frame);
  }

  /** Eine STEP-Datei umwandeln (settings = JSON aus dem Werkzeug, null = Standard des Werkzeugs) */
  async convert(step: File, settings: string | null): Promise<HullResult> {
    await this.ready;
    const id = ++this.seq;
    let parsed: unknown = null;
    try { parsed = settings ? JSON.parse(settings) : null; } catch { parsed = null; }
    return new Promise((ok, err) => {
      this.waiting.set(id, { ok, err });
      this.frame.contentWindow?.postMessage({ type: 'hm-batch', id, files: [step], settings: parsed, theme: currentTheme() }, location.origin);
    });
  }

  dispose(): void {
    this.win.removeEventListener('message', this.onMsg);
    for (const w of this.waiting.values()) w.err(new Error('abgebrochen'));
    this.waiting.clear();
    this.frame.remove();
  }
}
