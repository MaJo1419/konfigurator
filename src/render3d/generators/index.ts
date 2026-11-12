import * as THREE from 'three';
import { PA_FAMILY_ID, type AssetGen, type GenContext, type GenValues } from '@/domain/generators';
import { buildAr } from './ar';
import { buildPa } from './pa';
import { preloadPaParts } from './pa-parts';

/** 0.113: Modelle der Bausteine einer PA laden – vor buildGenerated aufrufen (sonst Platzhalter-Quader) */
export async function preloadGenerated(cfg: AssetGen | undefined): Promise<void> {
  if (cfg?.family === PA_FAMILY_ID) await preloadPaParts(cfg.pa);
}

/**
 * Register der 3D-Aufbauten je Generator-Familie (0.102), Schlüssel = GenFamily.id.
 * Neue Familie: Datei neben ar.ts anlegen und hier eintragen.
 * 0.105: eigene PA (Familie „pa“) baut aus ihren Elementen.
 */
const BUILDERS: Record<string, (values: GenValues, ctx: GenContext) => THREE.Object3D> = {
  ar: buildAr,
};

/** 3D-Objekt in Generator-Koordinaten (Y ab Einlaufkante, X Mitte, Z ab Boden); null = Familie unbekannt */
export function buildGenerated(cfg: AssetGen, values: GenValues, ctx: GenContext, opts: { selected?: string; editor?: boolean } = {}): THREE.Object3D | null {
  if (cfg.family === PA_FAMILY_ID) return buildPa(cfg.pa, values, opts);
  const b = BUILDERS[cfg.family];
  return b ? b(values, ctx) : null;
}
