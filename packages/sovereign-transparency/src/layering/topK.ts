import type {
  LayeredFragmentRecord,
  SovereignLayeredRetentionMode,
  SovereignLayeredTailMode
} from '../types';

export interface TopKInsertionResult {
  frontLayers: LayeredFragmentRecord[];
  tailLayers: LayeredFragmentRecord[];
}

export function selectTopKFragments(
  fragments: LayeredFragmentRecord[],
  layerBudget: number,
  tailMode: SovereignLayeredTailMode,
  retentionMode: SovereignLayeredRetentionMode
): TopKInsertionResult {
  const ordered = [...fragments].sort((left, right) =>
    compareByRetention(left, right, retentionMode)
  );

  if (ordered.length <= layerBudget) {
    return {
      frontLayers: ordered,
      tailLayers: []
    };
  }

  const frontLayers = ordered.slice(0, layerBudget);
  const remainingTail = ordered.slice(layerBudget);

  if (tailMode === 'drop-farthest') {
    return {
      frontLayers,
      tailLayers: []
    };
  }

  if (tailMode === 'merge-farthest') {
    return {
      frontLayers,
      tailLayers: [mergeLayers(remainingTail)]
    };
  }

  return {
    frontLayers,
    tailLayers: remainingTail
  };
}

export function insertFragmentTopK(
  frontLayers: LayeredFragmentRecord[],
  fragment: LayeredFragmentRecord,
  layerBudget: number,
  tailMode: SovereignLayeredTailMode
): TopKInsertionResult {
  const nextLayers = [...frontLayers, fragment].sort(compareFrontToBack);
  if (nextLayers.length <= layerBudget) {
    return {
      frontLayers: nextLayers,
      tailLayers: []
    };
  }

  const front = nextLayers.slice(0, layerBudget);
  const tail = nextLayers.slice(layerBudget);

  if (tailMode === 'drop-farthest') {
    return {
      frontLayers: front,
      tailLayers: []
    };
  }

  if (tailMode === 'merge-farthest') {
    return {
      frontLayers: front,
      tailLayers: [mergeLayers(tail)]
    };
  }

  return {
    frontLayers: front,
    tailLayers: tail
  };
}

export function sortFrontLayers(layers: LayeredFragmentRecord[]): LayeredFragmentRecord[] {
  return [...layers].sort(compareFrontToBack);
}

export function compareByRetention(
  left: LayeredFragmentRecord,
  right: LayeredFragmentRecord,
  retentionMode: SovereignLayeredRetentionMode
): number {
  return retentionKey(left, retentionMode) - retentionKey(right, retentionMode);
}

export function compareFrontToBack(
  left: LayeredFragmentRecord,
  right: LayeredFragmentRecord
): number {
  return left.depth - right.depth;
}

export function mergeLayers(layers: LayeredFragmentRecord[]): LayeredFragmentRecord {
  if (layers.length === 0) {
    return {
      depth: 1,
      premultipliedColor: [0, 0, 0],
      alpha: 0,
      transmittance: 1,
      roughness: 0,
      iorBucket: 0,
      thicknessBucket: 0,
      featureFlags: 0
    };
  }

  const merged = layers.reduce(
    (accumulator, layer) => {
      accumulator.depth = Math.max(accumulator.depth, layer.depth);
      accumulator.premultipliedColor[0] += layer.premultipliedColor[0];
      accumulator.premultipliedColor[1] += layer.premultipliedColor[1];
      accumulator.premultipliedColor[2] += layer.premultipliedColor[2];
      accumulator.alpha = clamp01(accumulator.alpha + layer.alpha);
      accumulator.transmittance *= layer.transmittance;
      accumulator.roughness = Math.max(accumulator.roughness, layer.roughness);
      accumulator.iorBucket = Math.max(accumulator.iorBucket, layer.iorBucket);
      accumulator.thicknessBucket = Math.max(
        accumulator.thicknessBucket,
        layer.thicknessBucket
      );
      accumulator.featureFlags |= layer.featureFlags;
      return accumulator;
    },
    {
      depth: 0,
      premultipliedColor: [0, 0, 0] as [number, number, number],
      alpha: 0,
      transmittance: 1,
      roughness: 0,
      iorBucket: 0,
      thicknessBucket: 0,
      featureFlags: 0
    }
  );

  return merged;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function retentionKey(
  layer: LayeredFragmentRecord,
  retentionMode: SovereignLayeredRetentionMode
): number {
  switch (retentionMode) {
    case 'transmission-priority':
      return layer.depth - layer.transmittance * 0.22 - layer.roughness * 0.06;
    case 'surface-priority':
      return layer.depth - layer.alpha * 0.05;
    case 'depth-only':
      return layer.depth;
  }
}
