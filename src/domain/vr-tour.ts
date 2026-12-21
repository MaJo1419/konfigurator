/**
 * 0.491 (Basti): Kunden-Rundgang in der VR – gemerkte Stationen (Standpunkt + Blickrichtung), der Reihe nach
 * per Knopf anspringen. Gespeichert in der Anlage (Project.vrTour), also auch am PC und in anderen Brillen da.
 */
export interface VrStation {
  id: string;
  name: string;
  /** Standpunkt in mm (Anlagen-Koordinaten), Z = Standhöhe */
  at: [number, number, number];
  /** Blickrichtung waagrecht: Winkel in rad, 0 = +X, π/2 = +Y */
  yaw: number;
}
