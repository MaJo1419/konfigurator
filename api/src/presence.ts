/**
 * 0.498 (Basti): Mehrere Personen gleichzeitig in der VR – wer ist gerade in derselben Anlage, wo steht er,
 * wohin schaut er. Nur im Arbeitsspeicher der API (keine Datenbank: ändert sich mehrmals pro Sekunde und ist
 * nach Sekunden wertlos). Die API läuft mit höchstens einer Instanz (infra/main.bicep maxReplicas 1).
 */
export interface PresenceEntry {
  id: string;
  name: string;
  /** Kopf: Position (mm) + Blickrichtung waagrecht (rad) */
  head: [number, number, number, number];
  /** Hände (mm), null = nicht erkannt */
  hands: ([number, number, number] | null)[];
  at: number;
}

export const PRESENCE_TTL = 6000;
const MAX_ROOMS = 200;
const MAX_PER_ROOM = 20;

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7;

/** Eingabe prüfen (alles andere wird abgewiesen) */
export function cleanEntry(v: unknown, now: number): PresenceEntry | null {
  const o = v as Partial<PresenceEntry> | null;
  if (!o || typeof o.id !== 'string' || !/^[\w-]{4,40}$/.test(o.id)) return null;
  if (!Array.isArray(o.head) || o.head.length !== 4 || !o.head.every(num)) return null;
  const hands = Array.isArray(o.hands) ? o.hands.slice(0, 2).map((h) => (Array.isArray(h) && h.length === 3 && h.every(num) ? h as [number, number, number] : null)) : [];
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 40) : '';
  return { id: o.id, name: name || 'Gast', head: o.head as PresenceEntry['head'], hands, at: now };
}

export class Presence {
  private rooms = new Map<string, Map<string, PresenceEntry>>();

  /** eigenen Stand melden, Antwort = die anderen im Raum */
  put(room: string, e: PresenceEntry): PresenceEntry[] {
    this.sweep(e.at);
    let r = this.rooms.get(room);
    if (!r) {
      if (this.rooms.size >= MAX_ROOMS) return [];
      r = new Map();
      this.rooms.set(room, r);
    }
    if (r.has(e.id) || r.size < MAX_PER_ROOM) r.set(e.id, e);
    return [...r.values()].filter((x) => x.id !== e.id);
  }

  leave(room: string, id: string): void {
    const r = this.rooms.get(room);
    r?.delete(id);
    if (r && !r.size) this.rooms.delete(room);
  }

  private sweep(now: number) {
    for (const [k, r] of this.rooms) {
      for (const [id, x] of r) if (now - x.at > PRESENCE_TTL) r.delete(id);
      if (!r.size) this.rooms.delete(k);
    }
  }
}
