/**
 * Rollentransporteur „Ar“ (Basti 2026-11-04/05, Grundkörper ohne Ausstattung):
 *  - 1–13 Rollen, Teilung Standard 800, Rollen-Ø Standard 265
 *  - Breite = Rollenlänge, Höhe = Oberkante Rolle, beide stufenlos
 *  - Überstand Anfang und Ende je ab Rollenmitte (Standard 150)
 *  - Länge L = (Rollen − 1) × Teilung + Anfang + Ende
 *  - Antrieb Kette = 1 Antrieb; Zahnriemen = 1 Antrieb je 3 Rollen (an der letzten, dann der 4.-letzten …)
 *  - Antrieb gegenüber der Werkzeugwechselseite
 * Aufbau-Bausteine (0.103, je Variante im Admin): Rollenform, Rahmen, Füße, Lage des Antriebs.
 * Generator-Koordinaten: Y = Förderrichtung ab Einlaufkante (0), X = quer (Mitte Rolle = 0), Z = oben ab Boden.
 */
import type { GenContext, GenDerived, GenFamily, GenValues } from './types';

/** Abstand Rolle → Wange und Wandstärke der Wange (mm) */
export const AR_GAP = 30;
export const AR_WALL = 15;

export interface ArShape {
  rollen: number; teilung: number; d: number; breite: number; hoehe: number; anfang: number; ende: number;
  antrieb: 'kette' | 'zahnriemen';
  /** Antriebsseite: +1 = rechts (+X), −1 = links (−X) */
  side: 1 | -1;
  laenge: number;
  /** Rollen-Nummern (0 = erste), an denen ein Antrieb sitzt */
  drives: number[];
  /** 0.103 Aufbau */
  rolle: 'zylindrisch' | 'doppelkonisch';
  rahmen: 'wangen' | 'kasten';
  fuesse: 'stuetzen' | 'verstellbar' | 'keine';
  antriebLage: 'seitlich' | 'unten';
}

const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export function arShape(v: GenValues, ctx: GenContext): ArShape {
  const rollen = Math.max(1, Math.round(n(v.rollen, 7)));
  const teilung = Math.max(1, n(v.teilung, 800));
  const d = Math.max(1, n(v.durchmesser, 265));
  const breite = Math.max(1, n(v.breite, 1000));
  const hoehe = Math.max(1, n(v.hoehe, 800));
  const anfang = Math.max(0, n(v.anfang, 150));
  const ende = Math.max(0, n(v.ende, 150));
  const antrieb = v.antrieb === 'zahnriemen' ? 'zahnriemen' : 'kette';
  // Werkzeugwechsel rechts → Antrieb links und umgekehrt; ohne WW-Seite rechts
  const auto: 1 | -1 = ctx.wwSeite === 'WWR' ? -1 : 1;
  const side: 1 | -1 = v.seite === 'links' ? -1 : v.seite === 'rechts' ? 1 : auto;
  const drives: number[] = [];
  if (antrieb === 'kette') drives.push(rollen - 1);
  else for (let i = rollen - 1; i >= 0; i -= 3) drives.push(i);
  return {
    rollen, teilung, d, breite, hoehe, anfang, ende, antrieb, side, laenge: (rollen - 1) * teilung + anfang + ende, drives,
    rolle: v.rolle === 'doppelkonisch' ? 'doppelkonisch' : 'zylindrisch',
    rahmen: v.rahmen === 'kasten' ? 'kasten' : 'wangen',
    fuesse: v.fuesse === 'verstellbar' ? 'verstellbar' : v.fuesse === 'keine' ? 'keine' : 'stuetzen',
    antriebLage: v.antriebLage === 'unten' ? 'unten' : 'seitlich',
  };
}

const fmt = (x: number) => (Math.round(x * 10) / 10).toLocaleString('de-DE');

export const AR_FAMILY: GenFamily = {
  id: 'ar',
  code: 'Ar',
  name: 'Rollentransporteur',
  params: [
    { key: 'rollen', label: 'Anzahl Rollen', kind: 'number', default: 7, min: 1, max: 13, step: 1 },
    { key: 'teilung', label: 'Teilung', kind: 'number', unit: 'mm', default: 800, min: 100, max: 3000, step: 1, hint: 'Abstand Rollenmitte zu Rollenmitte' },
    { key: 'durchmesser', label: 'Rollen-Ø', kind: 'number', unit: 'mm', default: 265, min: 50, max: 800, step: 1 },
    { key: 'breite', label: 'Breite (Rollenlänge)', kind: 'number', unit: 'mm', default: 1000, min: 100, max: 6000, step: 1 },
    { key: 'hoehe', label: 'Höhe (Oberkante Rolle)', kind: 'number', unit: 'mm', default: 800, min: 100, max: 4000, step: 1 },
    { key: 'anfang', label: 'Überstand Anfang', kind: 'number', unit: 'mm', default: 150, min: 0, max: 3000, step: 1, hint: 'Einlaufkante bis Mitte erste Rolle' },
    { key: 'ende', label: 'Überstand Ende', kind: 'number', unit: 'mm', default: 150, min: 0, max: 3000, step: 1, hint: 'Mitte letzte Rolle bis Auslaufkante' },
    { key: 'antrieb', label: 'Antrieb', kind: 'choice', default: 'kette', options: [{ id: 'kette', label: 'Kette (1 Antrieb)' }, { id: 'zahnriemen', label: 'Zahnriemen (1 Antrieb je 3 Rollen)' }] },
    { key: 'seite', label: 'Antriebsseite', kind: 'choice', default: 'auto', options: [{ id: 'auto', label: 'Gegenüber WW-Seite' }, { id: 'links', label: 'Links' }, { id: 'rechts', label: 'Rechts' }] },
  ],
  parts: [
    { key: 'rolle', label: 'Rollenform', default: 'zylindrisch', options: [{ id: 'zylindrisch', label: 'Zylindrisch' }, { id: 'doppelkonisch', label: 'Doppelkonisch (V-Rolle, z. B. für Rundholz)' }] },
    { key: 'rahmen', label: 'Rahmen', default: 'wangen', options: [{ id: 'wangen', label: 'Offene Wangen auf Stützen' }, { id: 'kasten', label: 'Kastenrahmen bis zum Boden (verkleidet)' }] },
    { key: 'fuesse', label: 'Füße', default: 'stuetzen', options: [{ id: 'stuetzen', label: 'Stützen mit Fußplatte' }, { id: 'verstellbar', label: 'Stützen höhenverstellbar (Spindelfüße)' }, { id: 'keine', label: 'Keine (steht auf Unterbau)' }] },
    { key: 'antriebLage', label: 'Lage des Antriebs', default: 'seitlich', options: [{ id: 'seitlich', label: 'Seitlich außen' }, { id: 'unten', label: 'Unten unter dem Rahmen' }] },
  ],
  prices: [
    { key: 'rolle', label: 'je Rolle' },
    { key: 'antrieb', label: 'je Antrieb' },
  ],
  derive(values: GenValues, ctx: GenContext): GenDerived {
    const s = arShape(values, ctx);
    const frame = s.breite / 2 + AR_GAP + AR_WALL;
    const warnings: string[] = [];
    if (s.rollen > 1 && s.teilung < s.d) warnings.push('Die Teilung ist kleiner als der Rollen-Ø: die Rollen berühren sich.');
    if (s.anfang < s.d / 2) warnings.push('Überstand Anfang ist kleiner als der halbe Rollen-Ø: die erste Rolle steht über.');
    if (s.ende < s.d / 2) warnings.push('Überstand Ende ist kleiner als der halbe Rollen-Ø: die letzte Rolle steht über.');
    if (s.hoehe < s.d) warnings.push('Die Höhe ist kleiner als der Rollen-Ø.');
    if (s.antriebLage === 'unten' && s.hoehe - s.d < 450) warnings.push('Für den Antrieb unten ist unter dem Rahmen wenig Platz (Höhe erhöhen oder Antrieb seitlich).');
    return {
      dims: { laenge: s.laenge, breite: 2 * frame, hoehe: s.hoehe },
      counts: { rolle: s.rollen, antrieb: s.drives.length },
      summary: `${s.rollen} ${s.rollen === 1 ? 'Rolle' : 'Rollen'}${s.rolle === 'doppelkonisch' ? ' doppelkonisch' : ''} Ø ${fmt(s.d)} · Teilung ${fmt(s.teilung)} · L ${fmt(s.laenge)} × B ${fmt(s.breite)} mm · OK Rolle ${fmt(s.hoehe)} mm · ${s.antrieb === 'kette' ? 'Kettenantrieb' : `Zahnriemen, ${s.drives.length} ${s.drives.length === 1 ? 'Antrieb' : 'Antriebe'}`}`,
      portBox: { min: [-frame, 0, 0], max: [frame, s.laenge, s.hoehe] },
      warnings,
    };
  },
};
