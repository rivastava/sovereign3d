import {
  insertFragmentTopK,
  mergeLayers,
  sortFrontLayers
} from './topK';
import type {
  LayeredFragmentRecord,
  LayeredResolveResult,
  SovereignLayeredOptions
} from '../types';

export function resolveSovereignLayeredStack(
  fragments: LayeredFragmentRecord[],
  options: SovereignLayeredOptions
): LayeredResolveResult {
  let frontLayers: LayeredFragmentRecord[] = [];
  let tailLayers: LayeredFragmentRecord[] = [];

  for (const fragment of fragments) {
    const insertion = insertFragmentTopK(
      frontLayers,
      fragment,
      options.layerBudget,
      options.tailMode
    );
    frontLayers = insertion.frontLayers;
    tailLayers = [...tailLayers, ...insertion.tailLayers];
  }

  const sortedFrontLayers = sortFrontLayers(frontLayers);
  const mergedTail =
    tailLayers.length > 0 ? [mergeLayers(tailLayers)] : [];

  const resolved = compositeFrontToBack([...sortedFrontLayers, ...mergedTail]);
  return {
    frontLayers: sortedFrontLayers,
    tail: mergedTail,
    color: resolved.color,
    alpha: resolved.alpha,
    transmittance: resolved.transmittance
  };
}

export function compositeFrontToBack(
  layers: LayeredFragmentRecord[]
): Pick<LayeredResolveResult, 'color' | 'alpha' | 'transmittance'> {
  let remaining = 1;
  let alpha = 0;
  const color: [number, number, number] = [0, 0, 0];

  for (const layer of sortFrontLayers(layers)) {
    color[0] += layer.premultipliedColor[0] * remaining;
    color[1] += layer.premultipliedColor[1] * remaining;
    color[2] += layer.premultipliedColor[2] * remaining;
    alpha += layer.alpha * remaining;
    remaining *= layer.transmittance;
  }

  return {
    color,
    alpha: Math.max(0, Math.min(1, alpha)),
    transmittance: remaining
  };
}
