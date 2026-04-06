import { describe, expect, it } from 'vitest';
import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';
import { generateSovereignLayeredStorageKernelSources } from './SovereignLayeredStorageShaders';

describe('generateSovereignLayeredStorageKernelSources', () => {
  it('embeds the champion constants into both WGSL kernels', () => {
    const kernels = generateSovereignLayeredStorageKernelSources(
      SOVEREIGN_LAYERED_V1_CHAMPION
    );

    expect(kernels.insertWGSL).toContain('const SLT_LAYER_BUDGET: u32 = 2u;');
    expect(kernels.insertWGSL).toContain('const SLT_TILE_SIZE: u32 = 6u;');
    expect(kernels.insertWGSL).toContain('const SLT_RETENTION_MODE: u32 = 1u;');
    expect(kernels.insertWGSL).toContain('const SLT_SURFACE_COLOR_GAIN: f32 = 1.600000;');
    expect(kernels.insertWGSL).toContain('var<storage, read> rawCandidates');
    expect(kernels.insertWGSL).toContain('var<storage, read> tileRanges');
    expect(kernels.insertWGSL).toContain('@compute @workgroup_size(1, 1, 1)');
    expect(kernels.resolveWGSL).toContain('const SLT_TRANSMISSION_MODE: u32 = 1u;');
    expect(kernels.resolveWGSL).toContain('texture_storage_2d<rgba8unorm, write>');
  });
});
