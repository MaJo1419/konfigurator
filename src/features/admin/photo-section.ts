import { errorText } from '@/core/errors';
import { fileUrl, removeAssetPhoto, uploadAssetPhoto } from '@/data/model-storage';
import type { Asset, PhotoRef } from '@/domain/catalog';
import { PHOTO_HINT, shrinkImage } from '@/ui/shrink-image';
import { esc, toast } from '@/ui/dom';

/**
 * 0.293 (Basti): Bild fürs Angebot je Asset (z. B. aus dem Prospekt), Asset-Seite Reiter „Allgemein“.
 * Wirkt sofort (wie das Planungs-PDF). Im Angebot steht es statt des 3D-Bildes.
 */
export function photoHtml(): string {
  return `<fieldset data-photo>
    <legend>Bild fürs Angebot (Prospekt)</legend>
    <p class="muted small">Steht im Angebot bei dieser Position statt des 3D-Bildes. Ohne Bild kommt wie bisher das 3D-Bild. ${esc(PHOTO_HINT)} Alles hier gilt sofort.</p>
    <div class="photo-box" data-photo-box></div>
    <div class="row wrap">
      <label class="btn accent file-btn"><span data-photo-pick>Bild hochladen</span>
        <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" data-photo-file hidden />
      </label>
      <button type="button" class="btn ghost" data-photo-remove style="display:none">Bild entfernen</button>
    </div>
    <p class="small" data-photo-info role="status"></p>
  </fieldset>`;
}

const kb = (b: number) => `${Math.max(1, Math.round(b / 1e3))} kB`;

/** Bedienung; `current()` liefert den aktuellen Stand (für „Speichern“ der Asset-Seite) */
export function bindPhoto(root: HTMLElement, asset: Asset): { current: () => PhotoRef | undefined } {
  let photo = asset.photo;
  const box = root.querySelector<HTMLElement>('[data-photo]');
  if (!box) return { current: () => photo };
  const input = box.querySelector<HTMLInputElement>('[data-photo-file]')!;
  const pick = box.querySelector<HTMLElement>('[data-photo-pick]')!;
  const rm = box.querySelector<HTMLButtonElement>('[data-photo-remove]')!;
  const view = box.querySelector<HTMLElement>('[data-photo-box]')!;
  const info = box.querySelector<HTMLElement>('[data-photo-info]')!;
  const say = (msg: string, kind: '' | 'ok' | 'err' = '') => { info.className = `small ${kind}`; info.textContent = msg; };
  const show = () => {
    pick.textContent = photo ? 'Anderes Bild hochladen' : 'Bild hochladen';
    rm.style.display = photo ? '' : 'none';
    if (!photo) { view.innerHTML = '<span class="muted small">Noch kein Bild – im Angebot kommt das 3D-Bild.</span>'; return; }
    const p = photo;
    view.innerHTML = `<img class="photo-thumb" alt="Bild fürs Angebot" /><span class="muted small">${esc(p.fileName)} · ${kb(p.sizeBytes)} · ${new Date(p.uploadedAt).toLocaleDateString('de-DE')}</span>`;
    const img = view.querySelector('img')!;
    void fileUrl(p.path).then((u) => { img.src = u; }).catch(() => img.remove());
  };
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      say(`„${f.name}“ wird verkleinert und hochgeladen …`);
      const jpg = await shrinkImage(f);
      photo = await uploadAssetPhoto(asset, jpg, f.name);
      show();
      say('');
      toast('Bild gespeichert');
    } catch (e) { say(errorText(e), 'err'); }
  });
  rm.addEventListener('click', async () => {
    if (!photo || !confirm('Bild fürs Angebot von diesem Asset entfernen?')) return;
    try { await removeAssetPhoto(asset); photo = undefined; show(); toast('Bild entfernt'); } catch (e) { say(errorText(e), 'err'); }
  });
  show();
  return { current: () => photo };
}
