import { describe, expect, it } from 'vitest';
import { byUse, countPortUsage, useScore } from './port-usage';

const it_ = (uid: string, assetId: string, parent?: string | null, parentPort?: string) =>
  ({ uid, assetId, selections: {}, ...(parent !== undefined ? { parent } : {}), ...(parentPort ? { parentPort } : {}) });

describe('port-usage', () => {
  const projects = [
    { id: 'a', updatedAt: 100, items: [it_('1', 'csmk', null), it_('2', 'vzo-460', '1', 'VZO'), it_('3', 'rt', '2', 'Vorne')] },
    { id: 'b', updatedAt: 200, items: [it_('1', 'csmk', null), it_('2', 'vzo-285', '1', 'VZO')] },
    { id: 'c', updatedAt: 300, items: [it_('1', 'csmk2', null), it_('2', 'vzo-460', '1', ' vzo ')] },
    // alt: ohne Punkt → zählt nicht
    { id: 'd', updatedAt: 400, items: [it_('1', 'csmk', null), it_('2', 'vzo-285')] },
  ];
  const u = countPortUsage(projects);

  it('zählt je Punktname über alle Anlagen und je Maschine + Punkt', () => {
    expect(useScore(u, 'csmk', 'VZO', 'vzo-460')).toEqual({ host: 1, port: 2, last: 300 });
    expect(useScore(u, 'csmk', 'VZO', 'vzo-285')).toEqual({ host: 1, port: 1, last: 200 });
    expect(useScore(u, 'csmk', 'VZO', 'rt')).toEqual({ host: 0, port: 0, last: 0 });
    expect(useScore(u, 'vzo-460', 'Vorne', 'rt').port).toBe(1);
  });

  it('meistgenutzt zuerst, bei Gleichstand zuletzt genutzt', () => {
    const ids = ['vzo-285', 'rt', 'vzo-460'];
    ids.sort((a, b) => byUse(useScore(u, 'csmk2', 'VZO', a), useScore(u, 'csmk2', 'VZO', b)));
    expect(ids).toEqual(['vzo-460', 'vzo-285', 'rt']);
  });

  it('Anlage doppelt in der Liste zählt einmal', () => {
    expect(useScore(countPortUsage([projects[1], projects[1]]), 'csmk', 'VZO', 'vzo-285').port).toBe(1);
  });
});
