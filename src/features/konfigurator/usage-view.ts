/** 0.150: Anzeige des Zählers für Datenbank-Zugriffe (👁-Menü) */
import { dayUsage, sessionUsage, total, type UsageCounts } from '@/data/usage';
import { esc } from '@/ui/dom';

const NAMES: Record<string, string> = {
  assets: 'Maschinen (Katalog)',
  assetTypes: 'Maschinenarten',
  categories: 'Kategorien',
  fieldDefs: 'Infofelder',
  lineFields: 'Verkaufs-Felder',
  ngos: 'Optionen (alt)',
  ngoTemplates: 'Optionen-Vorlagen',
  parts: 'Bausteine',
  settings: 'Einstellungen',
  projects: 'Anlagen',
  locks: 'Sperre (wer bearbeitet)',
  drawings: 'Zeichnungen',
  modelFiles: '3D-Dateien',
  counters: 'Zähler/Merker',
  system: 'Verbindungstest',
  templates: 'alter Baukasten',
};
const fmt = (n: number) => n.toLocaleString('de-DE');

function top(c: UsageCounts): string {
  const rows = Object.entries(c.reads).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (!rows.length) return '';
  return `<table class="usage-tab">${rows.map(([k, n]) => `<tr><td>${esc(NAMES[k] ?? k)}</td><td>${fmt(n)}</td></tr>`).join('')}</table>`;
}

export function usageHtml(): string {
  const s = sessionUsage(), d = dayUsage();
  const line = (c: UsageCounts) => `<b>${fmt(total(c.reads))}</b> lesen · <b>${fmt(total(c.writes))}</b> schreiben · <b>${fmt(total(c.deletes))}</b> löschen`;
  return `<p class="usage-line">Heute in diesem Browser (seit 9:00 Uhr):<br />${line(d)}</p>
    ${top(d)}
    <p class="usage-line">Seit dem Neuladen dieses Fensters:<br />${line(s)}</p>
    <p class="note">Geschätzt im Browser, alle Fenster dieses Browsers zusammen. Andere Geräte und die Firebase Console zählen extra. Grenze im Gratis-Tarif: 50.000 lesen und 20.000 schreiben am Tag. Die Tabelle zeigt, wofür heute am meisten gelesen wurde.</p>
    <button type="button" class="pill-btn" data-usage-reset>Zähler zurücksetzen</button>`;
}
