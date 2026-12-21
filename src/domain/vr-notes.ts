/**
 * 0.494 (Basti): Notizen und Fotos aus der VR – an einer Stelle der Anlage angeheftet, am PC unter „VR-Notizen“
 * zu sehen (Liste mit Foto, „Zeigen“ springt im 3D hin). Gespeichert in der Anlage (Project.vrNotes),
 * Fotos als eigene Datei bei den Anlagen-Dateien (wie das Zaun-Bild).
 */
import type { PhotoRef } from './catalog';

export type VrNoteTag = 'problem' | 'frage' | 'aendern' | 'ok' | 'info';

export interface VrNote {
  id: string;
  /** Stelle in mm (Anlagen-Koordinaten) */
  at: [number, number, number];
  tag: VrNoteTag;
  /** gesprochener/getippter Text (optional) */
  text?: string;
  photo?: PhotoRef;
  /** 0.501: ausgeblendet (in der Brille nur im Notiz-Modus blass zu sehen) */
  hidden?: boolean;
  createdAt: number;
}

export const VR_NOTE_TAGS: Record<VrNoteTag, { icon: string; label: string; color: string }> = {
  problem: { icon: '❗', label: 'Problem', color: '#dc2626' },
  frage: { icon: '❓', label: 'Frage', color: '#2563eb' },
  aendern: { icon: '✏️', label: 'Ändern', color: '#d97706' },
  ok: { icon: '✔️', label: 'OK / passt', color: '#16a34a' },
  info: { icon: '💬', label: 'Hinweis', color: '#64748b' },
};

export const VR_NOTE_ORDER: VrNoteTag[] = ['problem', 'frage', 'aendern', 'ok', 'info'];

/** Text für die Liste: „❗ Problem – Text“ */
export function noteTitle(n: VrNote): string {
  const t = VR_NOTE_TAGS[n.tag] ?? VR_NOTE_TAGS.info;
  return `${t.icon} ${t.label}${n.text ? ` – ${n.text}` : ''}`;
}
