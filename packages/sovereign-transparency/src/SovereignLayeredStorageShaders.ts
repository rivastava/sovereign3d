import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';
import type {
  SovereignLayeredChampionConfig,
  SovereignLayeredStorageKernelSources
} from './types';

export function generateSovereignLayeredStorageKernelSources(
  champion: SovereignLayeredChampionConfig = SOVEREIGN_LAYERED_V1_CHAMPION
): SovereignLayeredStorageKernelSources {
  const constants = buildChampionConstants(champion);
  return {
    insertWGSL: `
${constants}

struct FragmentRecord {
  depth: f32,
  alpha: f32,
  transmission: f32,
  roughness: f32,
  color: vec4<f32>,
};

struct TileRangeRecord {
  start: u32,
  count: u32,
  reserved0: u32,
  reserved1: u32,
};

@group(0) @binding(0) var<storage, read> rawCandidates: array<FragmentRecord>;
@group(0) @binding(1) var<storage, read> tileRanges: array<TileRangeRecord>;
@group(0) @binding(2) var<storage, read_write> topK: array<FragmentRecord>;
@group(0) @binding(3) var<storage, read_write> tail: array<FragmentRecord>;

fn empty_fragment() -> FragmentRecord {
  return FragmentRecord(1.0, 0.0, 1.0, 0.0, vec4<f32>(0.0));
}

fn retention_key(fragment: FragmentRecord) -> f32 {
  switch SLT_RETENTION_MODE {
    case 1u: {
      return fragment.depth - fragment.transmission * 0.22 - fragment.roughness * 0.06;
    }
    case 2u: {
      return fragment.depth - fragment.alpha * 0.05;
    }
    default: {
      return fragment.depth;
    }
  }
}

fn merge_tail(existing: FragmentRecord, fragment: FragmentRecord) -> FragmentRecord {
  return FragmentRecord(
    max(existing.depth, fragment.depth),
    clamp(existing.alpha + fragment.alpha, 0.0, 1.0),
    existing.transmission * fragment.transmission,
    max(existing.roughness, fragment.roughness),
    vec4<f32>(existing.color.rgb + fragment.color.rgb, 0.0)
  );
}

@compute @workgroup_size(1, 1, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) grid: vec3<u32>) {
  let tileIndex = gid.y * grid.x + gid.x;
  if (gid.x >= grid.x || gid.y >= grid.y || tileIndex >= arrayLength(&tail)) {
    return;
  }

  let range = tileRanges[tileIndex];
  var mergedTail = empty_fragment();

  for (var layerIndex: u32 = 0u; layerIndex < SLT_LAYER_BUDGET; layerIndex = layerIndex + 1u) {
    topK[tileIndex * SLT_LAYER_BUDGET + layerIndex] = empty_fragment();
  }
  tail[tileIndex] = empty_fragment();

  for (var candidateIndex: u32 = 0u; candidateIndex < range.count; candidateIndex = candidateIndex + 1u) {
    let fragment = rawCandidates[range.start + candidateIndex];
    var insertAt: i32 = -1;

    for (var layerIndex: u32 = 0u; layerIndex < SLT_LAYER_BUDGET; layerIndex = layerIndex + 1u) {
      let slotIndex = tileIndex * SLT_LAYER_BUDGET + layerIndex;
      let slot = topK[slotIndex];

      if (slot.alpha <= 0.0 || retention_key(fragment) < retention_key(slot)) {
        insertAt = i32(layerIndex);
        break;
      }
    }

    if (insertAt >= 0) {
      var displaced = fragment;
      for (var layerIndex: i32 = insertAt; layerIndex < i32(SLT_LAYER_BUDGET); layerIndex = layerIndex + 1) {
        let slotIndex = tileIndex * SLT_LAYER_BUDGET + u32(layerIndex);
        let previous = topK[slotIndex];
        topK[slotIndex] = displaced;
        displaced = previous;
      }

      if (displaced.alpha > 0.0 && SLT_TAIL_MODE != 0u) {
        mergedTail = merge_tail(mergedTail, displaced);
      }
    } else if (SLT_TAIL_MODE != 0u) {
      mergedTail = merge_tail(mergedTail, fragment);
    }
  }

  tail[tileIndex] = mergedTail;
}
`.trim(),
    resolveWGSL: `
${constants}

struct FragmentRecord {
  depth: f32,
  alpha: f32,
  transmission: f32,
  roughness: f32,
  color: vec4<f32>,
};

@group(0) @binding(0) var<storage, read> topK: array<FragmentRecord>;
@group(0) @binding(1) var<storage, read> tail: array<FragmentRecord>;
@group(0) @binding(2) var<storage, read> stats: array<u32>;
@group(0) @binding(3) var outputTexture: texture_storage_2d<rgba8unorm, write>;

fn resolve_color(index: u32) -> vec4<f32> {
  var remaining = 1.0;
  var color = vec3<f32>(0.0);
  for (var i: u32 = 0u; i < SLT_LAYER_BUDGET; i = i + 1u) {
    let fragment = topK[index * SLT_LAYER_BUDGET + i];
    let alpha = clamp(fragment.alpha, 0.0, 1.0);
    color += fragment.color.rgb * remaining;
    let alphaTransmission = max(0.0, 1.0 - alpha * SLT_TRANSMISSION_GAIN);
    let transmission = select(
      alphaTransmission,
      clamp(mix(alphaTransmission, fragment.transmission, 0.65), 0.0, 1.0),
      SLT_TRANSMISSION_MODE == 1u
    );
    remaining *= transmission;
  }
  let tailFragment = tail[index];
  color += tailFragment.color.rgb * remaining * SLT_TAIL_GAIN;
  return vec4<f32>(color, 1.0 - remaining);
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let outputSize = textureDimensions(outputTexture);
  if (gid.x >= u32(outputSize.x) || gid.y >= u32(outputSize.y)) {
    return;
  }

  let tileX = min(gid.x / SLT_TILE_SIZE, (u32(outputSize.x) + SLT_TILE_SIZE - 1u) / SLT_TILE_SIZE - 1u);
  let tileY = min(gid.y / SLT_TILE_SIZE, (u32(outputSize.y) + SLT_TILE_SIZE - 1u) / SLT_TILE_SIZE - 1u);
  let tilesX = (u32(outputSize.x) + SLT_TILE_SIZE - 1u) / SLT_TILE_SIZE;
  let tileIndex = tileY * tilesX + tileX;
  let pixel = vec2<i32>(gid.xy);
  let output = resolve_color(tileIndex);
  textureStore(outputTexture, pixel, output);
}
`.trim()
  };
}

function buildChampionConstants(champion: SovereignLayeredChampionConfig): string {
  return `
const SLT_LAYER_BUDGET: u32 = ${champion.layerBudget}u;
const SLT_TILE_SIZE: u32 = ${champion.tileSize}u;
const SLT_TRANSMISSION_GAIN: f32 = ${champion.transmissionGain.toFixed(6)};
const SLT_ROUGHNESS_GAIN: f32 = ${champion.roughnessGain.toFixed(6)};
const SLT_TAIL_GAIN: f32 = ${champion.tailGain.toFixed(6)};
const SLT_SURFACE_ALPHA_GAIN: f32 = ${champion.surfaceAlphaGain.toFixed(6)};
const SLT_SURFACE_COLOR_GAIN: f32 = ${champion.surfaceColorGain.toFixed(6)};
const SLT_RETENTION_MODE: u32 = ${encodeRetentionMode(champion.retentionMode)}u;
const SLT_TAIL_MODE: u32 = ${encodeTailMode(champion.tailMode)}u;
const SLT_TRANSMISSION_MODE: u32 = ${encodeTransmissionMode(champion.transmissionMode)}u;
`.trim();
}

function encodeRetentionMode(mode: SovereignLayeredChampionConfig['retentionMode']): number {
  switch (mode) {
    case 'depth-only':
      return 0;
    case 'transmission-priority':
      return 1;
    case 'surface-priority':
      return 2;
  }
}

function encodeTailMode(mode: SovereignLayeredChampionConfig['tailMode']): number {
  switch (mode) {
    case 'drop-farthest':
      return 0;
    case 'merge-farthest':
      return 1;
    case 'weighted-collapse':
      return 2;
  }
}

function encodeTransmissionMode(
  mode: SovereignLayeredChampionConfig['transmissionMode']
): number {
  switch (mode) {
    case 'screen-refraction':
      return 0;
    case 'attenuated-mix':
      return 1;
  }
}
