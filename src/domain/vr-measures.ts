/**
 * 0.501 (Basti): Maße aus der VR bleiben stehen – gespeichert in der Anlage (Project.vrMeasures), einzeln
 * ein-/ausblendbar und löschbar (in der Brille und am PC unter „VR-Notizen & Maße“).
 */
export interface VrMeasureRec {
  id: string;
  /** Endpunkte in mm (Anlagen-Koordinaten) */
  a: [number, number, number];
  b: [number, number, number];
  /** ausgeblendet (nur beim Messen blass zu sehen) */
  hidden?: boolean;
  createdAt: number;
}

export function measureLength(m: Pick<VrMeasureRec, 'a' | 'b'>): number {
  return Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]);
}

export function newVrId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}
