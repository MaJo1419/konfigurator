import { errorText } from '@/core/errors';
import { collection, db, getDocs } from '@/data/fs';
import { toast } from '@/ui/dom';
import { BACKUP_MAX, getBackupSlots, setBackupSlots } from '@/data/backups-repo';

/**
 * Sicherung: alle Daten (Katalog, Einstellungen, Anlagen, Zeichnungen, 3D-Modelle, Hintergründe)
 * als eine Textdatei (je Zeile ein Dokument) herunterladen – und wieder einspielen.
 * Beim Herunterladen wird nichts verändert; Einspielen überschreibt gleiche Einträge, löscht aber nichts.
 */
const TOP = ['categories', 'assetTypes', 'fieldDefs', 'ngos', 'ngoTemplates', 'assets', 'counters', 'templates', 'lineFields', 'settings', 'parts', 'machineGroups', 'drawSymbols', 'projects', 'drawings', 'modelFiles', 'backdropFiles'];
const WITH_CHUNKS = new Set(['modelFiles', 'backdropFiles']);
const BATCH_BYTES = 6_000_000;
const BATCH_DOCS = 200;

const b64 = (u: Uint8Array): string => {
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Datenbank-Werte in reines JSON umwandeln (Bytes → { __bytes }) */
function plain(v: unknown): unknown {
  if (v === undefined) return null;
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.toUint8Array === 'function') return { __bytes: b64((o.toUint8Array as () => Uint8Array)()) };
    if (typeof o.toMillis === 'function') return (o.toMillis as () => number)();
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) if (x !== undefined) out[k] = plain(x);
    return out;
  }
  return v;
}

export async function exportBackup(progress: (t: string) => void): Promise<{ blob: Blob; count: number }> {
  const lines: string[] = [];
  const add = (col: string, id: string, data: unknown) => lines.push(JSON.stringify({ col, id, data: plain(data) }) + '\n');
  for (const col of TOP) {
    progress(`Lese ${col} …`);
    const snap = await getDocs(collection(db, col));
    for (const d of snap.docs) {
      add(col, d.id, d.data());
      if (WITH_CHUNKS.has(col)) {
        const sub = `${col}/${d.id}/chunks`;
        const cs = await getDocs(collection(db, col, d.id, 'chunks'));
        for (const c of cs.docs) add(sub, c.id, c.data());
      }
    }
  }
  return { blob: new Blob(lines, { type: 'application/x-ndjson' }), count: lines.length };
}

export async function importBackup(file: File, progress: (t: string) => void): Promise<number> {
  const { importRecords } = await import('@/data/azure/compat');
  let batch: { col: string; id: string; data: unknown }[] = [];
  let bytes = 0; let done = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    progress(`Sende ${batch.length} Einträge (${(bytes / 1e6).toFixed(1)} MB) … bisher ${done} eingespielt`);
    done += await importRecords(batch);
    progress(`${done} Einträge eingespielt …`);
    batch = []; bytes = 0;
  };
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  const take = async (line: string) => {
    if (!line.trim()) return;
    const r = JSON.parse(line) as { col: string; id: string; data: unknown };
    batch.push(r); bytes += line.length;
    if (bytes >= BATCH_BYTES || batch.length >= BATCH_DOCS) await flush();
  };
  for (;;) {
    const { value, done: end } = await reader.read();
    if (value) {
      rest += value;
      const parts = rest.split('\n');
      rest = parts.pop() ?? '';
      for (const l of parts) await take(l);
    }
    if (end) break;
  }
  await take(rest);
  await flush();
  return done;
}

export function renderBackupTab(host: HTMLElement): void {
  host.innerHTML = `
    <div class="card" style="max-width:640px">
      <h2>Sicherung herunterladen</h2>
      <p class="muted">Schreibt alles in eine Datei: Katalog, Einstellungen, Anlagen, Zeichnungen, 3D-Modelle. Es wird nichts verändert.
        Das kann bei vielen 3D-Modellen ein paar Minuten dauern.</p>
      <p><button class="primary" data-act="export">Sicherung herunterladen</button></p>
      <h2>Sicherung einspielen</h2>
      <p class="muted">Liest eine zuvor heruntergeladene Sicherung. Gleiche Einträge werden überschrieben, nichts wird gelöscht.</p>
      <p><input type="file" data-act="file" /> <button data-act="import">Einspielen</button></p>
      <h2>Rücksicherungen je Anlage</h2>
      <p class="muted">Beim Schließen einer geänderten Anlage wird ihr Stand abgelegt. So viele der letzten Stände bleiben je Anlage zurückholbar (1 bis ${BACKUP_MAX}). Wird die Zahl verkleinert, werden überzählige alte Stände beim nächsten Schließen der jeweiligen Anlage entfernt.</p>
      <p><label>Anzahl <input type="number" min="1" max="${BACKUP_MAX}" step="1" data-act="slots" style="width:5em" /></label> <button data-act="slots-save">Speichern</button></p>
      <h2>3D-Dateien ins Blob-Lager verschieben</h2>
      <p class="muted">Verlegt große Modell- und Hintergrund-Teile aus der Datenbank ins Blob-Lager (spart Datenbank-Platz). Gefahrlos, kann beliebig oft gestartet werden; neue Uploads landen automatisch dort.</p>
      <p><button data-act="blob">Verschieben</button></p>
      <p class="msg" role="status" style="min-height:1.5em;font-weight:600"></p>
    </div>`;
  const msg = host.querySelector<HTMLElement>('.msg')!;
  const say = (t: string) => { msg.textContent = t; };
  const exportBtn = host.querySelector<HTMLButtonElement>('[data-act=export]')!;
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const { blob, count } = await exportBackup(say);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `konfigurator-sicherung-${new Date().toISOString().slice(0, 10)}.ndjson`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      say(`Fertig: ${count} Einträge in der Datei.`);
    } catch (e) { say(''); toast(`Sicherung fehlgeschlagen: ${errorText(e)}`, 'err'); }
    exportBtn.disabled = false;
  });
  wireBlobButton(host, say);
  const slotsIn = host.querySelector<HTMLInputElement>('[data-act=slots]')!;
  void getBackupSlots().then((n) => { slotsIn.value = String(n); });
  host.querySelector<HTMLButtonElement>('[data-act=slots-save]')!.addEventListener('click', async () => {
    try { const n = await setBackupSlots(Number(slotsIn.value)); slotsIn.value = String(n); say(`Gespeichert: ${n} Rücksicherungen je Anlage.`); }
    catch (e) { say(''); toast(`Speichern fehlgeschlagen: ${errorText(e)}`, 'err'); }
  });
  const imp = host.querySelector<HTMLButtonElement>('[data-act=import]');
  imp?.addEventListener('click', async () => {
    const f = host.querySelector<HTMLInputElement>('[data-act=file]')!.files?.[0];
    if (!f) { say('Bitte zuerst eine Datei auswählen.'); return; }
    imp.disabled = true;
    say(`Datei „${f.name}“ (${(f.size / 1e6).toFixed(1)} MB) wird gelesen …`);
    try { say(`Fertig: ${await importBackup(f, say)} Einträge eingespielt.`); }
    catch (e) { say(''); toast(`Einspielen fehlgeschlagen: ${errorText(e)}`, 'err'); }
    imp.disabled = false;
  });
}

export function wireBlobButton(host: HTMLElement, say: (t: string) => void): void {
  const b = host.querySelector<HTMLButtonElement>('[data-act=blob]');
  b?.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const { migrateBlobs } = await import('@/data/azure/compat');
      let total = 0;
      for (;;) {
        const r = await migrateBlobs();
        total += r.moved;
        say(`${total} Teile verschoben, ${r.remaining} offen …`);
        if (r.remaining === 0 || r.moved === 0) break;
      }
      say(`Fertig: ${total} Teile verschoben.`);
    } catch (e) { say(''); toast(`Verschieben fehlgeschlagen: ${errorText(e)}`, 'err'); }
    b.disabled = false;
  });
}
