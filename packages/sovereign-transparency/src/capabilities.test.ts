import { describe, expect, it } from 'vitest';
import { probeTransparencyCapabilities, type CapabilityProbe } from './capabilities';

describe('probeTransparencyCapabilities', () => {
  it('falls back to standard when WebGPU is unavailable', async () => {
    const probe: CapabilityProbe = {
      hasWebGpu: () => false,
      requestAdapter: async () => null
    };

    const report = await probeTransparencyCapabilities(probe);
    expect(report.webgpuSupported).toBe(false);
    expect(report.requiredFeaturesAvailable).toBe(false);
    expect(report.previewRuntimeActive).toBe(true);
    expect(report.fallbackMode).toBe('standard');
  });

  it('reports preview availability when an adapter exists', async () => {
    const probe: CapabilityProbe = {
      hasWebGpu: () => true,
      requestAdapter: async () => ({
        features: {
          has: () => true
        }
      })
    };

    const report = await probeTransparencyCapabilities(probe);
    expect(report.webgpuSupported).toBe(true);
    expect(report.requiredFeaturesAvailable).toBe(true);
    expect(report.previewRuntimeActive).toBe(true);
    expect(report.unsupportedMaterialReasons[0]).toContain('preview');
  });
});
