import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Scene } from 'three';
import { getBenchmarkSceneById } from '../../sovereign-visual-bench/src/scenes/benchmarkScenes';
import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';
import { collectSovereignLayeredStorageSubmission } from './SovereignLayeredStorageCollector';
import { SovereignLayeredStorageRuntime } from './SovereignLayeredStorageRuntime';

describe('SovereignLayered benchmark collection', () => {
  it('collects non-empty storage tiles for the mixed-transmission benchmark and app camera', () => {
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);
    const layout = runtime.createMemoryLayout(1280, 720);
    const scene = new Scene();
    const root = getBenchmarkSceneById('mixed-transmission').createRoot();
    scene.add(root);

    const camera = new PerspectiveCamera(55, 1280 / 720, 0.01, 200);
    camera.position.set(4.5, 2.8, 6.5);
    camera.lookAt(0, 1, 0);
    camera.updateProjectionMatrix();
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    const submission = collectSovereignLayeredStorageSubmission(
      scene,
      camera,
      layout,
      SOVEREIGN_LAYERED_V1_CHAMPION
    );

    expect(submission.meshCount).toBeGreaterThan(0);
    expect(submission.submittedTileCount).toBeGreaterThan(0);
    expect(submission.tileRecords.length).toBeGreaterThan(0);
    expect(submission.frontData.some((value) => value !== 0)).toBe(true);
  });
});
