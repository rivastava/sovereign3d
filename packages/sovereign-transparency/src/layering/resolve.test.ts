import { describe, expect, it } from 'vitest';
import { DEFAULT_SOVEREIGN_LAYERED_OPTIONS } from '../defaults';
import { createLayeredFragmentRecord } from './fragmentRecord';
import { resolveSovereignLayeredStack } from './resolve';

describe('resolveSovereignLayeredStack', () => {
  it('resolves front layers with bounded alpha and color', () => {
    const front = createLayeredFragmentRecord({
      depth: 0.2,
      color: [1, 0, 0],
      alpha: 0.5
    });
    const back = createLayeredFragmentRecord({
      depth: 0.6,
      color: [0, 0, 1],
      alpha: 0.5
    });

    const result = resolveSovereignLayeredStack(
      [back, front],
      {
        ...DEFAULT_SOVEREIGN_LAYERED_OPTIONS,
        layerBudget: 2
      }
    );

    expect(result.frontLayers).toHaveLength(2);
    expect(result.alpha).toBeGreaterThan(0.5);
    expect(result.alpha).toBeLessThanOrEqual(1);
    expect(result.color[0]).toBeGreaterThan(0);
    expect(result.color[2]).toBeGreaterThan(0);
  });
});
