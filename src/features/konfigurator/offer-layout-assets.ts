import type { Img } from './offer-layout-pdf';

/**
 * 0.404: Bild (Blob oder Daten-URL) als Daten-URL mit Pixelgröße fürs Angebots-Layout.
 * PNG bleibt PNG (Logo mit durchsichtigem Hintergrund), sonst wie geliefert. null = nicht lesbar.
 */
export async function imgOf(src: Blob | string): Promise<Img | null> {
  const data = typeof src === 'string' ? src : await new Promise<string | null>((res) => {
    const r = new FileReader();
    r.onload = () => res(typeof r.result === 'string' ? r.result : null);
    r.onerror = () => res(null);
    r.readAsDataURL(src);
  });
  if (!data || !/^data:image\/(png|jpe?g)/i.test(data)) return null;
  return new Promise((res) => {
    const i = new Image();
    i.onload = () => res({ data, w: i.naturalWidth, h: i.naturalHeight });
    i.onerror = () => res(null);
    i.src = data;
  });
}
