// 0.456: Kennzeichnung der Test-Umgebung. Nur sichtbar, wenn beim Bauen VITE_ENV_LABEL gesetzt ist
// (steht in .env.azure-test). Produktiv und Firebase setzen nichts → dort ändert sich nichts.

const ICON = (
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#ea580c"/>'
  + '<text x="256" y="330" font-family="Arial,sans-serif" font-size="230" font-weight="700" text-anchor="middle" fill="#fff">T</text></svg>'
);

/** Tab-Titel mit Umgebungsname davor (ohne Name unverändert). */
export function taggedTitle(title: string, label?: string): string {
  return label ? `[${label}] ${title}` : title;
}

export function installEnvBadge(label: string | undefined = import.meta.env.VITE_ENV_LABEL): void {
  if (!label) return;
  document.title = taggedTitle(document.title, label);
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link) link.href = `data:image/svg+xml,${encodeURIComponent(ICON)}`;
  const bar = document.createElement('div');
  bar.className = 'env-badge';
  bar.textContent = `${label}-UMGEBUNG – nicht die Produktiv-Daten`;
  bar.setAttribute('role', 'status');
  document.body.appendChild(bar);
}
