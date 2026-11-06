import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildParts, buildRollentransporteur } from '@/render3d/parametric';
import { defaultParametric, paramPrice, paramValues, TEMPLATES, type ParamValues } from './parametric';
import { rtVorlage } from './rt-vorlage';
import { applyRules, checkVorlage, evaluateDocks, evaluateParts, evaluateVorlage, vorlageToTemplate, vorlageValues } from './templates';

/** Je Bauteilname die Außenmaße aller Stücke (gerundet, sortiert) */
function boxes(g: THREE.Group): Record<string, string[]> {
  g.updateMatrixWorld(true);
  const out: Record<string, string[]> = {};
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    let name = o.name || o.parent?.name || '';
    if (name.startsWith('Wange')) name = 'Wange';
    if (name.startsWith('Leitkeil')) name = 'Leitkeil';
    name = name.replace(/ \d+$/, '');
    const b = new THREE.Box3().setFromObject(o);
    const r = (x: number) => (Math.round(x * 2) / 2).toFixed(1);
    let sig = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(r).join(' ');
    if (name === 'Leitkeil' || name === 'Ausrichtrolle') {
      // Keil und Kegel: auch die Ecken vergleichen (Richtung)
      const pos = o.geometry.getAttribute('position');
      const pts = new Set<string>();
      for (let i = 0; i < pos.count; i++) pts.add(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).toArray().map(r).join(','));
      sig += ` | ${[...pts].sort().join(' ')}`;
    }
    (out[name] ??= []).push(sig);
  });
  for (const k of Object.keys(out)) out[k].sort();
  return out;
}

const CASES: ParamValues[] = [
  {},
  { rollen: 13, antrieb: 'zahn', ww: 'rechts', einfL: false, einfRLaenge: 2000 },
  { rollen: 1, teilung: 500, hoehe: 200, durchmesser: 400 },
  { rollen: 7, antrieb: 'zahn', hue: true, huePos: 99999, bleche: true, blecheAnz: 12, anlEinheit: true, kettenanlauf: true, tisch: true, tischLaenge: 300 },
  { rollen: 4, tisch: true, tischLaenge: 2500, rv: true, leitplanken: true, leitkeile: true, trichterOeffnung: 5000 },
  { rollen: 9, teilung: 1200, rv: true, rvPos: 1000, leitplanken: true, leitkeile: true, trichterLaenge: 900, trichterOeffnung: 300, hoehe: 3000 },
];

describe('Rollentransporteur als Vorlage', () => {
  const v = rtVorlage();
  const full = { ...v, createdAt: 0, updatedAt: 0 };

  it('hat keine Fehler', () => {
    expect(checkVorlage(v)).toEqual([]);
  });

  it.each(CASES)('gleiches 3D-Modell wie die fest programmierte Version (%o)', (vals) => {
    const def = defaultParametric('rollentransporteur');
    def.values = { ...def.values, ...vals };
    const coded = boxes(buildRollentransporteur(paramValues(def)));
    const r = evaluateParts(v, def.values);
    expect(r.errors).toEqual({});
    expect(boxes(buildParts(r.instances))).toEqual(coded);
  });

  it.each(CASES)('gleiche Andockpunkte (%o)', (vals) => {
    const def = defaultParametric('rollentransporteur');
    def.values = { ...def.values, ...vals, tisch: true };
    const coded = TEMPLATES.rollentransporteur.docks!(paramValues(def));
    const r = evaluateDocks(v, def.values);
    expect(r.errors).toEqual({});
    expect(r.docks).toEqual(coded);
  });

  it.each(CASES)('gleicher Preis (%o)', (vals) => {
    const def = defaultParametric('rollentransporteur');
    def.values = { ...def.values, ...vals, hue: true, bleche: true, tisch: true, rv: true, leitkeile: true };
    def.prices = { rolle: 450, antrieb: 1800, hue: 900, bleche: 120, anlEinheit: 700, kettenanlauf: 650, tisch: 1100, rv: 1300, leitplanken: 800, leitkeile: 400 };
    const coded = paramPrice(def, paramValues(def));
    expect(evaluateVorlage(v, def.values, def.prices).price).toBeCloseTo(coded, 6);
  });

  it('Kurzbeschreibung und Ergebnisse', () => {
    const t = vorlageToTemplate(full);
    const vals = { ...defaultParametric('rollentransporteur').values, hue: true, tisch: true };
    expect(t.summary(vals)).toBe('6 Rollen · Teilung 800 · Ø 265 · L 4300 × B 1200 · H 1000 mm · Kette · WW links · Höhenüberwachung, Anlauftisch 1000 mm');
    expect(t.derived(vals).map((d) => d.label)).toEqual(['laenge', 'antriebe', 'antrieb_sitzt', 'ausstattung']);
  });
});

describe('Regeln des Rollentransporteurs', () => {
  const v = rtVorlage();
  it('blendet aus, setzt Werte und meldet', () => {
    const vals = vorlageValues(v, { tisch: false, trichterOeffnung: 3000, breite: 1200, hoehe: 200, durchmesser: 265 });
    const st = applyRules(v, vals);
    expect(st.errors).toEqual({});
    expect(st.hidden).toContain('tischLaenge');
    expect(st.values.trichterOeffnung).toBe(1200);
    expect(st.locked).toEqual([]);
    expect(st.messages.map((m) => m.level)).toEqual(['warnung']);
  });
  it('Fehler-Meldung und Regel „Wert setzen“ wirken über die Vorlage auf Asset-Werte', () => {
    const w = { ...v, createdAt: 0, updatedAt: 0, rules: [{ ...v.rules![0], when: 'rollen > 10', action: 'setzen' as const, target: 'antrieb', value: '"zahn"' },
      { ...v.rules![0], when: 'UND(leitkeile; NICHT(leitplanken))', action: 'meldung' as const, level: 'fehler' as const, text: 'Leitkeile nur mit Leitplanken' }] };
    const t = vorlageToTemplate(w);
    const vals = vorlageValues(w, { rollen: 12, antrieb: 'kette', leitkeile: true });
    expect(t.rules!(vals).messages).toEqual([{ level: 'fehler', text: 'Leitkeile nur mit Leitplanken' }]);
    t.fix!(vals);
    expect(vals.antrieb).toBe('zahn');
  });
});
