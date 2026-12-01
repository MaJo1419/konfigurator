/**
 * Kleiner ZIP-Leser ohne Zusatzbibliothek: liest das Inhaltsverzeichnis einer ZIP-Datei
 * und entpackt einzelne Einträge (unkomprimiert oder „Deflate“, wie Windows/7-Zip sie erzeugen)
 * mit dem im Browser eingebauten DecompressionStream.
 */
export interface ZipEntry {
  /** Pfad im Archiv, z. B. „Ordner/Modell.glb“ */
  path: string;
  /** Dateiname ohne Ordner */
  name: string;
  size: number;
  /** Entpackt den Eintrag als File (Name = Dateiname ohne Ordner) */
  file(): Promise<File>;
}

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

export function isZip(file: { name: string }): boolean {
  return /\.zip$/i.test(file.name);
}

export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // Ende-Eintrag suchen (steht in den letzten 64 KB + 22 Byte)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Die ZIP-Datei ist beschädigt oder keine ZIP-Datei.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  if (p === 0xffffffff || count === 0xffff) throw new Error('Diese ZIP-Datei ist zu groß (ZIP64 wird nicht unterstützt).');
  const utf8 = new TextDecoder('utf-8');
  const cp437 = new TextDecoder('latin1');
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== SIG_CENTRAL) throw new Error('Das Inhaltsverzeichnis der ZIP-Datei ist beschädigt.');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const raw = buf.subarray(p + 46, p + 46 + nlen);
    const path = ((flags & 0x800) ? utf8 : cp437).decode(raw).replace(/\\/g, '/');
    p += 46 + nlen + xlen + clen;
    if (path.endsWith('/')) continue; // Ordner
    const name = path.split('/').pop()!;
    if (path.startsWith('__MACOSX/') || name.startsWith('._')) continue; // Mac-Beiwerk
    entries.push({
      path, name, size: usize,
      async file() {
        if (flags & 0x1) throw new Error(`„${name}“ ist im ZIP mit Passwort geschützt. Bitte ZIP ohne Passwort erstellen.`);
        if (dv.getUint32(local, true) !== SIG_LOCAL) throw new Error(`„${name}“ im ZIP ist beschädigt.`);
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const data = buf.subarray(start, start + csize);
        let out: BlobPart;
        if (method === 0) out = data;
        else if (method === 8) {
          out = await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
        } else throw new Error(`„${name}“ ist im ZIP mit einem nicht unterstützten Verfahren gepackt. Bitte als normales ZIP („Deflate“) speichern.`);
        return new File([out], name);
      },
    });
  }
  return entries;
}

/**
 * Nimmt aus einer Liste gewählter Dateien alle ZIPs auseinander und legt die enthaltenen
 * Dateien, deren Name zu `keep` passt, an deren Stelle. Andere Dateien bleiben wie sie sind.
 */
export async function expandZips(files: File[], keep: RegExp): Promise<File[]> {
  const out: File[] = [];
  for (const f of files) {
    if (!isZip(f)) { out.push(f); continue; }
    const inner = (await readZip(f)).filter((e) => keep.test(e.name));
    for (const e of inner) out.push(await e.file());
  }
  return out;
}
