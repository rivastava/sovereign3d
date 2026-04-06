import type { Mesh, Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';

export type TransparencyMode = 'standard' | 'weighted-oit' | 'sovereign-layered';

export type SovereignLayeredTailMode =
  | 'merge-farthest'
  | 'weighted-collapse'
  | 'drop-farthest';

export type SovereignLayeredRetentionMode =
  | 'depth-only'
  | 'transmission-priority'
  | 'surface-priority';

export type SovereignLayeredTransmissionMode =
  | 'screen-refraction'
  | 'attenuated-mix';

export type SovereignLayeredDebugView =
  | 'final'
  | 'layer-count'
  | 'unsupported-mask'
  | 'top-k-occupancy'
  | 'tail-residual'
  | 'refraction-surrogate';

export type SovereignLayeredExperimentPresetId =
  | 'lab-glass-atrium-v1'
  | 'lab-glass-refraction-v1'
  | 'lab-card-hybrid-v1'
  | 'lab-regime-split-v1'
  | 'lab-champion-v1'
  | 'balanced-v1'
  | 'refine-v2'
  | 'weakspot-v2';

export interface SovereignLayeredOptions {
  layerBudget: number;
  tileSize: number;
  tailMode: SovereignLayeredTailMode;
  transmissionMode: SovereignLayeredTransmissionMode;
  debugView: SovereignLayeredDebugView;
}

export interface SovereignLayeredChampionConfig {
  layerBudget: number;
  tileSize: number;
  retentionMode: SovereignLayeredRetentionMode;
  tailMode: SovereignLayeredTailMode;
  transmissionMode: SovereignLayeredTransmissionMode;
  transmissionGain: number;
  roughnessGain: number;
  tailGain: number;
  surfaceAlphaGain: number;
  surfaceColorGain: number;
}

export interface SovereignLayeredExperimentPreset {
  id: SovereignLayeredExperimentPresetId;
  label: string;
  description: string;
  objective: string;
  champion: SovereignLayeredChampionConfig;
}

export interface TransparencyEngineOptions {
  sovereignLayered?: Partial<SovereignLayeredOptions>;
}

export interface TransparencyRenderContext {
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
}

export interface TransparencyCapabilityReport {
  webgpuSupported: boolean;
  requiredFeaturesAvailable: boolean;
  previewRuntimeActive: boolean;
  fallbackMode: TransparencyMode;
  unsupportedMaterialReasons: string[];
}

export interface SovereignLayeredRuntimeReport {
  path: 'webgl-preview' | 'webgpu-storage-runtime';
  activePresetId: SovereignLayeredExperimentPresetId;
  activePresetLabel: string;
  champion: SovereignLayeredChampionConfig;
  activeOptions: SovereignLayeredOptions;
  effectiveTailMode: SovereignLayeredTailMode;
  storageRenderActive: boolean;
  storageComputeReady: boolean;
  storageRuntimeReady: boolean;
  storageShaderModuleCount: number;
  storagePipelineCount: number;
  storageBufferCount: number;
  allocatedStorageBytes: number;
  storageError: string | null;
  estimatedMemoryLayout: SovereignLayeredStorageMemoryLayout | null;
}

export interface SovereignLayeredStorageKernelSources {
  insertWGSL: string;
  resolveWGSL: string;
}

export interface SovereignLayeredStorageMemoryLayout {
  width: number;
  height: number;
  tilesX: number;
  tilesY: number;
  tileSize: number;
  layerBudget: number;
  fragmentStrideBytes: number;
  tileRangeStrideBytes: number;
  candidateBudgetPerTile: number;
  bytesPerTile: number;
  estimatedBytes: number;
}

export interface TransparencySceneAnalysis {
  transparentMeshCount: number;
  supportedTransparentMeshCount: number;
  unsupportedTransparentMeshCount: number;
  transmissionMeshCount: number;
  unsupportedMaterialReasons: string[];
  supportedMaterialFamilies: string[];
  estimatedFrontLayerOccupancy: number;
  estimatedTailMeshCount: number;
}

export interface TransparentMeshSupportEntry {
  mesh: Mesh;
  supported: boolean;
  reasons: string[];
  materialFamily: string;
}

export interface LayeredFragmentRecord {
  depth: number;
  premultipliedColor: [number, number, number];
  alpha: number;
  transmittance: number;
  roughness: number;
  iorBucket: number;
  thicknessBucket: number;
  featureFlags: number;
}

export interface LayeredResolveResult {
  frontLayers: LayeredFragmentRecord[];
  tail: LayeredFragmentRecord[];
  color: [number, number, number];
  alpha: number;
  transmittance: number;
}

export interface TransparencyMethod {
  readonly id: Exclude<TransparencyMode, 'standard'>;
  readonly label: string;
  readonly description: string;
  setSize(width: number, height: number, pixelRatio: number): void;
  render(context: TransparencyRenderContext): boolean;
  dispose(): void;
}

export interface SovereignLayeredMethodContract extends TransparencyMethod {
  refreshCapabilities(): Promise<TransparencyCapabilityReport>;
  getCapabilityReport(): TransparencyCapabilityReport;
  getOptions(): SovereignLayeredOptions;
  getRuntimeReport(): SovereignLayeredRuntimeReport;
  setExperimentPreset(presetId: SovereignLayeredExperimentPresetId): void;
  getExperimentPreset(): SovereignLayeredExperimentPresetId;
  setDebugView(debugView: SovereignLayeredDebugView): void;
  getDebugView(): SovereignLayeredDebugView;
  analyzeScene(root: Object3D | null): TransparencySceneAnalysis;
}
