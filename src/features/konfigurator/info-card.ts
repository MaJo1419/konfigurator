import { fileUrl } from '@/data/model-storage';
import { clipPlay } from '@/domain/clip-link';
import { displayName, kennung, type Asset, type ClipRef, type SheetRef } from '@/domain/catalog';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/**
 * 0.304 (Basti): Karte zur ⓘ-Bubble über der Maschine – wie ein kleiner Katalog zur Maschine.
 * Oben Reiter für jedes Datenblatt (PDF/Bild) und jeden Clip (Video oder Link), darunter die Anzeige.
 */
type Entry = { kind: 'sheet'; s: SheetRef } | { kind: 'clip'; c: ClipRef };

export function openInfoCard(asset: Asset, label: string): void {
  const entries: Entry[] = [
    ...(asset.sheets ?? []).map((s): Entry => ({ kind: 'sheet', s })),
    ...(asset.clips ?? []).map((c): Entry => ({ kind: 'clip', c })),
  ];
  const nameOf = (e: Entry) => (e.kind === 'sheet' ? e.s.fileName.replace(/\.(pdf|jpe?g|png|webp)$/i, '') : e.c.title);
  const iconOf = (e: Entry) => (e.kind === 'sheet' ? (e.s.mime === 'application/pdf' ? '📄' : '🖼') : '🎬');
  const nSheets = asset.sheets?.length ?? 0, nClips = asset.clips?.length ?? 0;
  const summary = [nSheets ? `${nSheets} ${nSheets > 1 ? 'Datenblätter' : 'Datenblatt'}` : '', nClips ? `${nClips} ${nClips > 1 ? 'Clips' : 'Clip'}` : '']
    .filter(Boolean).join(' · ');
  const dlg = openDialog({
    title: `${label ? `${label} · ` : ''}${displayName(asset)}`,
    wide: true,
    closeLabel: 'Schließen',
    body: `<div class="info-card">
      <p class="muted small info-sub"><span class="ps-info-mini" aria-hidden="true">i</span>${esc(kennung(asset))}${summary ? ` · ${esc(summary)}` : ''}</p>
      ${entries.length ? `<nav class="set-pdf-tabs info-tabs" role="tablist" aria-label="Datenblatt und Clip">${entries.map((e, i) =>
        `<button type="button" role="tab" class="set-pdf-tab" data-info-i="${i}" aria-selected="${i === 0}" title="${esc(nameOf(e))}">${iconOf(e)} ${esc(nameOf(e))}</button>`).join('')}</nav>` : ''}
      <div class="info-view" data-info-view>${entries.length ? '<span class="muted small">wird geladen …</span>' : '<p class="muted">Zu dieser Maschine sind keine Infos hinterlegt.</p>'}</div>
      <div class="row info-actions"><a class="btn small" data-info-open target="_blank" rel="noopener" hidden>↗ Groß öffnen</a></div>
    </div>`,
  });
  dlg.classList.add('info-dlg');
  const view = dlg.querySelector<HTMLElement>('[data-info-view]')!;
  const open = dlg.querySelector<HTMLAnchorElement>('[data-info-open]')!;
  let shown = -1;
  const show = (i: number) => {
    const e = entries[i];
    if (!e || i === shown) return;
    shown = i;
    dlg.querySelectorAll<HTMLButtonElement>('[data-info-i]').forEach((b) => b.setAttribute('aria-selected', String(Number(b.dataset.infoI) === i)));
    open.hidden = true;
    view.innerHTML = '<span class="muted small">wird geladen …</span>';
    const setOpen = (href: string, text = '↗ Groß öffnen') => { open.href = href; open.textContent = text; open.hidden = false; };
    if (e.kind === 'clip' && e.c.url) {
      const p = clipPlay(e.c.url);
      setOpen(e.c.url, '↗ Im neuen Tab öffnen');
      if (p.kind === 'embed') {
        view.innerHTML = `<iframe class="info-embed" src="${esc(p.src)}" title="${esc(e.c.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
      } else if (p.kind === 'video') {
        view.innerHTML = `<video class="info-video" src="${esc(p.src)}" controls playsinline preload="metadata"></video>`;
      } else {
        view.innerHTML = `<p class="muted small">Dieser Clip liegt auf einer anderen Webseite.</p><a class="btn accent" href="${esc(e.c.url)}" target="_blank" rel="noopener">🎬 ${esc(e.c.title)} öffnen</a>`;
      }
      return;
    }
    const path = e.kind === 'sheet' ? e.s.path : e.c.path!;
    void fileUrl(path).then((url) => {
      if (shown !== i) return;
      setOpen(url);
      if (e.kind === 'clip') {
        view.innerHTML = `<video class="info-video" controls playsinline preload="metadata"></video>`;
        view.querySelector('video')!.src = url;
      } else if (e.s.mime !== 'application/pdf') {
        view.innerHTML = `<img class="info-img" alt="${esc(e.s.fileName)}" />`;
        view.querySelector('img')!.src = url;
      } else if (navigator.pdfViewerEnabled === false) {
        view.innerHTML = `<p class="muted small">Dieser Browser zeigt PDFs nicht im Fenster an.</p><a class="btn accent" href="${url}" target="_blank" rel="noopener">📄 ${esc(nameOf(e))} öffnen</a>`;
      } else {
        const frame = document.createElement('iframe');
        frame.className = 'info-pdf';
        frame.title = `Datenblatt: ${e.s.fileName}`;
        frame.src = url;
        view.replaceChildren(frame);
      }
    }).catch(() => { if (shown === i) view.innerHTML = '<p class="muted small">Die Datei konnte nicht geladen werden.</p>'; });
  };
  dlg.querySelector('.info-tabs')?.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-info-i]');
    if (b) show(Number(b.dataset.infoI));
  });
  show(0);
}
