import type { LayeredFragmentRecord } from '../types';

export const FEATURE_TRANSMISSION = 1 << 0;
export const FEATURE_CLEARCOAT = 1 << 1;

export function bucketIor(ior: number): number {
  return Math.max(0, Math.min(7, Math.round((ior - 1) * 8)));
}

export function bucketThickness(thickness: number): number {
  return Math.max(0, Math.min(7, Math.round(thickness * 2)));
}

export function createLayeredFragmentRecord(input: {
  depth: number;
  color: [number, number, number];
  alpha: number;
  transmittance?: number;
  roughness?: number;
  ior?: number;
  thickness?: number;
  transmission?: boolean;
  clearcoat?: boolean;
}): LayeredFragmentRecord {
  const alpha = clamp01(input.alpha);
  return {
    depth: input.depth,
    premultipliedColor: input.color.map((channel) => channel * alpha) as [
      number,
      number,
      number
    ],
    alpha,
    transmittance: input.transmittance ?? 1 - alpha,
    roughness: input.roughness ?? 0,
    iorBucket: bucketIor(input.ior ?? 1.5),
    thicknessBucket: bucketThickness(input.thickness ?? 0),
    featureFlags:
      (input.transmission ? FEATURE_TRANSMISSION : 0) |
      (input.clearcoat ? FEATURE_CLEARCOAT : 0)
  };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
