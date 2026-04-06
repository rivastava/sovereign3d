import {
  AmbientLight,
  Color,
  DoubleSide,
  GridHelper,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  PMREMGenerator,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  type Side,
  WebGLRenderer
} from 'three';
import {
  createTransparencyEngine,
  type SovereignLayeredDebugView,
  type SovereignLayeredExperimentPresetId,
  type TransparencyCapabilityReport,
  type SovereignLayeredRuntimeReport,
  type TransparencySceneAnalysis
} from '@sovereign3d/sovereign-transparency';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AvailableRenderMode } from './renderModes';
import type { ModeAvailability, RuntimeStats, SceneStats } from './types';

interface MaterialSnapshot {
  transparent: boolean;
  alphaHash: boolean;
  alphaToCoverage: boolean;
  forceSinglePass: boolean;
  depthWrite: boolean;
  side: Side;
}

export class RendererController {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly renderer: WebGLRenderer;
  readonly controls: OrbitControls;

  private readonly originalMaterials = new WeakMap<Material, MaterialSnapshot>();
  private readonly transparencyEngine;
  private transparencyInitPromise: Promise<TransparencyCapabilityReport> | null = null;

  constructor(container: HTMLElement) {
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(new Color('#0a0d14'));
    container.append(this.renderer.domElement);

    this.transparencyEngine = createTransparencyEngine(this.renderer);

    this.camera = new PerspectiveCamera(55, 1, 0.01, 200);
    this.camera.position.set(4.5, 2.8, 6.5);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 1, 0);
  }

  initializeEnvironment(): void {
    const pmremGenerator = new PMREMGenerator(this.renderer);
    const envMap = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envMap;
    this.scene.background = new Color('#0a0d14');
    pmremGenerator.dispose();

    const grid = new GridHelper(20, 20, 0x415372, 0x202838);
    grid.position.y = -1.5;
    this.scene.add(grid);

    const ambient = new AmbientLight('#ffffff', 0.45);
    this.scene.add(ambient);
  }

  initializeTransparency(): Promise<TransparencyCapabilityReport> {
    if (!this.transparencyInitPromise) {
      this.transparencyInitPromise = this.transparencyEngine.initialize();
    }

    return this.transparencyInitPromise;
  }

  getTransparencyCapabilityReport(): TransparencyCapabilityReport {
    return this.transparencyEngine.getCapabilityReport();
  }

  getTransparencySceneAnalysis(root: Object3D | null): TransparencySceneAnalysis {
    return this.transparencyEngine.analyzeScene(root);
  }

  getSovereignLayeredRuntimeReport(): SovereignLayeredRuntimeReport {
    return this.transparencyEngine.getSovereignLayeredRuntimeReport();
  }

  setSovereignLayeredExperimentPreset(
    presetId: SovereignLayeredExperimentPresetId
  ): void {
    this.transparencyEngine.setSovereignLayeredExperimentPreset(presetId);
  }

  getSovereignLayeredExperimentPreset(): SovereignLayeredExperimentPresetId {
    return this.transparencyEngine.getSovereignLayeredExperimentPreset();
  }

  setSovereignLayeredDebugView(debugView: SovereignLayeredDebugView): void {
    this.transparencyEngine.setSovereignLayeredDebugView(debugView);
  }

  getSovereignLayeredDebugView(): SovereignLayeredDebugView {
    return this.transparencyEngine.getSovereignLayeredDebugView();
  }

  getModeAvailability(mode: AvailableRenderMode): ModeAvailability {
    if (mode !== 'sovereign-layered') {
      return {
        ready: true,
        fallbackMode: 'standard',
        reason: null
      };
    }

    return {
      ready: true,
      fallbackMode: 'standard',
      reason: null
    };
  }

  setSize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.transparencyEngine.setSize(width, height, this.renderer.getPixelRatio());
  }

  render(): void {
    this.controls.update();
    const handled = this.transparencyEngine.render(this.scene, this.camera);
    if (handled) {
      return;
    }

    this.renderer.render(this.scene, this.camera);
  }

  collectRuntimeStats(): RuntimeStats {
    return {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      programs: this.renderer.info.programs?.length ?? 0,
      frame: this.renderer.info.render.frame
    };
  }

  collectSceneStats(root: Object3D): SceneStats {
    let meshCount = 0;
    let materialCount = 0;
    let transparentMaterialCount = 0;
    let doubleSidedTransparentCount = 0;

    root.traverse((object: Object3D) => {
      if (!(object instanceof Mesh)) {
        return;
      }

      meshCount += 1;
      for (const material of toMaterialList(object.material)) {
        materialCount += 1;
        if (material.transparent || material.opacity < 1) {
          transparentMaterialCount += 1;
          if (material.side === DoubleSide) {
            doubleSidedTransparentCount += 1;
          }
        }
      }
    });

    return {
      meshCount,
      materialCount,
      transparentMaterialCount,
      doubleSidedTransparentCount
    };
  }

  applyRenderMode(root: Object3D, mode: AvailableRenderMode): void {
    const effectiveMode =
      mode === 'sovereign-layered' && !this.getModeAvailability(mode).ready
        ? 'standard'
        : mode;

    this.transparencyEngine.setMode(mapTransparencyMode(effectiveMode));

    root.traverse((object: Object3D) => {
      if (!(object instanceof Mesh)) {
        return;
      }

      for (const material of toMaterialList(object.material)) {
        this.captureMaterial(material);
        this.restoreMaterial(material);

        if (!isTransparencyCandidate(material)) {
          continue;
        }

        switch (effectiveMode) {
          case 'standard':
          case 'sovereign-layered':
            break;
          case 'alpha-hash':
            material.alphaHash = true;
            material.transparent = false;
            material.depthWrite = true;
            break;
          case 'alpha-to-coverage':
            material.alphaToCoverage = true;
            material.transparent = false;
            material.depthWrite = true;
            break;
          case 'single-pass-transparency':
            material.transparent = true;
            material.forceSinglePass = true;
            material.depthWrite = false;
            break;
          case 'weighted-oit':
            material.transparent = isTransparencyCandidate(material);
            material.depthWrite = !isTransparencyCandidate(material);
            break;
        }

        material.needsUpdate = true;
      }
    });
  }

  dispose(): void {
    this.transparencyEngine.dispose();
  }

  private captureMaterial(material: Material): void {
    if (this.originalMaterials.has(material)) {
      return;
    }

    this.originalMaterials.set(material, {
      transparent: material.transparent,
      alphaHash: material.alphaHash,
      alphaToCoverage: material.alphaToCoverage,
      forceSinglePass: material.forceSinglePass,
      depthWrite: material.depthWrite,
      side: material.side
    });
  }

  private restoreMaterial(material: Material): void {
    const snapshot = this.originalMaterials.get(material);
    if (!snapshot) {
      return;
    }

    material.transparent = snapshot.transparent;
    material.alphaHash = snapshot.alphaHash;
    material.alphaToCoverage = snapshot.alphaToCoverage;
    material.forceSinglePass = snapshot.forceSinglePass;
    material.depthWrite = snapshot.depthWrite;
    material.side = snapshot.side;
  }
}

function toMaterialList(material: Material | Material[]): Material[] {
  return Array.isArray(material) ? material : [material];
}

function isTransparencyCandidate(material: Material): boolean {
  if (material instanceof MeshPhysicalMaterial) {
    return material.transparent || material.opacity < 1 || material.transmission > 0;
  }

  return material.transparent || material.opacity < 1;
}

function mapTransparencyMode(mode: AvailableRenderMode): 'standard' | 'weighted-oit' | 'sovereign-layered' {
  if (mode === 'weighted-oit') {
    return 'weighted-oit';
  }

  if (mode === 'sovereign-layered') {
    return 'sovereign-layered';
  }

  return 'standard';
}
