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

export function openHullTool(o: { assetName: string; settings?: string; onDone: (r: HullResult) => Promise<void> | void }): void {
  if (open) return;
  const root = document.createElement('div');
  root.className = 'hull-tool';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Hüllmodell-Werkzeug');
  root.innerHTML = `<div class="hull-tool-bar">
      <strong>Hüllmodell erzeugen</strong><span class="muted small">für ${esc(o.assetName)}</span>
      <span class="grow"></span>
      <button type="button" class="btn ghost" data-close title="Werkzeug schließen, nichts wird gespeichert">✕ Schließen</button>
    </div>
    <iframe title="Hüllmodell-Werkzeug" src="/huellwerkzeug/index.html?embed=1&v=${encodeURIComponent(__APP_VERSION__)}"></iframe>`;
  document.body.append(root);
  open = root;
  const frame = root.querySelector('iframe')!;

  const close = () => { window.removeEventListener('message', onMsg); root.remove(); open = null; };
  root.querySelector('[data-close]')!.addEventListener('click', close);

  async function onMsg(ev: MessageEvent) {
    if (ev.origin !== location.origin || ev.source !== frame.contentWindow) return;
    const m = ev.data as { type?: string; glb?: Uint8Array; step?: Uint8Array | null; name?: string; settings?: unknown };
    if (m.type === 'hm-ready') {
      let settings: unknown = null;
      try { settings = o.settings ? JSON.parse(o.settings) : null; } catch { settings = null; }
      frame.contentWindow?.postMessage({ type: 'hm-init', settings, theme: currentTheme() }, location.origin);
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

