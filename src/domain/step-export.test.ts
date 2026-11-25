import { describe, expect, it } from 'vitest';
import { num, placementMatrix, str, writeStep, type StepInput } from './step-export';
import { ifcGuid, writeIfc } from './ifc-export';

const input = (): StepInput => ({
  name: 'Testanlage', fileName: 't.step', system: 'Test', time: '2026-11-25T12:00:00',
  defs: [
    { key: 'rt', name: 'Rollentisch 3 m', shapes: [{ kind: 'box', min: [-600, -1500, 0], max: [600, 1500, 700] }] },
    { key: 'm', name: 'Netz', shapes: [{ kind: 'mesh', positions: [0, 0, 0, 100, 0, 0, 0, 100, 0, 0, 0, 100], indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3] }] },
  ],
  instances: [
    { def: 'rt', uid: 'a', tag: 'RT1', name: 'Rollentisch 3 m', matrix: placementMatrix(0, 1500, 0, 0) },
    { def: 'rt', uid: 'b', tag: 'RT2', name: 'Rollentisch 3 m', matrix: placementMatrix(2000, 0, 0, 90) },
    { def: 'm', uid: 'c', tag: 'Ar1', name: 'Fräse', matrix: placementMatrix(0, 0, 0, 0) },
    { def: 'm', uid: 'd', tag: 'Ar2', name: 'Fräse', matrix: placementMatrix(0, 5000, 0, 0) },
  ],
});

describe('STEP-Export', () => {
  it('Zahlen und Texte im STEP-Format', () => {
    expect(num(1000)).toBe('1000.');
    expect(num(-0.5)).toBe('-0.5');
    expect(num(-0)).toBe('0.');
    expect(num(1.5e-21)).toBe('0.');
    expect(str("Fräse 'A'")).toBe("'Fr\\X2\\00E4\\X0\\se ''A'''");
  });
  it('Baugruppe mit mm, Kurzzeichen und Lage', () => {
    const t = writeStep(input());
    expect(t.startsWith('ISO-10303-21;')).toBe(true);
    expect(t).toContain('SI_UNIT(.MILLI.,.METRE.)');
    expect(t).toContain("NEXT_ASSEMBLY_USAGE_OCCURRENCE('RT1','RT1 Rollentisch 3 m'");
    expect(t).toContain("PRODUCT('RT2','RT2 Rollentisch 3 m'");
    // RT2 um 90° gedreht: X-Achse zeigt nach +Y
    expect(t).toContain("CARTESIAN_POINT('',(2000.,0.,0.))");
    expect(t).toContain("DIRECTION('',(0.,1.,0.))");
    expect(t.match(/MANIFOLD_SOLID_BREP/g)?.length).toBe(2);
    expect(t.match(/ADVANCED_FACE/g)?.length).toBe(12);
    // Netz nur einmal geschrieben, zweimal eingebaut
    expect(t.match(/FACETED_BREP\('/g)?.length).toBe(1);
    expect(t.match(/NEXT_ASSEMBLY_USAGE_OCCURRENCE/g)?.length).toBe(6);
    // alle Verweise zeigen auf vorhandene Einträge
    const max = Number(/#(\d+)=[^\n]*;\nENDSEC;/.exec(t)![1]);
    for (const m of t.matchAll(/#(\d+)/g)) expect(Number(m[1])).toBeLessThanOrEqual(max);
  });
});

describe('IFC-Export', () => {
  it('GUID: 22 Zeichen, gleich für gleichen Text', () => {
    expect(ifcGuid('x')).toHaveLength(22);
    expect(ifcGuid('x')).toBe(ifcGuid('x'));
    expect(ifcGuid('x')).not.toBe(ifcGuid('y'));
    expect(/^[0-3]/.test(ifcGuid('abc'))).toBe(true);
  });
  it('Elemente mit Kurzzeichen, mm, Eigenschaften', () => {
    const t = writeIfc({ ...input(), projectKey: 'p1' });
    expect(t).toContain("FILE_SCHEMA(('IFC4'))");
    expect(t).toContain('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)');
    expect(t.match(/IFCBUILDINGELEMENTPROXY\(/g)?.length).toBe(4);
    expect(t).toContain(",'RT1','Rollentisch 3 m','Rollentisch 3 m',");
    expect(t.match(/IFCTRIANGULATEDFACESET/g)?.length).toBe(1);
    expect(t.match(/IFCMAPPEDITEM/g)?.length).toBe(2);
    expect(t).toContain("IFCPROPERTYSINGLEVALUE('Kurzzeichen',$,IFCLABEL('Ar2'),$)");
  });
});
