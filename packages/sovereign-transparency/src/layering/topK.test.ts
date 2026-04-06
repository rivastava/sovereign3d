import { describe, expect, it } from 'vitest';
import { createLayeredFragmentRecord } from './fragmentRecord';
import { insertFragmentTopK, selectTopKFragments, sortFrontLayers } from './topK';

describe('top-k layering', () => {
  it('keeps the nearest fragments in front-to-back order', () => {
    const a = createLayeredFragmentRecord({
      depth: 0.8,
      color: [1, 0, 0],
      alpha: 0.4
    });
    const b = createLayeredFragmentRecord({
      depth: 0.2,
      color: [0, 1, 0],
      alpha: 0.4
    });
    const c = createLayeredFragmentRecord({
      depth: 0.5,
      color: [0, 0, 1],
      alpha: 0.4
    });

    let frontLayers = sortFrontLayers([a, b]);
    const insertion = insertFragmentTopK(frontLayers, c, 2, 'drop-farthest');
    frontLayers = insertion.frontLayers;

    expect(frontLayers.map((layer) => layer.depth)).toEqual([0.2, 0.5]);
    expect(insertion.tailLayers).toHaveLength(0);
  });

  it('produces a merged tail when using merge-farthest', () => {
    const fragments = [0.1, 0.2, 0.3].map((depth) =>
      createLayeredFragmentRecord({
        depth,
        color: [1, 1, 1],
        alpha: 0.25
      })
    );

    let frontLayers = [fragments[0], fragments[1]];
    const insertion = insertFragmentTopK(frontLayers, fragments[2], 2, 'merge-farthest');
    frontLayers = insertion.frontLayers;

    expect(frontLayers).toHaveLength(2);
    expect(insertion.tailLayers).toHaveLength(1);
    expect(insertion.tailLayers[0].alpha).toBeGreaterThan(0);
  });

  it('uses transmission-priority retention when selecting the front set', () => {
    const transmissionHeavy = createLayeredFragmentRecord({
      depth: 0.44,
      color: [0.8, 0.9, 1],
      alpha: 0.1,
      transmittance: 0.95,
      roughness: 0.05,
      transmission: true
    });
    const nearerSurface = createLayeredFragmentRecord({
      depth: 0.41,
      color: [1, 0.5, 0.5],
      alpha: 0.45,
      transmittance: 0.55,
      roughness: 0.25
    });
    const farSurface = createLayeredFragmentRecord({
      depth: 0.7,
      color: [0.3, 1, 0.4],
      alpha: 0.35
    });

    const selection = selectTopKFragments(
      [nearerSurface, transmissionHeavy, farSurface],
      2,
      'merge-farthest',
      'transmission-priority'
    );

    expect(selection.frontLayers.map((layer) => layer.depth)).toEqual([0.44, 0.41]);
    expect(selection.tailLayers).toHaveLength(1);
    expect(selection.tailLayers[0].depth).toBeCloseTo(0.7);
  });
});
