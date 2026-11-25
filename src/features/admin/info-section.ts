import { errorText } from '@/core/errors';
import {
  MAX_CLIP_BYTES, MAX_SHEET_BYTES, addClipLink, fileUrl, removeInfoEntry, renameClip, swapInfoEntries, uploadClip, uploadSheet,
} from '@/data/model-storage';
import type { Asset, ClipRef, SheetRef } from '@/domain/catalog';
import { esc, toast } from '@/ui/dom';

/**
 * 0.304 (Basti): Produktdatenblatt(e) und Animations-Clip(s) je Asset – Asset-Seite, Reiter „Allgemein“.
 * Im Konfigurator erscheint über jeder Maschine mit solchen Infos eine kleine ⓘ-Bubble; ein Klick öffnet
 * die Karte mit Datenblatt und Clip (wie ein kleiner Katalog zur Maschine).
 * Hochladen, Entfernen und Verschieben wirken sofort (wie Planungs-PDF und Bild fürs Angebot).
 */
const mb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : `${(b / 1e6).toFixed(1).replace('.', ',')} MB`);
const MAX_SHEET_MB = MAX_SHEET_BYTES / 1024 / 1024;
const MAX_CLIP_MB = MAX_CLIP_BYTES / 1024 / 1024;

export function infoHtml(): string {
  return `<fieldset data-info-box>
    <legend>Produkt-Infos: Datenblatt &amp; Clip</legend>
    <p class="muted small">Hat ein Asset hier Einträge, erscheint im Konfigurator über der Maschine eine kleine <strong>ⓘ-Bubble</strong>. Ein Klick darauf zeigt Datenblatt und Clip. Alles hier gilt sofort.</p>
    <h4 class="info-h">Produktdatenblatt</h4>
    <ul class="pdf-list" data-sheet-list></ul>
    <div class="row wrap">
      <label class="btn accent file-btn"><span data-sheet-pick>Datenblatt hochladen</span>
        <input type="file" accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple data-sheet-file hidden />
      </label>
      <span class="muted small">PDF, JPG, PNG oder WebP · höchstens ${MAX_SHEET_MB} MB je Datei · mehrere auf einmal möglich (Strg gedrückt halten)</span>
    </div>
    <h4 class="info-h">Animations-Clip</h4>
    <ul class="pdf-list" data-clip-list></ul>
    <div class="row wrap">
      <label class="btn accent file-btn"><span data-clip-pick>Video hochladen</span>
        <input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov" data-clip-file hidden />
      </label>
      <span class="muted small">MP4, WebM oder MOV · höchstens ${MAX_CLIP_MB} MB (Videos belegen viel vom Gratis-Speicher)</span>
    </div>
    <div class="row wrap info-link-row">
      <input type="url" data-clip-url placeholder="… oder Link einfügen, z. B. https://youtu.be/…" aria-label="Link zum Clip" />
      <input type="text" data-clip-title placeholder="Titel (frei)" aria-label="Titel des Clips" maxlength="80" />
      <button type="button" class="btn" data-clip-add>Link hinzufügen</button>
    </div>
    <p class="muted small">Ein Link (YouTube, Vimeo, eigene Webseite) braucht keinen Speicher. YouTube-Links laufen direkt in der Karte, andere öffnen in einem neuen Tab.</p>
    <p class="small" data-info-msg role="status"></p>
  </fieldset>`;
}

/** Bedienung; `current()` liefert den aktuellen Stand (für „Speichern“ der Asset-Seite) */
export function bindInfo(root: HTMLElement, asset: Asset): { current: () => { sheets?: SheetRef[]; clips?: ClipRef[] } } {
  let sheets = asset.sheets ?? [];
  let clips = asset.clips ?? [];
  const current = () => ({ sheets: sheets.length ? sheets : undefined, clips: clips.length ? clips : undefined });
  const box = root.querySelector<HTMLElement>('[data-info-box]');
  if (!box) return { current };
  const q = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!;
  const sheetIn = q<HTMLInputElement>('[data-sheet-file]');
  const clipIn = q<HTMLInputElement>('[data-clip-file]');
  const urlIn = q<HTMLInputElement>('[data-clip-url]');
  const titleIn = q<HTMLInputElement>('[data-clip-title]');
  const sheetList = q('[data-sheet-list]');
  const clipList = q('[data-clip-list]');
  const info = q('[data-info-msg]');
  const say = (msg: string, kind: '' | 'ok' | 'err' = '') => { info.className = `small ${kind}`; info.textContent = msg; };
  const moveBtns = (i: number, n: number, kind: string) => (n > 1 ? `
    <button type="button" class="btn ghost small" data-up="${i}" data-kind="${kind}" ${i ? '' : 'disabled'} title="Nach vorne (in der Karte weiter links)" aria-label="Nach vorne">↑</button>
    <button type="button" class="btn ghost small" data-down="${i}" data-kind="${kind}" ${i < n - 1 ? '' : 'disabled'} title="Nach hinten" aria-label="Nach hinten">↓</button>` : '');
  const show = () => {
    q('[data-sheet-pick]').textContent = sheets.length ? '＋ Weiteres Datenblatt' : 'Datenblatt hochladen';
    q('[data-clip-pick]').textContent = clips.some((c) => c.path) ? '＋ Weiteres Video' : 'Video hochladen';
    sheetList.innerHTML = sheets.length ? sheets.map((s, i) => `<li>
        <span class="grow">${s.mime === 'application/pdf' ? '📄' : '🖼'} <strong>${esc(s.fileName)}</strong> <span class="muted small">· ${mb(s.sizeBytes)} · ${new Date(s.uploadedAt).toLocaleDateString('de-DE')}</span></span>
        ${moveBtns(i, sheets.length, 'sheets')}
        <button type="button" class="btn small" data-open="${i}" data-kind="sheets">Ansehen</button>
        <button type="button" class="btn ghost small" data-remove="${i}" data-kind="sheets">Entfernen</button>
      </li>`).join('') : '<li class="muted small">Noch kein Datenblatt hinterlegt.</li>';
    clipList.innerHTML = clips.length ? clips.map((c, i) => `<li>
        <span class="grow">${c.url ? '🔗' : '🎬'} <strong>${esc(c.title)}</strong> <span class="muted small">· ${c.url ? esc(shortUrl(c.url)) : mb(c.sizeBytes ?? 0)} · ${new Date(c.uploadedAt).toLocaleDateString('de-DE')}</span></span>
        ${moveBtns(i, clips.length, 'clips')}
        <button type="button" class="btn ghost small" data-rename="${i}" title="Titel ändern">Titel</button>
        <button type="button" class="btn small" data-open="${i}" data-kind="clips">Ansehen</button>
        <button type="button" class="btn ghost small" data-remove="${i}" data-kind="clips">Entfernen</button>
      </li>`).join('') : '<li class="muted small">Noch kein Clip hinterlegt.</li>';
  };
  const apply = (r: { sheets: SheetRef[]; clips: ClipRef[] }) => { sheets = r.sheets; clips = r.clips; show(); };

  sheetIn.addEventListener('change', async () => {
    const files = [...(sheetIn.files ?? [])];
    sheetIn.value = '';
    if (!files.length) return;
    const errs: string[] = [];
    for (const [i, f] of files.entries()) {
      say(`„${f.name}“ wird hochgeladen …${files.length > 1 ? ` (${i + 1} von ${files.length})` : ''}`);
      try { sheets = await uploadSheet(asset, f); show(); } catch (e) { errs.push(errorText(e)); }
    }
    if (errs.length) say(errs.join(' '), 'err'); else { say(''); toast(files.length > 1 ? `${files.length} Datenblätter gespeichert` : 'Datenblatt gespeichert'); }
  });
  clipIn.addEventListener('change', async () => {
    const f = clipIn.files?.[0];
    clipIn.value = '';
    if (!f) return;
    say(`„${f.name}“ wird hochgeladen … (Videos dauern etwas)`);
    try { clips = await uploadClip(asset, f); show(); say(''); toast('Clip gespeichert'); } catch (e) { say(errorText(e), 'err'); }
  });
  const addLink = async () => {
    try {
      clips = await addClipLink(asset, urlIn.value, titleIn.value || 'Clip');
      urlIn.value = ''; titleIn.value = '';
      show(); say(''); toast('Link gespeichert');
    } catch (e) { say(errorText(e), 'err'); }
  };
  q('[data-clip-add]').addEventListener('click', () => void addLink());
  urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void addLink(); } });
  titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void addLink(); } });

  box.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('li button');
    if (!b) return;
    const kind = (b.dataset.kind ?? 'clips') as 'sheets' | 'clips';
    const i = Number(b.dataset.open ?? b.dataset.remove ?? b.dataset.up ?? b.dataset.down ?? b.dataset.rename);
    const entry = kind === 'sheets' ? sheets[i] : clips[i];
    if (!entry) return;
    const key = entry.path ?? (entry as ClipRef).url ?? '';
    const name = 'fileName' in entry ? entry.fileName : entry.title;
    try {
      if (b.dataset.open !== undefined) {
        const url = (entry as ClipRef).url;
        if (url) { window.open(url, '_blank', 'noopener'); return; }
        const w = window.open('', '_blank');
        const u = await fileUrl(entry.path!);
        if (w) w.location.href = u; else window.open(u, '_blank');
      } else if (b.dataset.remove !== undefined) {
        if (!confirm(`„${name}“ von diesem Asset entfernen?`)) return;
        apply(await removeInfoEntry(asset, kind, key));
        toast('Entfernt');
      } else if (b.dataset.rename !== undefined) {
        const t = prompt('Titel des Clips:', name);
        if (t === null || !t.trim()) return;
        clips = await renameClip(asset, key, t);
        show();
      } else {
        const j = b.dataset.up !== undefined ? i - 1 : i + 1;
        const n = kind === 'sheets' ? sheets.length : clips.length;
        if (j < 0 || j >= n) return;
        apply(await swapInfoEntries(asset, kind, i, j));
      }
    } catch (err) { say(errorText(err), 'err'); }
  });
  show();
  return { current };
}

const shortUrl = (u: string) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, ''); } catch { return u; } };
