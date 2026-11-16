import { describe, expect, it } from 'vitest';
import { countUsage, quotaDay, sessionUsage, total } from './usage';

describe('usage', () => {
  it('Firebase-Tag wechselt um 9:00 Uhr Berlin (Mitternacht Pazifik)', () => {
    expect(quotaDay(new Date('2026-11-16T07:59:00Z'))).toBe('2026-11-15');
    expect(quotaDay(new Date('2026-11-16T08:01:00Z'))).toBe('2026-11-16');
  });
  it('zählt je Collection', () => {
    countUsage('reads', 'assets', 145);
    countUsage('reads', 'projects', 3);
    countUsage('writes', 'projects');
    expect(sessionUsage().reads.assets).toBe(145);
    expect(total(sessionUsage().reads)).toBe(148);
    expect(total(sessionUsage().writes)).toBe(1);
  });
});
