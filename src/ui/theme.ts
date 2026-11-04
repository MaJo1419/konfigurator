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

export function currentTheme(): Theme {
  return stored() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}

export function applyTheme(theme: Theme = currentTheme()): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#18181b' : '#ffffff');
}

export function toggleTheme(): void {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch { /* privater Modus: nur für diese Sitzung */ }
  applyTheme(next);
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
}
