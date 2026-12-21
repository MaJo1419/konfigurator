import { describe, expect, it } from 'vitest';
import { angleDiff } from './vr-people';

describe('angleDiff (0.498)', () => {
  it('nimmt den kurzen Weg', () => {
    expect(angleDiff(0.1, -0.1)).toBeCloseTo(0.2);
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(-0.2);
  });
});
