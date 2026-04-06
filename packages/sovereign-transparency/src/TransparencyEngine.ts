import type { Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { DEFAULT_SOVEREIGN_LAYERED_OPTIONS } from './defaults';
import { SovereignLayeredMethod } from './SovereignLayeredMethod';
import { WeightedBlendedOITMethod } from './WeightedBlendedOITMethod';
import type {
  SovereignLayeredDebugView,
  SovereignLayeredExperimentPresetId,
  SovereignLayeredOptions,
  TransparencyCapabilityReport,
  TransparencyEngineOptions,
  TransparencyMode,
  SovereignLayeredRuntimeReport,
  TransparencySceneAnalysis
} from './types';

export class TransparencyEngine {
  private readonly renderer: WebGLRenderer;
  private readonly weightedBlendedOit = new WeightedBlendedOITMethod();
  private readonly sovereignLayered: SovereignLayeredMethod;
  private mode: TransparencyMode = 'standard';

  constructor(renderer: WebGLRenderer, options: TransparencyEngineOptions = {}) {
    this.renderer = renderer;
    this.sovereignLayered = new SovereignLayeredMethod(options.sovereignLayered);
  }

  async initialize(): Promise<TransparencyCapabilityReport> {
    return this.sovereignLayered.refreshCapabilities();
  }

  getCapabilityReport(): TransparencyCapabilityReport {
    return this.sovereignLayered.getCapabilityReport();
  }

  getSovereignLayeredOptions(): SovereignLayeredOptions {
    return this.sovereignLayered.getOptions();
  }

  getSovereignLayeredRuntimeReport(): SovereignLayeredRuntimeReport {
    return this.sovereignLayered.getRuntimeReport();
  }

  setSovereignLayeredExperimentPreset(
    presetId: SovereignLayeredExperimentPresetId
  ): void {
    this.sovereignLayered.setExperimentPreset(presetId);
  }

  getSovereignLayeredExperimentPreset(): SovereignLayeredExperimentPresetId {
    return this.sovereignLayered.getExperimentPreset();
  }

  setMode(mode: TransparencyMode): void {
    this.mode = mode;
  }

  getMode(): TransparencyMode {
    return this.mode;
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.weightedBlendedOit.setSize(width, height, pixelRatio);
    this.sovereignLayered.setSize(width, height, pixelRatio);
  }

  render(scene: Scene, camera: PerspectiveCamera): boolean {
    switch (this.mode) {
      case 'standard':
        return false;
      case 'weighted-oit':
        return this.weightedBlendedOit.render({
          renderer: this.renderer,
          scene,
          camera
        });
      case 'sovereign-layered':
        return this.sovereignLayered.render({
          renderer: this.renderer,
          scene,
          camera
        });
    }
  }

  analyzeScene(root: Object3D | null): TransparencySceneAnalysis {
    return this.sovereignLayered.analyzeScene(root);
  }

  setSovereignLayeredDebugView(debugView: SovereignLayeredDebugView): void {
    this.sovereignLayered.setDebugView(debugView);
  }

  getSovereignLayeredDebugView(): SovereignLayeredDebugView {
    return this.sovereignLayered.getDebugView();
  }

  getDefaultSovereignLayeredOptions(): SovereignLayeredOptions {
    return {
      ...DEFAULT_SOVEREIGN_LAYERED_OPTIONS
    };
  }

  dispose(): void {
    this.weightedBlendedOit.dispose();
    this.sovereignLayered.dispose();
  }
}
