/**
 * 0.302 (Basti): Statusleiste unten wie in CAD-Programmen (Siemens NX, SolidWorks …):
 * zeigt Auswahl, Ansicht, Raster, Anzahl Elemente, Tastenhinweise und die Version.
 * Reine Anzeige – keine Bedienung, ändert nichts an der Anlage.
 */
import { esc } from './dom';

export type StatusKey = 'sel' | 'view' | 'grid' | 'count' | 'mode' | 'hint';

export interface StatusBar {
  el: HTMLElement;
  set(key: StatusKey, text: string, title?: string): void;
}

const FIELDS: { key: StatusKey; label: string; grow?: boolean }[] = [
  { key: 'sel', label: 'Auswahl', grow: true },
  { key: 'mode', label: '' },
  { key: 'view', label: 'Ansicht' },
  { key: 'grid', label: 'Raster' },
  { key: 'count', label: 'Elemente' },
  { key: 'hint', label: '' },
];

/** Baut die Leiste (HTML) – wird mit `bindStatusBar` an die Seite gehängt. */
/** `lead`: Bedien-/Statusfelder ganz links (0.470: Speicherstand + Datenbank) */
export function statusBarHtml(lead = ''): string {
  return `<footer class="cad-status" data-status aria-label="Statusleiste">
    ${lead}
    ${FIELDS.map((f) => `<span class="st-f${f.grow ? ' grow' : ''}" data-st="${f.key}">${f.label ? `<i>${esc(f.label)}</i>` : ''}<b></b></span>`).join('')}
    <span class="st-f st-ver" title="Anlagen-Konfigurator · Version ${__APP_VERSION__}">v${__APP_VERSION__}</span>
  </footer>`;
}

export function bindStatusBar(root: ParentNode): StatusBar {
  const el = root.querySelector<HTMLElement>('[data-status]')!;
  const last = new Map<StatusKey, string>();
  return {
    el,
    set(key, text, title) {
      const f = el.querySelector<HTMLElement>(`[data-st="${key}"]`);
      if (!f) return;
      f.hidden = !text;
      if (last.get(key) === text) return;
      last.set(key, text);
      f.querySelector('b')!.textContent = text;
      if (title !== undefined) f.title = title;
    },
  };
}
