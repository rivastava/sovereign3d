import { describe, expect, it } from 'vitest';
import { MeshPhysicalMaterial } from 'three';
import {
  buildCapturePasses,
  decodePackedDepthRgb
} from './SovereignLayeredFragmentCapture';

describe('SovereignLayeredFragmentCapture', () => {
  it('adds a back-face pass for transmissive materials', () => {
    const passes = buildCapturePasses(
      new MeshPhysicalMaterial({
        transmission: 0.95,
        thickness: 0.3
      })
    );

    expect(passes).toHaveLength(2);
    expect(passes[0]?.kind).toBe('front');
    expect(passes[1]?.kind).toBe('back');
  });

  it('decodes packed depth channels into a normalized value', () => {
    const depth = decodePackedDepthRgb(128, 64, 32);
    expect(depth).toBeGreaterThan(0);
    expect(depth).toBeLessThan(1);
  });
});
