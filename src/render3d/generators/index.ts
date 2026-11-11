import * as THREE from 'three';
import type { GenContext, GenValues } from '@/domain/generators';
import { buildAr } from './ar';

/**
 * Register der 3D-Aufbauten je Generator-Familie (0.102), Schlüssel = GenFamily.id.
 * Neue Familie: Datei neben ar.ts anlegen und hier eintragen.
 */
const BUILDERS: Record<string, (values: GenValues, ctx: GenContext) => THREE.Object3D> = {
  ar: buildAr,
};

/** 3D-Objekt in Generator-Koordinaten (Y ab Einlaufkante, X Mitte, Z ab Boden); null = Familie unbekannt */
export function buildGenerated(family: string, values: GenValues, ctx: GenContext): THREE.Object3D | null {
  const b = BUILDERS[family];
  return b ? b(values, ctx) : null;
}
