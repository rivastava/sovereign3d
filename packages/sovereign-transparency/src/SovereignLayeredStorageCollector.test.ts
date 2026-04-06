import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, PerspectiveCamera, Scene, SphereGeometry } from 'three';
import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';
import { FEATURE_TRANSMISSION } from './layering/fragmentRecord';
import {
  collectSovereignLayeredStorageSubmission,
  createTileFragmentSlices
} from './SovereignLayeredStorageCollector';
import { SovereignLayeredStorageRuntime } from './SovereignLayeredStorageRuntime';

describe('SovereignLayeredStorageCollector', () => {
  it('bins supported meshes into tiles and favors transmission-heavy layers in the front set', () => {
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);
    const layout = runtime.createMemoryLayout(256, 256);
    const scene = new Scene();

    const nearSurface = new Mesh(
      new SphereGeometry(0.55, 16, 16),
      new MeshPhysicalMaterial({
        color: '#ff8ba7',
        transparent: true,
        opacity: 0.42,
        roughness: 0.2
      })
    );
    nearSurface.position.set(0, 0, 0.2);

    const farGlass = new Mesh(
      new SphereGeometry(0.55, 16, 16),
      new MeshPhysicalMaterial({
        color: '#bfefff',
        transmission: 0.98,
        roughness: 0.04,
        thickness: 0.3
      })
    );
    farGlass.position.set(0, 0, -0.1);

    scene.add(nearSurface, farGlass);

    const camera = new PerspectiveCamera(55, 1, 0.01, 20);
    camera.position.set(0, 0, 4);
    camera.lookAt(0, 0, 0);

    const submission = collectSovereignLayeredStorageSubmission(
      scene,
      camera,
      layout,
      SOVEREIGN_LAYERED_V1_CHAMPION
    );

    expect(submission.meshCount).toBe(2);
    expect(submission.submittedTileCount).toBeGreaterThan(0);
    expect(submission.submittedFragmentCount).toBeGreaterThan(0);

    const overlappingTile = submission.tileRecords.find((record) => record.rawFragmentCount >= 2);
    expect(overlappingTile).toBeDefined();
    expect(overlappingTile!.frontLayers[0]!.featureFlags & FEATURE_TRANSMISSION).toBe(
      FEATURE_TRANSMISSION
    );
  });

  it('splits transmissive tile coverage into front and rear slices when depth spread is high', () => {
    const slices = createTileFragmentSlices(
      new MeshPhysicalMaterial({
        color: '#bfefff',
        transmission: 0.98,
        roughness: 0.03,
        thickness: 0.45
      }),
      {
        coverage: 0.72,
        depthSum: 1.22,
        sampleCount: 2,
        minDepth: 0.31,
        maxDepth: 0.79
      }
    );

    expect(slices).toHaveLength(2);
    expect(slices[0]!.depth).toBeLessThan(slices[1]!.depth);
    expect(slices[0]!.featureFlags & FEATURE_TRANSMISSION).toBe(FEATURE_TRANSMISSION);
    expect(slices[1]!.featureFlags & FEATURE_TRANSMISSION).toBe(FEATURE_TRANSMISSION);
  });
});
