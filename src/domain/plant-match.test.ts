import { describe, expect, it } from 'vitest';
import type { LineFieldDef, Project } from './catalog';
import { cleanLineLayout, resolveLineLayout } from './line-layout';
import { adoptFromTemplate, matchCriteria, rankProjects } from './plant-match';

const own: LineFieldDef[] = [
  { key: 'lt', label: 'Linientyp', type: 'select', options: ['PROmax', 'PRO S'], sort: 1 },
  { key: 'bf', label: 'bogenfolgend', type: 'select', options: ['ja', 'nein'], sort: 2 },
  { key: 'kh', label: 'KH', type: 'select', options: ['ja', 'nein'], sort: 3 },
  { key: 'vs', label: 'Seitenbretter Vorschnitt', type: 'number', unit: 'Stück', sort: 4 },
  { key: 'ns', label: 'Seitenbretter Nachschnitt', type: 'number', unit: 'Stück', sort: 5 },
  { key: 'tsm', label: 'TSM', type: 'select', options: [], sort: 6 },
];
const fieldsOf = (items = resolveLineLayout(null, own)) => items.flatMap((e) => (e.kind === 'field' ? [{ item: e.item, field: e.field }] : []));
const proj = (id: string, line: Project['line'], updatedAt = 1): Project => ({ id, name: id, items: [], line, createdAt: 0, updatedAt });

describe('Anlagen-Vorschlag', () => {
  it('Standard-Kriterien = Bastis Felder ohne Höhe, Name, Kunde, TSM', () => {
    expect(matchCriteria(fieldsOf()).map((c) => c.key)).toEqual(['ww', 'speed', 'woodMax', 'woodMin', 'diaMax', 'lt', 'bf', 'kh', 'vs', 'ns']);
  });

  it('Punkte, grün/rot, Toleranz, mindestens, leere Felder zählen nicht', () => {
    const crits = matchCriteria(fieldsOf());
    const want = { ww: 'WWR' as const, woodMax: 6400, woodMin: 2000, diaMax: 500, speed: 120, extra: { lt: 'PROmax', kh: 'ja', ns: 3 } };
    const a = proj('a', { ww: 'WWR', woodMax: 6200, woodMin: 2000, diaMax: 600, speed: 125, extra: { lt: 'PROmax', kh: 'nein', ns: 3, bf: 'ja' } });
    const b = proj('b', { ww: 'WWL', woodMax: 5200, woodMin: 3000, diaMax: 400, speed: 100, extra: { lt: 'PRO S', kh: 'ja' } });
    const c = proj('c', {}); // ohne Werte → nicht im Vorschlag
    const r = rankProjects([b, c, a], want, crits);
    expect(r.map((x) => x.project.id)).toEqual(['a', 'b']);
    expect([r[0].hits, r[0].total]).toEqual([7, 8]); // kh weicht ab; bf und vs sind neu leer
    expect(r[0].cells.find((x) => x.key === 'kh')?.state).toBe('bad');
    expect(r[0].cells.find((x) => x.key === 'bf')?.state).toBe('skip');
    expect(r[0].hints).toEqual(['KH weicht ab (Vorlage: nein, neu: ja)']);
    expect(r[1].cells.find((x) => x.key === 'diaMax')?.hint).toBe('Max Durchmesser zu klein (Vorlage: 400 mm, neu: 500 mm)');
    expect(r[1].cells.find((x) => x.key === 'ns')?.hint).toBe('Seitenbretter Nachschnitt fehlt bei der Vorlage (neu: 3 Stück)');
  });

  it('Einstellung im Admin: aus, Gewicht, eigener Hinweis', () => {
    const items = resolveLineLayout(null, own).map((e) => e.item);
    const set = items.map((it) => (it.ref === 'kh' ? { ...it, match: { on: true, weight: 3, hint: 'KH muss nachgerüstet werden ({neu})' } }
      : it.ref === 'speed' ? { ...it, match: { on: false } } : it));
    const clean = cleanLineLayout(set, own);
    const crits = matchCriteria(fieldsOf(resolveLineLayout(clean, own)));
    expect(crits.some((c) => c.key === 'speed')).toBe(false);
    const r = rankProjects([proj('a', { speed: 1, extra: { kh: 'nein' } })], { speed: 100, extra: { kh: 'ja' } }, crits)[0];
    expect([r.score, r.max]).toEqual([0, 3]);
    expect(r.hints).toEqual(['KH muss nachgerüstet werden (ja)']);
  });

  it('Gleichstand: näher an den Zahlen zuerst', () => {
    const crits = matchCriteria(fieldsOf());
    const r = rankProjects([proj('weit', { woodMax: 6800 }, 9), proj('nah', { woodMax: 6500 }, 1)], { woodMax: 6400 }, crits);
    expect(r.map((x) => x.project.id)).toEqual(['nah', 'weit']);
  });

  it('Übernahme: neue Werte, Höhe wandert mit, Handwerte der Vorkonfiguration zurück, alte Linienwerte gemerkt', () => {
    const src: Project = {
      ...proj('v', { woodMax: 5200, woodMin: 2000, speed: 100, z: 500 }),
      items: [{ uid: 'p1', assetId: 'ar', place: { x: 0, y: 0, z: 500, rot: 0 }, gen: { cfg: { family: 'pa' }, values: {}, preset: 'x', manual: ['n'] } } as never],
    };
    const r = adoptFromTemplate(src, { woodMax: 6400, woodMin: 2000, speed: 100, z: 700 });
    expect(r.reline).toEqual({ woodMax: 5200, woodMin: 2000, speed: 100 });
    expect(r.items[0].place?.z).toBe(700);
    expect(r.items[0].gen?.manual).toBeUndefined();
    expect(src.items[0].gen?.manual).toEqual(['n']);
    expect(adoptFromTemplate(src, { woodMax: 5200, woodMin: 2000, speed: 100 }).reline).toBeUndefined();
  });
});
