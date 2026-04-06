import {
  Mesh,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  Vector2,
  Vector3,
  type Material,
  type Object3D
} from 'three';
import { collectTransparentMeshSupport } from './classification';
import { createLayeredFragmentRecord } from './layering/fragmentRecord';
import { mergeLayers, selectTopKFragments } from './layering/topK';
import type {
  LayeredFragmentRecord,
  SovereignLayeredChampionConfig,
  SovereignLayeredStorageMemoryLayout
} from './types';

const FLOATS_PER_FRAGMENT = 8;
const TILE_SAMPLE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.5],
  [0.2, 0.2],
  [0.8, 0.2],
  [0.2, 0.8],
  [0.8, 0.8]
];
const TRANSMISSION_SLICE_DEPTH_SPREAD = 0.04;
const EMPTY_FRAGMENT = createLayeredFragmentRecord({
  depth: 1,
  color: [0, 0, 0],
  alpha: 0,
  transmittance: 1
});

interface TileCoverageSample {
  coverage: number;
  depth: number;
  depthSum: number;
  sampleCount: number;
  minDepth: number;
  maxDepth: number;
}

export interface SovereignLayeredStorageTileRecord {
  tileIndex: number;
  frontLayers: LayeredFragmentRecord[];
  tailLayer: LayeredFragmentRecord;
  rawFragmentCount: number;
}

export interface SovereignLayeredStorageSubmission {
  rawCandidateData: Float32Array;
  tileRangeData: Uint32Array;
  frontData: Float32Array;
  tailData: Float32Array;
  tileRecords: SovereignLayeredStorageTileRecord[];
  submittedTileCount: number;
  submittedFragmentCount: number;
  meshCount: number;
}

export interface TileCoverageAccumulator {
  coverage: number;
  depthSum: number;
  sampleCount: number;
  minDepth: number;
  maxDepth: number;
}

export function collectSovereignLayeredStorageSubmission(
  root: Object3D,
  camera: PerspectiveCamera,
  layout: SovereignLayeredStorageMemoryLayout,
  champion: SovereignLayeredChampionConfig
): SovereignLayeredStorageSubmission {
  const tileFragments = new Map<number, LayeredFragmentRecord[]>();
  let meshCount = 0;
  let submittedFragmentCount = 0;

  camera.updateMatrixWorld();

  for (const entry of collectTransparentMeshSupport(root)) {
    if (!entry.supported) {
      continue;
    }

    const material = getRepresentativeMaterial(entry.mesh.material);
    if (!material) {
      continue;
    }

    const meshTileFragments = collectMeshTileFragments(entry.mesh, material, camera, layout);
    if (meshTileFragments.size === 0) {
      continue;
    }

    meshCount += 1;
    for (const [tileIndex, meshFragments] of meshTileFragments) {
      const existing = tileFragments.get(tileIndex);
      const fragments = Array.isArray(existing) ? existing : [];
      fragments.push(...meshFragments);
      tileFragments.set(tileIndex, fragments);
      submittedFragmentCount += meshFragments.length;
    }
  }

  return buildSovereignLayeredStorageSubmission(
    tileFragments,
    layout,
    champion,
    meshCount,
    submittedFragmentCount
  );
}

export function buildSovereignLayeredStorageSubmission(
  tileFragments: Map<number, LayeredFragmentRecord[]>,
  layout: SovereignLayeredStorageMemoryLayout,
  champion: SovereignLayeredChampionConfig,
  meshCount: number,
  submittedFragmentCount: number
): SovereignLayeredStorageSubmission {
  const frontData = new Float32Array(
    layout.tilesX * layout.tilesY * champion.layerBudget * FLOATS_PER_FRAGMENT
  );
  const tailData = new Float32Array(layout.tilesX * layout.tilesY * FLOATS_PER_FRAGMENT);
  const tileRangeData = new Uint32Array(layout.tilesX * layout.tilesY * 4);
  const tileRecords: SovereignLayeredStorageTileRecord[] = [];
  const rawCandidates: number[] = [];

  for (const [tileIndex, fragments] of tileFragments) {
    const candidateStart = rawCandidates.length / FLOATS_PER_FRAGMENT;
    for (const fragment of fragments) {
      appendFragment(rawCandidates, fragment);
    }
    const rangeOffset = tileIndex * 4;
    tileRangeData[rangeOffset + 0] = candidateStart;
    tileRangeData[rangeOffset + 1] = fragments.length;

    const selection = selectTopKFragments(
      fragments,
      champion.layerBudget,
      champion.tailMode,
      champion.retentionMode
    );
    const tailLayer =
      selection.tailLayers.length === 0
        ? EMPTY_FRAGMENT
        : selection.tailLayers.length === 1
          ? selection.tailLayers[0]
          : mergeLayers(selection.tailLayers);

    writeFrontLayers(frontData, tileIndex, selection.frontLayers, champion.layerBudget);
    writeFragment(tailData, tileIndex * FLOATS_PER_FRAGMENT, tailLayer);

    tileRecords.push({
      tileIndex,
      frontLayers: selection.frontLayers,
      tailLayer,
      rawFragmentCount: fragments.length
    });
  }

  return {
    rawCandidateData: new Float32Array(rawCandidates),
    tileRangeData,
    frontData,
    tailData,
    tileRecords,
    submittedTileCount: tileFragments.size,
    submittedFragmentCount,
    meshCount
  };
}

function writeFrontLayers(
  target: Float32Array,
  tileIndex: number,
  frontLayers: LayeredFragmentRecord[],
  layerBudget: number
): void {
  for (let layerIndex = 0; layerIndex < layerBudget; layerIndex += 1) {
    const record = frontLayers[layerIndex] ?? EMPTY_FRAGMENT;
    const offset = (tileIndex * layerBudget + layerIndex) * FLOATS_PER_FRAGMENT;
    writeFragment(target, offset, record);
  }
}

function writeFragment(
  target: Float32Array,
  offset: number,
  record: LayeredFragmentRecord
): void {
  target[offset + 0] = record.depth;
  target[offset + 1] = record.alpha;
  target[offset + 2] = record.transmittance;
  target[offset + 3] = record.roughness;
  target[offset + 4] = record.premultipliedColor[0];
  target[offset + 5] = record.premultipliedColor[1];
  target[offset + 6] = record.premultipliedColor[2];
  target[offset + 7] = record.featureFlags;
}

function appendFragment(target: number[], record: LayeredFragmentRecord): void {
  target.push(
    record.depth,
    record.alpha,
    record.transmittance,
    record.roughness,
    record.premultipliedColor[0],
    record.premultipliedColor[1],
    record.premultipliedColor[2],
    record.featureFlags
  );
}

function getRepresentativeMaterial(material: Material | Material[]): MeshPhysicalMaterial | null {
  const list = Array.isArray(material) ? material : [material];
  return list.find((entry): entry is MeshPhysicalMaterial => entry instanceof MeshPhysicalMaterial) ?? null;
}

export function createMaterialFragmentRecord(
  material: MeshPhysicalMaterial,
  depth: number,
  coverage: number
): LayeredFragmentRecord {
  const normalizedCoverage = clamp01(coverage);
  const transmission = clamp01(material.transmission);
  const f0 = transmission > 0 ? computeDielectricF0(material.ior) : 0;
  const alpha =
    transmission > 0
      ? clamp01(
          Math.max(0.025, f0 + material.clearcoat * 0.04 + material.roughness * 0.035) *
            normalizedCoverage
        )
      : clamp01(material.opacity * normalizedCoverage);
  const baseColor = material.color.clone();

  if (transmission > 0 && Number.isFinite(material.attenuationDistance) && material.attenuationDistance > 0) {
    baseColor.multiply(material.attenuationColor);
  }

  return createLayeredFragmentRecord({
    depth,
    color: [baseColor.r, baseColor.g, baseColor.b],
    alpha,
    transmittance:
      transmission > 0
        ? clamp01(Math.max(0.05, transmission * (1 - material.roughness * 0.25)))
        : clamp01(1 - alpha),
    roughness: clamp01(material.roughness),
    ior: material.ior,
    thickness: material.thickness,
    transmission: transmission > 0,
    clearcoat: material.clearcoat > 0
  });
}

export function collectMeshTileFragments(
  mesh: Mesh,
  material: MeshPhysicalMaterial,
  camera: PerspectiveCamera,
  layout: SovereignLayeredStorageMemoryLayout
): Map<number, LayeredFragmentRecord[]> {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  if (!position || position.count < 3) {
    return new Map();
  }

  const index = geometry.getIndex();
  const tileAccumulators = new Map<number, TileCoverageAccumulator>();
  const localA = new Vector3();
  const localB = new Vector3();
  const localC = new Vector3();
  const worldA = new Vector3();
  const worldB = new Vector3();
  const worldC = new Vector3();
  const ndcA = new Vector3();
  const ndcB = new Vector3();
  const ndcC = new Vector3();
  const pixelA = new Vector2();
  const pixelB = new Vector2();
  const pixelC = new Vector2();
  const triangleCount = Math.floor((index ? index.count : position.count) / 3);

  for (let triangleIndex = 0; triangleIndex < triangleCount; triangleIndex += 1) {
    const vertexOffset = triangleIndex * 3;
    const ia = index ? index.getX(vertexOffset + 0) : vertexOffset + 0;
    const ib = index ? index.getX(vertexOffset + 1) : vertexOffset + 1;
    const ic = index ? index.getX(vertexOffset + 2) : vertexOffset + 2;

    if (
      !projectVertex(position, ia, mesh, camera, layout, localA, worldA, ndcA, pixelA) ||
      !projectVertex(position, ib, mesh, camera, layout, localB, worldB, ndcB, pixelB) ||
      !projectVertex(position, ic, mesh, camera, layout, localC, worldC, ndcC, pixelC)
    ) {
      continue;
    }

    const minX = clamp(
      Math.floor(Math.min(pixelA.x, pixelB.x, pixelC.x)),
      0,
      layout.width - 1
    );
    const maxX = clamp(
      Math.ceil(Math.max(pixelA.x, pixelB.x, pixelC.x)),
      0,
      layout.width - 1
    );
    const minY = clamp(
      Math.floor(Math.min(pixelA.y, pixelB.y, pixelC.y)),
      0,
      layout.height - 1
    );
    const maxY = clamp(
      Math.ceil(Math.max(pixelA.y, pixelB.y, pixelC.y)),
      0,
      layout.height - 1
    );

    if (minX > maxX || minY > maxY) {
      continue;
    }

    const minTileX = clamp(Math.floor(minX / layout.tileSize), 0, layout.tilesX - 1);
    const maxTileX = clamp(Math.floor(maxX / layout.tileSize), 0, layout.tilesX - 1);
    const minTileY = clamp(Math.floor(minY / layout.tileSize), 0, layout.tilesY - 1);
    const maxTileY = clamp(Math.floor(maxY / layout.tileSize), 0, layout.tilesY - 1);

    for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
      for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
        const tileSample = sampleTriangleCoverage(
          pixelA,
          pixelB,
          pixelC,
          ndcA.z,
          ndcB.z,
          ndcC.z,
          tileX * layout.tileSize,
          tileY * layout.tileSize,
          layout.tileSize
        );

        if (!tileSample) {
          continue;
        }

        const tileIndex = tileY * layout.tilesX + tileX;
        const accumulator = tileAccumulators.get(tileIndex) ?? {
          coverage: 0,
          depthSum: 0,
          sampleCount: 0,
          minDepth: 1,
          maxDepth: 0
        };
        accumulator.coverage = clamp01(accumulator.coverage + tileSample.coverage);
        accumulator.depthSum += tileSample.depthSum;
        accumulator.sampleCount += tileSample.sampleCount;
        accumulator.minDepth = Math.min(accumulator.minDepth, tileSample.minDepth);
        accumulator.maxDepth = Math.max(accumulator.maxDepth, tileSample.maxDepth);
        tileAccumulators.set(tileIndex, accumulator);
      }
    }
  }

  const fragments = new Map<number, LayeredFragmentRecord[]>();
  for (const [tileIndex, accumulator] of tileAccumulators) {
    if (accumulator.coverage <= 0.001) {
      continue;
    }

    fragments.set(tileIndex, createTileFragmentSlices(material, accumulator));
  }

  return fragments;
}

function projectVertex(
  position: { getX(index: number): number; getY(index: number): number; getZ(index: number): number },
  vertexIndex: number,
  mesh: Mesh,
  camera: PerspectiveCamera,
  layout: SovereignLayeredStorageMemoryLayout,
  localTarget: Vector3,
  worldTarget: Vector3,
  ndcTarget: Vector3,
  pixelTarget: Vector2
): boolean {
  localTarget.set(
    position.getX(vertexIndex),
    position.getY(vertexIndex),
    position.getZ(vertexIndex)
  );
  worldTarget.copy(localTarget).applyMatrix4(mesh.matrixWorld);
  ndcTarget.copy(worldTarget).project(camera);

  if (
    !Number.isFinite(ndcTarget.x) ||
    !Number.isFinite(ndcTarget.y) ||
    !Number.isFinite(ndcTarget.z)
  ) {
    return false;
  }

  if (ndcTarget.z < -1.25 || ndcTarget.z > 1.25) {
    return false;
  }

  ndcToPixel(ndcTarget, layout.width, layout.height, pixelTarget);
  return true;
}

function sampleTriangleCoverage(
  a: Vector2,
  b: Vector2,
  c: Vector2,
  depthA: number,
  depthB: number,
  depthC: number,
  tileMinX: number,
  tileMinY: number,
  tileSize: number
): TileCoverageSample | null {
  let hitCount = 0;
  let depthSum = 0;
  let minDepth = 1;
  let maxDepth = 0;

  for (const [offsetX, offsetY] of TILE_SAMPLE_OFFSETS) {
    const sampleX = tileMinX + offsetX * tileSize;
    const sampleY = tileMinY + offsetY * tileSize;
    const barycentric = barycentricCoordinates(sampleX, sampleY, a, b, c);
    if (!barycentric) {
      continue;
    }

    hitCount += 1;
    const depth = clamp01(
      ((barycentric[0] * depthA + barycentric[1] * depthB + barycentric[2] * depthC) + 1) *
        0.5
    );
    depthSum += depth;
    minDepth = Math.min(minDepth, depth);
    maxDepth = Math.max(maxDepth, depth);
  }

  if (hitCount === 0) {
    return null;
  }

  return {
    coverage: hitCount / TILE_SAMPLE_OFFSETS.length,
    depth: depthSum / hitCount,
    depthSum,
    sampleCount: hitCount,
    minDepth,
    maxDepth
  };
}

export function createTileFragmentSlices(
  material: MeshPhysicalMaterial,
  accumulator: TileCoverageAccumulator
): LayeredFragmentRecord[] {
  const averageDepth =
    accumulator.sampleCount > 0 ? accumulator.depthSum / accumulator.sampleCount : accumulator.minDepth;
  const depthSpread = Math.max(0, accumulator.maxDepth - accumulator.minDepth);
  const isTransmission = material.transmission > 0;

  if (
    !isTransmission ||
    depthSpread < TRANSMISSION_SLICE_DEPTH_SPREAD ||
    accumulator.coverage < 0.12
  ) {
    return [createMaterialFragmentRecord(material, averageDepth, accumulator.coverage)];
  }

  const frontCoverage = clamp01(accumulator.coverage * 0.58);
  const rearCoverage = clamp01(accumulator.coverage * 0.42);

  return [
    createMaterialFragmentRecord(material, accumulator.minDepth, frontCoverage),
    createMaterialFragmentRecord(material, accumulator.maxDepth, rearCoverage)
  ];
}

function barycentricCoordinates(
  x: number,
  y: number,
  a: Vector2,
  b: Vector2,
  c: Vector2
): [number, number, number] | null {
  const denominator =
    (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);

  if (Math.abs(denominator) < 1e-6) {
    return null;
  }

  const w0 = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / denominator;
  const w1 = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / denominator;
  const w2 = 1 - w0 - w1;
  const epsilon = 1e-4;

  if (w0 < -epsilon || w1 < -epsilon || w2 < -epsilon) {
    return null;
  }

  return [w0, w1, w2];
}

function ndcToPixel(ndc: Vector3, width: number, height: number, target: Vector2): Vector2 {
  target.set((ndc.x * 0.5 + 0.5) * width, (1 - (ndc.y * 0.5 + 0.5)) * height);
  return target;
}

function computeDielectricF0(ior: number): number {
  const safeIor = Math.max(1.0001, ior);
  const ratio = (safeIor - 1) / (safeIor + 1);
  return clamp01(ratio * ratio);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}
