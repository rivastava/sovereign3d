import type {
  SovereignLayeredOptions,
  TransparencyCapabilityReport
} from './types';
import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';

export const DEFAULT_SOVEREIGN_LAYERED_OPTIONS: SovereignLayeredOptions = {
  layerBudget: SOVEREIGN_LAYERED_V1_CHAMPION.layerBudget,
  tileSize: SOVEREIGN_LAYERED_V1_CHAMPION.tileSize,
  tailMode: SOVEREIGN_LAYERED_V1_CHAMPION.tailMode,
  transmissionMode: SOVEREIGN_LAYERED_V1_CHAMPION.transmissionMode,
  debugView: 'final'
};

export const DEFAULT_CAPABILITY_REPORT: TransparencyCapabilityReport = {
  webgpuSupported: false,
  requiredFeaturesAvailable: false,
  previewRuntimeActive: true,
  fallbackMode: 'standard',
  unsupportedMaterialReasons: [
    'Sovereign Layered preview is active on the current renderer while the storage-backed WebGPU path is still in progress.'
  ]
};
