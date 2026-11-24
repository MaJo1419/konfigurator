/**
 * 0.293 (Basti): Bild fürs Angebot im Browser verkleinern – höchstens 1200 px lange Seite, JPEG mit weißem
 * Hintergrund (durchsichtige PNG-Flächen werden weiß). Spart Speicher (Gratis-Tarif).
 */
export const PHOTO_MAX_PX = 1200;
export const PHOTO_MAX_INPUT = 15 * 1024 * 1024;
export const PHOTO_HINT = 'JPG, PNG oder WebP bis 15 MB, jede Pixelgröße. Wird automatisch auf höchstens 1200 Pixel verkleinert (meist 100–200 KB). Im Angebot 5 × 5 cm, ganz eingepasst (nicht abgeschnitten) – am besten quadratisch (1:1), heller Hintergrund, wenig Rand.';

export function isPhotoFile(f: File): boolean {
  return /^image\/(jpeg|png|webp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
}

export async function shrinkImage(file: File, max = PHOTO_MAX_PX): Promise<Blob> {
  if (!isPhotoFile(file)) throw new Error(`„${file.name}“ ist kein JPG-, PNG- oder WebP-Bild.`);
  if (file.size > PHOTO_MAX_INPUT) throw new Error(`„${file.name}“ ist zu groß (${(file.size / 1e6).toFixed(1).replace('.', ',')} MB, erlaubt sind 15 MB).`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error(`„${file.name}“ konnte nicht gelesen werden.`));
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.75, 0.65]) {
      const b = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', q));
      if (b && (b.size <= 300 * 1024 || q === 0.65)) return b;
    }
    throw new Error('Bild konnte nicht verkleinert werden.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
