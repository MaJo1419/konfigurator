/**
 * Hell/Dunkel-Umschaltung. Die Wahl wird im Browser gespeichert;
 * ohne gespeicherte Wahl gilt die Einstellung des Geräts.
 */
type Theme = 'light' | 'dark';
const KEY = 'konfigurator.theme';

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch { return null; }
}

/** 0.469 (Basti): NX-Look – ohne gespeicherte Wahl startet die App dunkel (nicht nach Geräteeinstellung) */
export function currentTheme(): Theme {
  return stored() ?? 'dark';
}

export function applyTheme(theme: Theme = currentTheme()): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#1d2128' : '#dfe4ec');
}

export function toggleTheme(): void {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch { /* privater Modus: nur für diese Sitzung */ }
  applyTheme(next);
}

// ---------- 0.469 (Basti): Anzeigegröße für Maus, Tablet, Beamer und 100-Zoll-Touch ----------
export type UiSize = 'klein' | 'normal' | 'gross' | 'praesentation';
export const UI_SIZES: { id: UiSize; label: string }[] = [
  { id: 'klein', label: 'Klein' }, { id: 'normal', label: 'Normal' }, { id: 'gross', label: 'Groß' }, { id: 'praesentation', label: 'Präsentation' },
];
const SIZE_KEY = 'konfigurator.anzeige-groesse';
export function currentSize(): UiSize {
  try { const v = localStorage.getItem(SIZE_KEY); if (UI_SIZES.some((x) => x.id === v)) return v as UiSize; } catch { /* egal */ }
  return 'normal';
}
export function applySize(size: UiSize = currentSize()): void {
  document.documentElement.dataset.uiSize = size;
}
/** nächste Größe: Klein → Normal → Groß → Präsentation → Klein */
export function cycleSize(): UiSize {
  const i = UI_SIZES.findIndex((x) => x.id === currentSize());
  const next = UI_SIZES[(i + 1) % UI_SIZES.length].id;
  try { localStorage.setItem(SIZE_KEY, next); } catch { /* nur diese Sitzung */ }
  applySize(next);
  return next;
}
const sizeLabel = () => UI_SIZES.find((x) => x.id === currentSize())!.label;
export function sizeButtonHtml(): string {
  return `<button type="button" class="icon-btn size-btn" data-size-toggle aria-label="Anzeigegröße wechseln" title="Anzeigegröße: ${sizeLabel()} – antippen = nächste (Klein, Normal, Groß, Präsentation)"><span class="size-aa" aria-hidden="true">A<small>A</small></span></button>`;
}

/** Knopf für die Kopfzeile. */
export function themeButtonHtml(): string {
  return `<button type="button" class="icon-btn" data-theme-toggle aria-label="Hell/Dunkel umschalten" title="Hell/Dunkel umschalten">
    <svg class="i-sun" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
    <svg class="i-moon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>
  </button>`;
}

export function bindThemeButton(scope: ParentNode): void {
  scope.querySelector('[data-theme-toggle]')?.addEventListener('click', toggleTheme);
  scope.querySelectorAll<HTMLElement>('[data-size-toggle]').forEach((b) => b.addEventListener('click', () => {
    const s = cycleSize();
    const l = UI_SIZES.find((x) => x.id === s)!.label;
    document.querySelectorAll<HTMLElement>('[data-size-toggle]').forEach((x) => { x.title = `Anzeigegröße: ${l} – antippen = nächste (Klein, Normal, Groß, Präsentation)`; });
    import('./dom').then((m) => m.toast(`Anzeigegröße: ${l}`));
  }));
}
