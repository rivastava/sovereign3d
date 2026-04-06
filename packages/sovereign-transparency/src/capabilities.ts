import { DEFAULT_CAPABILITY_REPORT } from './defaults';
import type { TransparencyCapabilityReport } from './types';

interface MinimalAdapterLike {
  features?: {
    has(feature: string): boolean;
  };
}

export interface CapabilityProbe {
  hasWebGpu(): boolean;
  requestAdapter(): Promise<MinimalAdapterLike | null>;
}

const REQUIRED_FEATURES: string[] = [];

export async function probeTransparencyCapabilities(
  probe: CapabilityProbe = createBrowserProbe()
): Promise<TransparencyCapabilityReport> {
  if (!probe.hasWebGpu()) {
    return {
      ...DEFAULT_CAPABILITY_REPORT
    };
  }

  const adapter = await probe.requestAdapter();
  if (!adapter) {
    return {
      webgpuSupported: true,
      requiredFeaturesAvailable: false,
      previewRuntimeActive: true,
      fallbackMode: 'standard',
      unsupportedMaterialReasons: [
        'A WebGPU adapter could not be created in this browser. Sovereign Layered preview will stay on the current renderer.'
      ]
    };
  }

  const requiredFeaturesAvailable = REQUIRED_FEATURES.every((feature) =>
    adapter.features?.has(feature) ?? false
  );

  return {
    webgpuSupported: true,
    requiredFeaturesAvailable,
    previewRuntimeActive: true,
    fallbackMode: 'standard',
    unsupportedMaterialReasons: requiredFeaturesAvailable
      ? ['Sovereign Layered preview is active, and the browser also exposes a usable WebGPU adapter for future runtime upgrades.']
      : ['Sovereign Layered preview is active, but the browser is missing the features required for the storage-backed WebGPU runtime.']
  };
}

function createBrowserProbe(): CapabilityProbe {
  return {
    hasWebGpu(): boolean {
      return typeof navigator !== 'undefined' && 'gpu' in navigator;
    },
    async requestAdapter(): Promise<MinimalAdapterLike | null> {
      if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
        return null;
      }

      return navigator.gpu.requestAdapter();
    }
  };
}
