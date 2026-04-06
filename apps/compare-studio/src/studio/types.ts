import type { Object3D } from 'three';
import type {
  SovereignLayeredDebugView,
  TransparencyCapabilityReport,
  TransparencySceneAnalysis
} from '@sovereign3d/sovereign-transparency';
import type { AvailableRenderMode } from './renderModes';

export type AnyRenderMode = AvailableRenderMode;

export interface SceneStats {
  meshCount: number;
  materialCount: number;
  transparentMaterialCount: number;
  doubleSidedTransparentCount: number;
}

export interface LoadedSceneAsset {
  root: Object3D;
  label: string;
  dispose?: () => void;
}

export interface RuntimeStats {
  geometries: number;
  textures: number;
  programs: number;
  frame: number;
}

export interface ModeAvailability {
  ready: boolean;
  fallbackMode: AvailableRenderMode;
  reason: string | null;
}

export interface SovereignLayeredUiState {
  capabilityReport: TransparencyCapabilityReport;
  sceneAnalysis: TransparencySceneAnalysis;
  debugView: SovereignLayeredDebugView;
}
