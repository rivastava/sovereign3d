import {
  Color,
  ClampToEdgeWrapping,
  CustomBlending,
  DataTexture,
  HalfFloatType,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  NearestFilter,
  NoBlending,
  NormalBlending,
  Object3D,
  OrthographicCamera,
  PlaneGeometry,
  PerspectiveCamera,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  OneFactor,
  AddEquation,
  UnsignedByteType,
  BackSide,
  FrontSide,
  type Side
} from 'three';
import { DEFAULT_CAPABILITY_REPORT, DEFAULT_SOVEREIGN_LAYERED_OPTIONS } from './defaults';
import {
  analyzeTransparencyScene,
  collectTransparentMeshSupport
} from './classification';
import { probeTransparencyCapabilities } from './capabilities';
import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';
import {
  DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID,
  SOVEREIGN_LAYERED_EXPERIMENT_PRESETS
} from './layering/experimentPresets';
import { mergeLayers, selectTopKFragments } from './layering/topK';
import { captureSovereignLayeredStorageSubmission } from './SovereignLayeredFragmentCapture';
import {
  collectMeshTileFragments,
  collectSovereignLayeredStorageSubmission,
  type SovereignLayeredStorageSubmission
} from './SovereignLayeredStorageCollector';
import { SovereignLayeredStorageRuntime } from './SovereignLayeredStorageRuntime';
import type {
  LayeredFragmentRecord,
  SovereignLayeredChampionConfig,
  SovereignLayeredDebugView,
  SovereignLayeredExperimentPresetId,
  SovereignLayeredMethodContract,
  SovereignLayeredOptions,
  TransparencyCapabilityReport,
  TransparencyRenderContext,
  SovereignLayeredRuntimeReport,
  SovereignLayeredStorageMemoryLayout,
  TransparentMeshSupportEntry,
  TransparencySceneAnalysis
} from './types';

interface MaterialSnapshot {
  colorWrite: boolean;
  transparent: boolean;
  depthWrite: boolean;
  side: Side;
}

interface LayerPassMaterials {
  front: Material;
  tail: Material;
  storageCoverage: Material;
  unsupportedMask: Material;
}

interface TransparentMeshState {
  mesh: Mesh;
  originalMaterial: Material | Material[];
}

interface LayerRenderUniformValues {
  layerCount: number;
  debugView: number;
  tailGain: number;
  transmissionGain: number;
  roughnessGain: number;
  surfaceAlphaGain: number;
  surfaceColorGain: number;
  useStorageBridge: number;
}

interface StablePreviewRegimeConfig {
  mode: 'shell-default' | 'card-majority';
  cardMethod: 'opacity-sort' | 'alpha-hash';
  cardMeshes: Set<Mesh>;
  cardOpacityGain: number;
  cardColorGain: number;
  cardRetentionBoost: number;
  frontLayerBudget: number;
  tailAlphaGain: number;
  cardCoverageFloor: number;
}

interface StablePreviewMaterialSnapshot {
  opacity: number;
  color: Color | null;
  alphaHash: boolean;
  alphaToCoverage: boolean;
  transparent: boolean;
  depthWrite: boolean;
  forceSinglePass: boolean;
  side: Side;
  roughness?: number;
  transmission?: number;
  thickness?: number;
  ior?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  attenuationDistance?: number;
  attenuationColor?: Color | null;
}

const MAX_LAYER_TARGETS = 4;
const FRONT_LAYER_DEPTHS = [0.18, 0.38, 0.62, 0.82];
const MAX_PREVIEW_PRIMITIVE_ORDER_MESHES = 12;
const MAX_PREVIEW_PRIMITIVE_ORDER_TRIANGLES = 120000;
const MAX_STABLE_SPLIT_GLASS_REPLAY_MESHES = 10;
const ENABLE_STABLE_SPLIT_GLASS_REPLAY = false;
const MAX_STABLE_REFRACTION_PREVIEW_MESHES = 10;

export class SovereignLayeredMethod implements SovereignLayeredMethodContract {
  readonly id = 'sovereign-layered' as const;
  readonly label = 'Sovereign Layered';
  readonly description =
    'Top-K layered transparency for glass-heavy scenes. The current public runtime uses a stable harness-informed layered preview while the storage-backed WebGPU path is still being built.';

  private readonly options: SovereignLayeredOptions;
  private champion: SovereignLayeredChampionConfig = {
    ...SOVEREIGN_LAYERED_V1_CHAMPION
  };
  private activePresetId: SovereignLayeredExperimentPresetId =
    DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID;
  private capabilityReport: TransparencyCapabilityReport = {
    ...DEFAULT_CAPABILITY_REPORT
  };
  private debugView: SovereignLayeredDebugView;
  private readonly opaqueTarget = this.createRenderTarget();
  private readonly tailTarget = this.createRenderTarget();
  private readonly storageReferenceTarget = this.createRenderTarget();
  private readonly unsupportedMaskTarget = this.createRenderTarget();
  private readonly layerTargets = Array.from({ length: MAX_LAYER_TARGETS }, () =>
    this.createRenderTarget()
  );
  private readonly fullscreenScene = new Scene();
  private readonly fullscreenCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly compositeMaterial = new ShaderMaterial({
    name: 'SovereignLayeredComposite',
    uniforms: {
      tOpaque: { value: null },
      tTail: { value: null },
      tUnsupportedMask: { value: null },
      tLayer0: { value: null },
      tLayer1: { value: null },
      tLayer2: { value: null },
      tLayer3: { value: null },
      tStorageBridge: { value: null },
      tStorageMeta: { value: null },
      tStorageTail: { value: null },
      tStorageReference: { value: null },
      uLayerCount: { value: 0 },
      uDebugView: { value: 0 },
      uTailGain: { value: SOVEREIGN_LAYERED_V1_CHAMPION.tailGain },
      uTransmissionGain: { value: SOVEREIGN_LAYERED_V1_CHAMPION.transmissionGain },
      uRoughnessGain: { value: SOVEREIGN_LAYERED_V1_CHAMPION.roughnessGain },
      uSurfaceAlphaGain: { value: SOVEREIGN_LAYERED_V1_CHAMPION.surfaceAlphaGain },
      uSurfaceColorGain: { value: SOVEREIGN_LAYERED_V1_CHAMPION.surfaceColorGain },
      uStorageGrid: { value: new Vector2(1, 1) },
      uUseStorageBridge: { value: 0 },
      uStorageBridgeFullRes: { value: 0 }
    },
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;

      uniform sampler2D tOpaque;
      uniform sampler2D tTail;
      uniform sampler2D tUnsupportedMask;
      uniform sampler2D tLayer0;
      uniform sampler2D tLayer1;
      uniform sampler2D tLayer2;
      uniform sampler2D tLayer3;
      uniform sampler2D tStorageBridge;
      uniform sampler2D tStorageMeta;
      uniform sampler2D tStorageTail;
      uniform sampler2D tStorageReference;
      uniform float uLayerCount;
      uniform float uDebugView;
      uniform float uTailGain;
      uniform float uTransmissionGain;
      uniform float uRoughnessGain;
      uniform float uSurfaceAlphaGain;
      uniform float uSurfaceColorGain;
      uniform vec2 uStorageGrid;
      uniform float uUseStorageBridge;
      uniform float uStorageBridgeFullRes;

      vec3 compositeLayer(vec4 layerSample, vec3 background, float layerIndex) {
        float roughnessLift = 1.0 - clamp(layerIndex * 0.12 * uRoughnessGain, 0.0, 0.35);
        float alpha = clamp(layerSample.a * roughnessLift * uSurfaceAlphaGain, 0.0, 1.0);
        float transmission = clamp(1.0 - alpha * uTransmissionGain, 0.0, 1.0);
        return layerSample.rgb * uSurfaceColorGain + background * transmission;
      }

      vec4 sampleStorageTile(sampler2D inputTexture) {
        vec2 safeGrid = max(uStorageGrid, vec2(1.0));
        vec2 tiledUv = (floor(vUv * safeGrid) + vec2(0.5)) / safeGrid;
        return texture2D(inputTexture, tiledUv);
      }

      void main() {
        vec4 opaqueSample = texture2D(tOpaque, vUv);
        vec4 tailSample = texture2D(tTail, vUv);
        vec4 unsupportedMask = texture2D(tUnsupportedMask, vUv);
        vec4 layer0 = texture2D(tLayer0, vUv);
        vec4 layer1 = texture2D(tLayer1, vUv);
        vec4 layer2 = texture2D(tLayer2, vUv);
        vec4 layer3 = texture2D(tLayer3, vUv);
        vec4 storageBridge = uStorageBridgeFullRes > 0.5
          ? texture2D(tStorageBridge, vUv)
          : sampleStorageTile(tStorageBridge);
        vec4 storageMeta = sampleStorageTile(tStorageMeta);
        vec4 storageTail = sampleStorageTile(tStorageTail);
        vec4 storageReference = texture2D(tStorageReference, vUv);
        vec4 storageCoverage = tailSample;

        vec3 compositeColor = opaqueSample.rgb;

        if (uUseStorageBridge > 0.5) {
          float coverageAlpha = clamp(storageCoverage.a, 0.0, 1.0);
          float bridgeAlpha = clamp(storageBridge.a, 0.0, 1.0);
          float referenceAlpha = clamp(storageReference.a, 0.0, 1.0);
          float shapedAlpha = clamp(bridgeAlpha * max(coverageAlpha, 0.0), 0.0, 1.0);
          vec3 shapedBridgeColor = bridgeAlpha > 0.0001
            ? storageBridge.rgb * (shapedAlpha / bridgeAlpha)
            : vec3(0.0);
          float layerRatio = clamp(storageMeta.r, 0.0, 1.0);
          float occupancyRatio = clamp(storageMeta.g, 0.0, 1.0);
          float tailRatio = clamp(storageMeta.b, 0.0, 1.0);
          float orderStrength = clamp(
            bridgeAlpha * 0.45 +
            layerRatio * 0.75 +
            occupancyRatio * 0.35 +
            tailRatio * 0.25,
            0.0,
            1.0
          );
          float finalAlpha = clamp(
            mix(referenceAlpha, max(referenceAlpha, shapedAlpha), orderStrength * 0.85),
            0.0,
            1.0
          );
          vec3 storageTint = mix(vec3(1.0), clamp(shapedBridgeColor + vec3(0.08), 0.0, 1.2), 0.18 * orderStrength);
          vec3 transparentColor =
            storageReference.rgb *
            mix(1.0, 0.86 + 0.14 * bridgeAlpha, orderStrength) *
            storageTint;

          if (uDebugView < 0.5) {
            gl_FragColor = vec4(transparentColor + opaqueSample.rgb * (1.0 - finalAlpha), 1.0);
          } else if (uDebugView < 1.5) {
            float layerRatio = clamp(storageMeta.r, 0.0, 1.0);
            gl_FragColor = vec4(mix(vec3(0.08, 0.12, 0.2), vec3(0.65, 0.85, 1.0), layerRatio), 1.0);
          } else if (uDebugView < 2.5) {
            gl_FragColor = vec4(max(unsupportedMask.rgb, vec3(0.0)), 1.0);
          } else if (uDebugView < 3.5) {
            gl_FragColor = vec4(vec3(clamp(storageMeta.g, 0.0, 1.0)), 1.0);
          } else if (uDebugView < 4.5) {
            gl_FragColor = vec4(storageTail.rgb, 1.0);
          } else {
            gl_FragColor = vec4(storageCoverage.rgb, 1.0);
          }
        } else {
          if (uLayerCount > 0.5) compositeColor = compositeLayer(layer0, compositeColor, 0.0);
          if (uLayerCount > 1.5) compositeColor = compositeLayer(layer1, compositeColor, 1.0);
          if (uLayerCount > 2.5) compositeColor = compositeLayer(layer2, compositeColor, 2.0);
          if (uLayerCount > 3.5) compositeColor = compositeLayer(layer3, compositeColor, 3.0);

          float tailAlpha = clamp(tailSample.a * uTailGain, 0.0, 1.0);
          compositeColor = tailSample.rgb + compositeColor * (1.0 - tailAlpha);

          if (uDebugView < 0.5) {
            gl_FragColor = vec4(compositeColor, 1.0);
          } else if (uDebugView < 1.5) {
            float occupancy = clamp(uLayerCount / 4.0, 0.0, 1.0);
            gl_FragColor = vec4(mix(vec3(0.08, 0.12, 0.2), vec3(0.65, 0.85, 1.0), occupancy), 1.0);
          } else if (uDebugView < 2.5) {
            gl_FragColor = vec4(max(unsupportedMask.rgb, vec3(0.0)), 1.0);
          } else if (uDebugView < 3.5) {
            float topKAlpha = clamp(layer0.a + layer1.a + layer2.a + layer3.a, 0.0, 1.0);
            gl_FragColor = vec4(vec3(topKAlpha), 1.0);
          } else if (uDebugView < 4.5) {
            gl_FragColor = vec4(tailSample.rgb, 1.0);
          } else {
            gl_FragColor = vec4(mix(opaqueSample.rgb, layer0.rgb + opaqueSample.rgb * (1.0 - layer0.a), 0.85), 1.0);
          }
        }

        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
    toneMapped: true
  });
  private readonly materialSnapshots = new WeakMap<Material, MaterialSnapshot>();
  private passMaterialCache = new WeakMap<Material, LayerPassMaterials>();
  private readonly workingVector = new Vector3();
  private readonly storageRuntime = new SovereignLayeredStorageRuntime(this.champion);
  private activePreviewRegimeMode: StablePreviewRegimeConfig['mode'] = 'shell-default';
  private storageBridgeTexture: DataTexture | null = null;
  private storageMetaTexture: DataTexture | null = null;
  private storageTailTexture: DataTexture | null = null;
  private estimatedMemoryLayout: SovereignLayeredStorageMemoryLayout | null = null;
  private storageBridgeIsFullResolution = false;
  private stableRefractionMaterialCache = new WeakMap<Material, Material>();
  private readonly stableRefractionMaterials = new Set<Material>();
  private readonly stableRefractionViewport = new Vector2(1, 1);

  constructor(options: Partial<SovereignLayeredOptions> = {}) {
    this.options = {
      ...DEFAULT_SOVEREIGN_LAYERED_OPTIONS,
      ...options
    };
    this.debugView = this.options.debugView;
    this.applyChampion(this.champion);

    const fullscreenQuad = new Mesh(new PlaneGeometry(2, 2), this.compositeMaterial);
    this.fullscreenScene.add(fullscreenQuad);
  }

  async refreshCapabilities(): Promise<TransparencyCapabilityReport> {
    this.capabilityReport = await probeTransparencyCapabilities();
    if (this.capabilityReport.webgpuSupported) {
      await this.storageRuntime.bootstrap();
    }
    return this.capabilityReport;
  }

  getCapabilityReport(): TransparencyCapabilityReport {
    return this.capabilityReport;
  }

  getOptions(): SovereignLayeredOptions {
    return { ...this.options, debugView: this.debugView };
  }

  getRuntimeReport(): SovereignLayeredRuntimeReport {
    const report = this.storageRuntime.getRuntimeReport(this.estimatedMemoryLayout);
    const storageBridgeActive = this.canUseStorageBridge() && this.debugView !== 'final';
    const activePreset = SOVEREIGN_LAYERED_EXPERIMENT_PRESETS[this.activePresetId];
    return {
      ...report,
      activePresetId: this.activePresetId,
      activePresetLabel: activePreset.label,
      effectiveTailMode: storageBridgeActive
        ? report.champion.tailMode
        : getPreviewEffectiveTailMode(this.options.tailMode),
      activeOptions: this.getOptions(),
      storageRenderActive: storageBridgeActive
    };
  }

  setExperimentPreset(presetId: SovereignLayeredExperimentPresetId): void {
    const preset = SOVEREIGN_LAYERED_EXPERIMENT_PRESETS[presetId];
    if (!preset) {
      return;
    }

    this.activePresetId = presetId;
    this.applyChampion(preset.champion);
  }

  getExperimentPreset(): SovereignLayeredExperimentPresetId {
    return this.activePresetId;
  }

  setDebugView(debugView: SovereignLayeredDebugView): void {
    this.debugView = debugView;
  }

  getDebugView(): SovereignLayeredDebugView {
    return this.debugView;
  }

  analyzeScene(root: Object3D | null): TransparencySceneAnalysis {
    return analyzeTransparencyScene(root, this.getOptions());
  }

  private applyChampion(champion: SovereignLayeredChampionConfig): void {
    this.champion = { ...champion };
    this.options.layerBudget = champion.layerBudget;
    this.options.tileSize = champion.tileSize;
    this.options.tailMode = champion.tailMode;
    this.options.transmissionMode = champion.transmissionMode;
    this.passMaterialCache = new WeakMap();
    this.disposeStableRefractionPreviewMaterials();
    this.storageRuntime.setChampion(this.champion);
    this.storageBridgeTexture?.dispose();
    this.storageMetaTexture?.dispose();
    this.storageTailTexture?.dispose();
    this.storageBridgeTexture = null;
    this.storageMetaTexture = null;
    this.storageTailTexture = null;
    this.storageBridgeIsFullResolution = false;

    this.compositeMaterial.uniforms.uTailGain.value = this.champion.tailGain;
    this.compositeMaterial.uniforms.uTransmissionGain.value = this.champion.transmissionGain;
    this.compositeMaterial.uniforms.uRoughnessGain.value = this.champion.roughnessGain;
    this.compositeMaterial.uniforms.uSurfaceAlphaGain.value = this.champion.surfaceAlphaGain;
    this.compositeMaterial.uniforms.uSurfaceColorGain.value = this.champion.surfaceColorGain;

    if (this.estimatedMemoryLayout) {
      this.estimatedMemoryLayout = this.storageRuntime.createMemoryLayout(
        this.estimatedMemoryLayout.width,
        this.estimatedMemoryLayout.height
      );
      this.storageRuntime.prepareResources(this.estimatedMemoryLayout);
    }
  }

  setSize(_width: number, _height: number, _pixelRatio: number): void {
    const targetWidth = Math.max(1, Math.round(_width * _pixelRatio));
    const targetHeight = Math.max(1, Math.round(_height * _pixelRatio));
    this.estimatedMemoryLayout = this.storageRuntime.createMemoryLayout(
      targetWidth,
      targetHeight
    );
    this.storageRuntime.prepareResources(this.estimatedMemoryLayout);

    this.opaqueTarget.setSize(targetWidth, targetHeight);
    this.tailTarget.setSize(targetWidth, targetHeight);
    this.storageReferenceTarget.setSize(targetWidth, targetHeight);
    this.unsupportedMaskTarget.setSize(targetWidth, targetHeight);
    for (const target of this.layerTargets) {
      target.setSize(targetWidth, targetHeight);
    }
  }

  render(context: TransparencyRenderContext): boolean {
    const supportEntries = collectTransparentMeshSupport(context.scene);
    const supportedMeshes = supportEntries
      .filter((entry) => entry.supported)
      .map((entry) => entry.mesh);
    if (supportedMeshes.length === 0) {
      return false;
    }

    const unsupportedMeshes = supportEntries
      .filter((entry) => !entry.supported)
      .map((entry) => entry.mesh);
    const supportedVisibility = supportedMeshes.map((mesh) => mesh.visible);
    const unsupportedVisibility = unsupportedMeshes.map((mesh) => mesh.visible);
    const opaqueMeshes = collectOpaqueMeshes(context.scene, supportEntries);
    const regimeConfig = getStablePreviewRegimeConfig(this.activePresetId, supportedMeshes);
    const sortedMeshes = orderSupportedMeshesForSovereignPreview(
      supportedMeshes,
      context.camera,
      this.estimatedMemoryLayout,
      this.workingVector,
      this.champion,
      regimeConfig
    );
    if (this.activePreviewRegimeMode !== regimeConfig.mode) {
      this.activePreviewRegimeMode = regimeConfig.mode;
      this.passMaterialCache = new WeakMap();
    }
    const storageBridgeActive = this.canUseStorageBridge() && this.debugView !== 'final';
    const layerCount = storageBridgeActive
      ? Math.min(
          Math.max(1, this.options.layerBudget),
          MAX_LAYER_TARGETS,
          supportedMeshes.length
        )
      : regimeConfig.mode === 'card-majority'
        ? Math.min(
            Math.max(1, regimeConfig.frontLayerBudget),
            MAX_LAYER_TARGETS,
            supportedMeshes.length
          )
        : Math.min(MAX_LAYER_TARGETS, supportedMeshes.length);
    const frontMeshes = sortedMeshes.slice(0, layerCount);
    const tailMeshes = sortedMeshes.slice(layerCount);
    const frontStates = frontMeshes.map((mesh) => ({
      mesh,
      originalMaterial: mesh.material
    }));
    const tailStates = tailMeshes.map((mesh) => ({
      mesh,
      originalMaterial: mesh.material
    }));
    const supportedStates = sortedMeshes.map((mesh) => ({
      mesh,
      originalMaterial: mesh.material
    }));
    const unsupportedStates = unsupportedMeshes.map((mesh) => ({
      mesh,
      originalMaterial: mesh.material
    }));
    const renderer = context.renderer;
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousClearAlpha = renderer.getClearAlpha();
    const previousClearColor = renderer.getClearColor(new Color());
    const previousBackground = context.scene.background;
    const storageOverlayFinal = storageBridgeActive && this.debugView === 'final';
    const stableVisibleFinal =
      !storageBridgeActive &&
      this.debugView === 'final' &&
      regimeConfig.mode !== 'card-majority';

    try {
      renderer.autoClear = true;
      if (stableVisibleFinal) {
        this.renderStableVisiblePreview(
          context,
          sortedMeshes,
          regimeConfig
        );
        return true;
      }

      this.renderOpaquePass(context, supportedMeshes);
      this.renderUnsupportedMaskPass(
        context,
        opaqueMeshes,
        supportedMeshes,
        unsupportedStates
      );

      if (storageBridgeActive && this.estimatedMemoryLayout) {
        context.scene.updateMatrixWorld(true);
        context.camera.updateMatrixWorld();

        const submission =
          captureSovereignLayeredStorageSubmission(
            context.renderer,
            context.scene,
            context.camera,
            this.estimatedMemoryLayout,
            this.champion,
            supportEntries
          ) ??
          collectSovereignLayeredStorageSubmission(
            context.scene,
            context.camera,
            this.estimatedMemoryLayout,
            this.champion
          );
        this.storageRuntime.submitSubmission(submission);
        this.storageRuntime.runComputeFrame();
        this.updateStorageBridgeTextures(submission, this.estimatedMemoryLayout);
        this.renderStorageReferencePass(
          context,
          opaqueMeshes,
          unsupportedMeshes
        );
        this.renderStorageCoveragePass(
          context,
          opaqueMeshes,
          unsupportedMeshes,
          supportedStates
        );
      } else {
        this.renderFrontLayers(
          context,
          opaqueMeshes,
          unsupportedMeshes,
          supportedMeshes,
          frontStates
        );
        this.renderTailPass(
          context,
          opaqueMeshes,
          unsupportedMeshes,
          supportedMeshes,
          tailStates
        );
      }

      if (storageOverlayFinal) {
        this.renderOpaqueSceneToScreen(context, supportedMeshes);
      } else {
        context.scene.background = null;
        renderer.setRenderTarget(null);
        renderer.setClearColor(previousClearColor, previousClearAlpha);
        renderer.clear(true, true, true);
      }

      this.bindCompositeUniforms({
        layerCount: frontStates.length,
        debugView: getDebugViewIndex(this.debugView),
        tailGain:
          regimeConfig.mode === 'card-majority'
            ? regimeConfig.tailAlphaGain
            : this.champion.tailGain,
        transmissionGain: this.champion.transmissionGain,
        roughnessGain:
          regimeConfig.mode === 'card-majority'
            ? 0.2
            : this.champion.roughnessGain,
        surfaceAlphaGain: this.champion.surfaceAlphaGain,
        surfaceColorGain:
          regimeConfig.mode === 'card-majority'
            ? this.champion.surfaceColorGain * regimeConfig.cardColorGain
            : this.champion.surfaceColorGain,
        useStorageBridge: storageBridgeActive ? 1 : 0
      });
      this.compositeMaterial.transparent = storageOverlayFinal;
      this.compositeMaterial.blending = storageOverlayFinal ? NormalBlending : NoBlending;
      renderer.render(this.fullscreenScene, this.fullscreenCamera);
    } finally {
      restoreMeshMaterials(frontStates);
      restoreMeshMaterials(tailStates);
      restoreMeshMaterials(unsupportedStates);
      restoreOpaqueMaterialSnapshots(opaqueMeshes, this.materialSnapshots);
      context.scene.background = previousBackground;
      renderer.setRenderTarget(previousTarget);
      renderer.autoClear = previousAutoClear;
      renderer.setClearColor(previousClearColor, previousClearAlpha);
      restoreMeshVisibility(supportedMeshes, supportedVisibility);
      restoreMeshVisibility(unsupportedMeshes, unsupportedVisibility);
    }

    return true;
  }

  dispose(): void {
    this.opaqueTarget.dispose();
    this.tailTarget.dispose();
    this.storageReferenceTarget.dispose();
    this.unsupportedMaskTarget.dispose();
    for (const target of this.layerTargets) {
      target.dispose();
    }
    this.compositeMaterial.dispose();
    this.storageBridgeTexture?.dispose();
    this.storageMetaTexture?.dispose();
    this.storageTailTexture?.dispose();
    this.disposeStableRefractionPreviewMaterials();
    this.storageRuntime.dispose();
    this.fullscreenScene.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
      }
    });
  }

  private bindCompositeUniforms(values: LayerRenderUniformValues): void {
    this.compositeMaterial.uniforms.tOpaque.value = this.opaqueTarget.texture;
    this.compositeMaterial.uniforms.tTail.value = this.tailTarget.texture;
    this.compositeMaterial.uniforms.tUnsupportedMask.value = this.unsupportedMaskTarget.texture;
    this.compositeMaterial.uniforms.tLayer0.value = this.layerTargets[0].texture;
    this.compositeMaterial.uniforms.tLayer1.value = this.layerTargets[1].texture;
    this.compositeMaterial.uniforms.tLayer2.value = this.layerTargets[2].texture;
    this.compositeMaterial.uniforms.tLayer3.value = this.layerTargets[3].texture;
    this.compositeMaterial.uniforms.tStorageBridge.value = this.storageBridgeTexture;
    this.compositeMaterial.uniforms.tStorageMeta.value = this.storageMetaTexture;
    this.compositeMaterial.uniforms.tStorageTail.value = this.storageTailTexture;
    this.compositeMaterial.uniforms.tStorageReference.value = this.storageReferenceTarget.texture;
    this.compositeMaterial.uniforms.uLayerCount.value = values.layerCount;
    this.compositeMaterial.uniforms.uDebugView.value = values.debugView;
    this.compositeMaterial.uniforms.uTailGain.value = values.tailGain;
    this.compositeMaterial.uniforms.uTransmissionGain.value = values.transmissionGain;
    this.compositeMaterial.uniforms.uRoughnessGain.value = values.roughnessGain;
    this.compositeMaterial.uniforms.uSurfaceAlphaGain.value = values.surfaceAlphaGain;
    this.compositeMaterial.uniforms.uSurfaceColorGain.value = values.surfaceColorGain;
    this.compositeMaterial.uniforms.uStorageGrid.value.set(
      this.estimatedMemoryLayout?.tilesX ?? 1,
      this.estimatedMemoryLayout?.tilesY ?? 1
    );
    this.compositeMaterial.uniforms.uUseStorageBridge.value = values.useStorageBridge;
    this.compositeMaterial.uniforms.uStorageBridgeFullRes.value = this.storageBridgeIsFullResolution
      ? 1
      : 0;
  }

  private canUseStorageBridge(): boolean {
    const report = this.storageRuntime.getRuntimeReport(this.estimatedMemoryLayout);
    return report.storageRuntimeReady && report.storageComputeReady && this.estimatedMemoryLayout !== null;
  }

  private updateStorageBridgeTextures(
    submission: SovereignLayeredStorageSubmission,
    layout: SovereignLayeredStorageMemoryLayout
  ): void {
    const resolvedOutput = this.storageRuntime.getLatestResolvedOutput();
    const useResolvedOutput =
      resolvedOutput !== null &&
      resolvedOutput.width === layout.width &&
      resolvedOutput.height === layout.height;
    const bridgeTexture = this.ensureStorageTexture(
      'bridge',
      useResolvedOutput ? layout.width : layout.tilesX,
      useResolvedOutput ? layout.height : layout.tilesY
    );
    const metaTexture = this.ensureStorageTexture('meta', layout.tilesX, layout.tilesY);
    const tailTexture = this.ensureStorageTexture('tail', layout.tilesX, layout.tilesY);

    const bridgeData = bridgeTexture.image.data as Uint8Array;
    const metaData = metaTexture.image.data as Uint8Array;
    const tailData = tailTexture.image.data as Uint8Array;
    bridgeData.fill(0);
    metaData.fill(0);
    tailData.fill(0);

    if (useResolvedOutput && resolvedOutput) {
      bridgeData.set(resolvedOutput.data);
      this.storageBridgeIsFullResolution = true;
    } else {
      for (const record of buildStorageBridgeRecords(submission, this.champion)) {
        const resolved = resolveStorageTile(
          record.frontLayers,
          record.tailLayer,
          this.champion
        );
        const baseIndex = record.tileIndex * 4;
        writeBridgeTexel(bridgeData, baseIndex, resolved.color, resolved.alpha);
        writeBridgeTexel(
          metaData,
          baseIndex,
          [
            record.frontLayers.length / Math.max(1, this.champion.layerBudget),
            record.rawFragmentCount /
              Math.max(1, this.champion.layerBudget + 2),
            record.tailLayer.alpha
          ],
          1
        );
        writeBridgeTexel(tailData, baseIndex, resolved.tailColor, resolved.tailAlpha);
      }
      this.storageBridgeIsFullResolution = false;
    }

    if (useResolvedOutput) {
      for (const record of buildStorageBridgeRecords(submission, this.champion)) {
        const resolved = resolveStorageTile(
          record.frontLayers,
          record.tailLayer,
          this.champion
        );
        const baseIndex = record.tileIndex * 4;
        writeBridgeTexel(
          metaData,
          baseIndex,
          [
            record.frontLayers.length / Math.max(1, this.champion.layerBudget),
            record.rawFragmentCount /
              Math.max(1, this.champion.layerBudget + 2),
            record.tailLayer.alpha
          ],
          1
        );
        writeBridgeTexel(tailData, baseIndex, resolved.tailColor, resolved.tailAlpha);
      }
    }

    bridgeTexture.needsUpdate = true;
    metaTexture.needsUpdate = true;
    tailTexture.needsUpdate = true;
  }

  private ensureStorageTexture(
    kind: 'bridge' | 'meta' | 'tail',
    width: number,
    height: number
  ): DataTexture {
    const current =
      kind === 'bridge'
        ? this.storageBridgeTexture
        : kind === 'meta'
          ? this.storageMetaTexture
          : this.storageTailTexture;

    if (current && current.image.width === width && current.image.height === height) {
      return current;
    }

    current?.dispose();
    const texture = new DataTexture(
      new Uint8Array(width * height * 4),
      width,
      height,
      RGBAFormat,
      UnsignedByteType
    );
    texture.magFilter = NearestFilter;
    texture.minFilter = NearestFilter;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.generateMipmaps = false;
    texture.flipY = false;
    texture.needsUpdate = true;

    if (kind === 'bridge') {
      this.storageBridgeTexture = texture;
    } else if (kind === 'meta') {
      this.storageMetaTexture = texture;
    } else {
      this.storageTailTexture = texture;
    }

    return texture;
  }

  private renderOpaquePass(
    context: TransparencyRenderContext,
    supportedMeshes: Mesh[]
  ): void {
    const previousVisibility = hideMeshes(supportedMeshes);
    const renderer = context.renderer;

    renderer.setRenderTarget(this.opaqueTarget);
    renderer.setClearColor(new Color('#0a0d14'), 1);
    renderer.clear(true, true, true);
    renderer.render(context.scene, context.camera);

    restoreMeshVisibility(supportedMeshes, previousVisibility);
  }

  private renderOpaqueSceneToScreen(
    context: TransparencyRenderContext,
    supportedMeshes: Mesh[]
  ): void {
    const previousVisibility = hideMeshes(supportedMeshes);
    const renderer = context.renderer;

    renderer.setRenderTarget(null);
    renderer.clear(true, true, true);
    renderer.render(context.scene, context.camera);

    restoreMeshVisibility(supportedMeshes, previousVisibility);
  }

  private renderStableVisiblePreview(
    context: TransparencyRenderContext,
    sortedSupportedMeshes: Mesh[],
    regimeConfig: StablePreviewRegimeConfig
  ): void {
    const renderer = context.renderer;
    const previousOrders = sortedSupportedMeshes.map((mesh) => mesh.renderOrder);
    const previousSortObjects = renderer.sortObjects;
    const previousAutoClear = renderer.autoClear;
    const refractionStates: TransparentMeshState[] = [];
    const materialSnapshots = snapshotStablePreviewMaterials(
      sortedSupportedMeshes,
      regimeConfig,
      this.champion
    );
    const splitGlassMeshes =
      regimeConfig.mode === 'shell-default'
        ? sortedSupportedMeshes.filter(isStablePreviewSplitGlassMesh)
        : [];
    const replaySplitGlassMeshes = shouldUseStableSplitGlassReplay(splitGlassMeshes);
    const useRefractionPreview = this.shouldUseStableGlassRefractionPreview(
      regimeConfig,
      sortedSupportedMeshes
    );

    try {
      renderer.sortObjects = true;
      renderer.autoClear = true;

      if (useRefractionPreview) {
        this.renderOpaquePass(context, sortedSupportedMeshes);
        this.stableRefractionViewport.set(
          Math.max(1, this.opaqueTarget.width),
          Math.max(1, this.opaqueTarget.height)
        );
        this.applyStableRefractionPreviewMaterials(sortedSupportedMeshes, refractionStates);
      }

      renderer.setRenderTarget(null);
      renderer.clear(true, true, true);

      const backToFront = [...sortedSupportedMeshes].reverse();
      backToFront.forEach((mesh, index) => {
        mesh.renderOrder = 1000 + index;
      });

      renderer.render(context.scene, context.camera);

      if (replaySplitGlassMeshes.length > 0) {
        this.renderStableSplitGlassPasses(
          context,
          sortedSupportedMeshes,
          replaySplitGlassMeshes,
          materialSnapshots
        );
      }
    } finally {
      restoreMeshMaterials(refractionStates);
      restoreStablePreviewMaterials(materialSnapshots);
      sortedSupportedMeshes.forEach((mesh, index) => {
        mesh.renderOrder = previousOrders[index] ?? 0;
      });
      renderer.sortObjects = previousSortObjects;
      renderer.autoClear = previousAutoClear;
    }
  }

  private shouldUseStableGlassRefractionPreview(
    regimeConfig: StablePreviewRegimeConfig,
    meshes: Mesh[]
  ): boolean {
    return (
      this.activePresetId === 'lab-glass-refraction-v1' &&
      regimeConfig.mode === 'shell-default' &&
      meshes.length <= MAX_STABLE_REFRACTION_PREVIEW_MESHES
    );
  }

  private applyStableRefractionPreviewMaterials(
    meshes: Mesh[],
    refractionStates: TransparentMeshState[]
  ): void {
    for (const mesh of meshes) {
      const mapped = mapMaterials(mesh.material, (material) =>
        this.getStableRefractionPreviewMaterial(material)
      );

      if (mapped !== mesh.material) {
        refractionStates.push({
          mesh,
          originalMaterial: mesh.material
        });
        mesh.material = mapped;
      }
    }
  }

  private getStableRefractionPreviewMaterial(material: Material): Material {
    if (!(material instanceof MeshPhysicalMaterial) || (material.transmission ?? 0) <= 0.05) {
      return material;
    }

    const existing = this.stableRefractionMaterialCache.get(material);
    if (existing instanceof MeshPhysicalMaterial) {
      this.syncStableRefractionPreviewMaterial(existing, material);
      return existing;
    }

    const pass = material.clone();
    pass.name = `${material.name || material.type}_SovereignStableGlassRefraction`;
    pass.onBeforeCompile = (shader) => {
      const uniforms = {
        tSovereignOpaque: { value: this.opaqueTarget.texture },
        uSovereignViewport: { value: this.stableRefractionViewport },
        uSovereignIor: { value: pass.ior },
        uSovereignTransmission: { value: pass.transmission },
        uSovereignThickness: { value: pass.thickness },
        uSovereignRoughness: { value: pass.roughness }
      };

      pass.userData.sovereignRefractionUniforms = uniforms;
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
          vec2 sovereignUv = clamp(
            gl_FragCoord.xy / uSovereignViewport,
            vec2(0.001),
            vec2(0.999)
          );
          vec3 sovereignViewDir = normalize(vViewPosition);
          vec3 sovereignNormal = normalize(normal);
          float sovereignEta = 1.0 / max(uSovereignIor, 1.001);
          vec3 sovereignRefracted = refract(-sovereignViewDir, sovereignNormal, sovereignEta);
          float sovereignOffsetScale =
            (0.016 + uSovereignThickness * 0.012) *
            (0.82 + uSovereignTransmission * 0.35);
          float sovereignRoughSpread = uSovereignRoughness * 0.018;
          vec2 sovereignOffset =
            sovereignRefracted.xy * sovereignOffsetScale /
            max(abs(sovereignRefracted.z), 0.28);
          vec2 sovereignUvA = clamp(
            sovereignUv + sovereignOffset,
            vec2(0.001),
            vec2(0.999)
          );
          vec2 sovereignUvB = clamp(
            sovereignUv + sovereignOffset * 0.55 + vec2(sovereignRoughSpread, -sovereignRoughSpread),
            vec2(0.001),
            vec2(0.999)
          );
          vec3 sovereignBackgroundA = texture2D(tSovereignOpaque, sovereignUvA).rgb;
          vec3 sovereignBackgroundB = texture2D(tSovereignOpaque, sovereignUvB).rgb;
          vec3 sovereignBackground = mix(
            sovereignBackgroundA,
            sovereignBackgroundB,
            clamp(uSovereignRoughness * 1.25, 0.0, 1.0)
          );
          vec3 sovereignTintedBackground = mix(
            sovereignBackground,
            sovereignBackground * diffuseColor.rgb,
            0.22 + uSovereignThickness * 0.08
          );
          float sovereignMix = clamp(
            uSovereignTransmission * 0.72 + uSovereignThickness * 0.07,
            0.0,
            0.92
          );
          outgoingLight = mix(outgoingLight, sovereignTintedBackground, sovereignMix);
          #include <opaque_fragment>
        `
      );
    };
    pass.customProgramCacheKey = () =>
      `${material.type}:sovereign-stable-refraction:${this.activePresetId}`;

    this.syncStableRefractionPreviewMaterial(pass, material);
    this.stableRefractionMaterialCache.set(material, pass);
    this.stableRefractionMaterials.add(pass);
    return pass;
  }

  private syncStableRefractionPreviewMaterial(
    target: MeshPhysicalMaterial,
    source: MeshPhysicalMaterial
  ): void {
    target.color.copy(source.color);
    target.opacity = source.opacity;
    target.transparent = source.transparent;
    target.depthWrite = source.depthWrite;
    target.forceSinglePass = source.forceSinglePass;
    target.alphaHash = source.alphaHash;
    target.alphaToCoverage = source.alphaToCoverage;
    target.side = source.side;
    target.roughness = source.roughness;
    target.transmission = source.transmission;
    target.thickness = source.thickness;
    target.ior = source.ior;
    target.clearcoat = source.clearcoat;
    target.clearcoatRoughness = source.clearcoatRoughness;
    target.attenuationDistance = source.attenuationDistance;
    target.attenuationColor.copy(source.attenuationColor);

    const uniforms = target.userData.sovereignRefractionUniforms as
      | {
          tSovereignOpaque: { value: unknown };
          uSovereignViewport: { value: Vector2 };
          uSovereignIor: { value: number };
          uSovereignTransmission: { value: number };
          uSovereignThickness: { value: number };
          uSovereignRoughness: { value: number };
        }
      | undefined;

    if (uniforms) {
      uniforms.tSovereignOpaque.value = this.opaqueTarget.texture;
      uniforms.uSovereignViewport.value = this.stableRefractionViewport;
      uniforms.uSovereignIor.value = target.ior;
      uniforms.uSovereignTransmission.value = target.transmission;
      uniforms.uSovereignThickness.value = target.thickness;
      uniforms.uSovereignRoughness.value = target.roughness;
    }
  }

  private disposeStableRefractionPreviewMaterials(): void {
    for (const material of this.stableRefractionMaterials) {
      material.dispose();
    }

    this.stableRefractionMaterials.clear();
    this.stableRefractionMaterialCache = new WeakMap();
  }

  private renderStableSplitGlassPasses(
    context: TransparencyRenderContext,
    sortedSupportedMeshes: Mesh[],
    splitGlassMeshes: Mesh[],
    materialSnapshots: Array<{
      mesh: Mesh;
      material: Material;
      snapshot: StablePreviewMaterialSnapshot;
    }>
  ): void {
    const renderer = context.renderer;
    const allTransparentMeshes = collectSceneTransparentMeshes(context.scene);
    const previousTransparentVisibility = hideMeshes(allTransparentMeshes);
    const splitOrder = new Map<Mesh, number>(sortedSupportedMeshes.map((mesh, index) => [mesh, index]));
    const backToFront = [...splitGlassMeshes].reverse();

    try {
      renderer.autoClear = false;
      renderer.setRenderTarget(null);

      for (const pass of ['back', 'front'] as const) {
        for (const mesh of backToFront) {
          const physicalEntries = materialSnapshots.filter(
            (
              entry
            ): entry is {
              mesh: Mesh;
              material: MeshPhysicalMaterial;
              snapshot: StablePreviewMaterialSnapshot;
            } =>
              entry.mesh === mesh &&
              entry.material instanceof MeshPhysicalMaterial &&
              (entry.snapshot.transmission ?? 0) > 0.05
          );
          if (physicalEntries.length === 0) {
            continue;
          }

          mesh.visible = true;
          const orderIndex = splitOrder.get(mesh) ?? 0;
          const frontRatio = 1 - orderIndex / Math.max(1, sortedSupportedMeshes.length - 1);

          try {
            for (const entry of physicalEntries) {
              applyStableGlassInterfacePass(
                entry.material,
                entry.snapshot,
                this.champion,
                frontRatio,
                pass
              );
            }
            renderer.render(context.scene, context.camera);
          } finally {
            mesh.visible = false;
          }
        }
      }
    } finally {
      restoreMeshVisibility(allTransparentMeshes, previousTransparentVisibility);
    }
  }

  private renderUnsupportedMaskPass(
    context: TransparencyRenderContext,
    opaqueMeshes: Mesh[],
    supportedMeshes: Mesh[],
    unsupportedStates: TransparentMeshState[]
  ): void {
    const renderer = context.renderer;
    const previousSupportedVisibility = hideMeshes(supportedMeshes);

    renderer.setRenderTarget(this.unsupportedMaskTarget);
    renderer.setClearColor(new Color('#000000'), 0);
    renderer.clear(true, true, true);

    muteOpaqueColorWrites(opaqueMeshes, this.materialSnapshots);

    try {
      for (const state of unsupportedStates) {
        state.mesh.material = mapMaterials(state.originalMaterial, (material) =>
          this.getPassMaterial(material).unsupportedMask
        );
      }
      renderer.render(context.scene, context.camera);
    } finally {
      restoreOpaqueMaterialSnapshots(opaqueMeshes, this.materialSnapshots);
      restoreMeshVisibility(supportedMeshes, previousSupportedVisibility);
    }
  }

  private renderFrontLayers(
    context: TransparencyRenderContext,
    opaqueMeshes: Mesh[],
    unsupportedMeshes: Mesh[],
    supportedMeshes: Mesh[],
    frontStates: TransparentMeshState[]
  ): void {
    const renderer = context.renderer;

    for (let index = 0; index < this.layerTargets.length; index += 1) {
      renderer.setRenderTarget(this.layerTargets[index]);
      renderer.setClearColor(new Color('#000000'), 0);
      renderer.clear(true, true, true);
    }

    if (frontStates.length === 0) {
      return;
    }

    const previousSupportedVisibility = hideMeshes(supportedMeshes);
    const previousUnsupportedVisibility = hideMeshes(unsupportedMeshes);
    muteOpaqueColorWrites(opaqueMeshes, this.materialSnapshots);

    try {
      for (let index = 0; index < frontStates.length; index += 1) {
        const state = frontStates[index];
        state.mesh.visible = true;
        state.mesh.material = mapMaterials(state.originalMaterial, (material) =>
          this.getPassMaterial(material).front
        );

        renderer.setRenderTarget(this.layerTargets[index]);
        renderer.setClearColor(new Color('#000000'), 0);
        renderer.clear(true, true, true);
        renderer.render(context.scene, context.camera);

        state.mesh.visible = false;
      }
    } finally {
      restoreOpaqueMaterialSnapshots(opaqueMeshes, this.materialSnapshots);
      restoreMeshVisibility(supportedMeshes, previousSupportedVisibility);
      restoreMeshVisibility(unsupportedMeshes, previousUnsupportedVisibility);
    }
  }

  private renderTailPass(
    context: TransparencyRenderContext,
    opaqueMeshes: Mesh[],
    unsupportedMeshes: Mesh[],
    supportedMeshes: Mesh[],
    tailStates: TransparentMeshState[]
  ): void {
    const renderer = context.renderer;
    renderer.setRenderTarget(this.tailTarget);
    renderer.setClearColor(new Color('#000000'), 0);
    renderer.clear(true, true, true);

    if (tailStates.length === 0) {
      return;
    }

    const effectiveTailMode = getPreviewEffectiveTailMode(this.options.tailMode);

    const previousSupportedVisibility = hideMeshes(supportedMeshes);
    const previousUnsupportedVisibility = hideMeshes(unsupportedMeshes);
    muteOpaqueColorWrites(opaqueMeshes, this.materialSnapshots);

    try {
      const statesToRender =
        effectiveTailMode === 'merge-farthest' ? tailStates.slice(-1) : tailStates;

      for (const state of statesToRender) {
        state.mesh.visible = true;
        state.mesh.material = mapMaterials(state.originalMaterial, (material) =>
          this.getPassMaterial(material).tail
        );
      }

      renderer.render(context.scene, context.camera);
    } finally {
      restoreOpaqueMaterialSnapshots(opaqueMeshes, this.materialSnapshots);
      restoreMeshVisibility(supportedMeshes, previousSupportedVisibility);
      restoreMeshVisibility(unsupportedMeshes, previousUnsupportedVisibility);
    }
  }

  private renderStorageCoveragePass(
    context: TransparencyRenderContext,
    opaqueMeshes: Mesh[],
    unsupportedMeshes: Mesh[],
    supportedStates: TransparentMeshState[]
  ): void {
    const renderer = context.renderer;
    renderer.setRenderTarget(this.tailTarget);
    renderer.setClearColor(new Color('#000000'), 0);
    renderer.clear(true, true, true);

    if (supportedStates.length === 0) {
      return;
    }

    const supportedMeshes = supportedStates.map((state) => state.mesh);
    const previousSupportedVisibility = hideMeshes(supportedMeshes);
    const previousUnsupportedVisibility = hideMeshes(unsupportedMeshes);
    muteOpaqueColorWrites(opaqueMeshes, this.materialSnapshots);

    try {
      for (const state of supportedStates) {
        state.mesh.visible = true;
        state.mesh.material = mapMaterials(state.originalMaterial, (material) =>
          this.getPassMaterial(material).storageCoverage
        );
      }

      renderer.render(context.scene, context.camera);
    } finally {
      restoreOpaqueMaterialSnapshots(opaqueMeshes, this.materialSnapshots);
      restoreMeshVisibility(supportedMeshes, previousSupportedVisibility);
      restoreMeshVisibility(unsupportedMeshes, previousUnsupportedVisibility);
    }
  }

  private renderStorageReferencePass(
    context: TransparencyRenderContext,
    opaqueMeshes: Mesh[],
    unsupportedMeshes: Mesh[]
  ): void {
    const renderer = context.renderer;
    renderer.setRenderTarget(this.storageReferenceTarget);
    renderer.setClearColor(new Color('#000000'), 0);
    renderer.clear(true, true, true);

    const previousOpaqueVisibility = hideMeshes(opaqueMeshes);
    const previousUnsupportedVisibility = hideMeshes(unsupportedMeshes);

    try {
      renderer.render(context.scene, context.camera);
    } finally {
      restoreMeshVisibility(opaqueMeshes, previousOpaqueVisibility);
      restoreMeshVisibility(unsupportedMeshes, previousUnsupportedVisibility);
    }
  }

  private getPassMaterial(material: Material): LayerPassMaterials {
    const existing = this.passMaterialCache.get(material);
    if (existing) {
      return existing;
    }

    const front = this.createFrontPassMaterial(material);
    const tail = this.createTailPassMaterial(material);
    const storageCoverage = this.createStorageCoverageMaterial(material);
    const unsupportedMask = this.createUnsupportedMaskMaterial(material);
    const passMaterials = { front, tail, storageCoverage, unsupportedMask };
    this.passMaterialCache.set(material, passMaterials);
    return passMaterials;
  }

  private createFrontPassMaterial(material: Material): Material {
    const pass = material.clone();
    pass.name = `${material.name || material.type}_SovereignLayeredFront`;
    pass.transparent = true;
    pass.depthWrite = false;
    pass.blending = NoBlending;
    pass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        buildLayerShaderTail(
          material,
          FRONT_LAYER_DEPTHS[0],
          false,
          this.options,
          this.champion,
          this.activePreviewRegimeMode
        )
      );
    };
    pass.customProgramCacheKey = () =>
      `${material.type}:sovereign-layered-front:${this.activePresetId}:${this.activePreviewRegimeMode}`;
    return pass;
  }

  private createTailPassMaterial(material: Material): Material {
    const pass = material.clone();
    pass.name = `${material.name || material.type}_SovereignLayeredTail`;
    const previewTailMode = getPreviewEffectiveTailMode(this.options.tailMode);
    pass.transparent = true;
    pass.depthWrite = false;
    pass.blending = CustomBlending;
    pass.blendEquation = AddEquation;
    pass.blendSrc = OneFactor;
    pass.blendDst = OneFactor;
    pass.blendEquationAlpha = AddEquation;
    pass.blendSrcAlpha = OneFactor;
    pass.blendDstAlpha = OneFactor;
    pass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        buildLayerShaderTail(material, 0.9, true, {
          ...this.options,
          tailMode: previewTailMode
        }, this.champion, this.activePreviewRegimeMode)
      );
    };
    pass.customProgramCacheKey = () =>
      `${material.type}:sovereign-layered-tail:${this.activePresetId}:${this.activePreviewRegimeMode}`;
    return pass;
  }

  private createStorageCoverageMaterial(material: Material): Material {
    const pass = material.clone();
    pass.name = `${material.name || material.type}_SovereignLayeredStorageCoverage`;
    pass.transparent = true;
    pass.depthWrite = false;
    pass.blending = CustomBlending;
    pass.blendEquation = AddEquation;
    pass.blendSrc = OneFactor;
    pass.blendDst = OneFactor;
    pass.blendEquationAlpha = AddEquation;
    pass.blendSrcAlpha = OneFactor;
    pass.blendDstAlpha = OneFactor;
    pass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        buildLayerShaderTail(
          material,
          1.0,
          false,
          this.options,
          this.champion,
          this.activePreviewRegimeMode
        )
      );
    };
    pass.customProgramCacheKey = () =>
      `${material.type}:sovereign-layered-storage-coverage:${this.activePresetId}:${this.activePreviewRegimeMode}`;
    return pass;
  }

  private createUnsupportedMaskMaterial(material: Material): Material {
    const pass = material.clone();
    pass.name = `${material.name || material.type}_SovereignLayeredUnsupportedMask`;
    pass.transparent = true;
    pass.depthWrite = false;
    pass.blending = NoBlending;
    pass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        `
          float sovereignMaskAlpha = max(diffuseColor.a, 0.35);
          gl_FragColor = vec4(vec3(1.0, 0.18, 0.14) * sovereignMaskAlpha, sovereignMaskAlpha);
        `
      );
    };
    pass.customProgramCacheKey = () => `${material.type}:sovereign-layered-unsupported-mask-v1`;
    return pass;
  }

  private createRenderTarget(): WebGLRenderTarget {
    return new WebGLRenderTarget(1, 1, {
      format: RGBAFormat,
      type: HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      magFilter: NearestFilter,
      minFilter: NearestFilter
    });
  }
}

function collectOpaqueMeshes(
  root: Object3D,
  transparentSupportEntries: TransparentMeshSupportEntry[]
): Mesh[] {
  const transparentMeshes = new Set(transparentSupportEntries.map((entry) => entry.mesh));
  const opaqueMeshes: Mesh[] = [];

  root.traverse((object: Object3D) => {
    if (!(object instanceof Mesh)) {
      return;
    }

    if (!transparentMeshes.has(object)) {
      opaqueMeshes.push(object);
    }
  });

  return opaqueMeshes;
}

function estimateMeshFrontDepth(
  mesh: Mesh,
  camera: TransparencyRenderContext['camera'],
  workingVector: Vector3
): number {
  if (!mesh.geometry.boundingSphere) {
    mesh.geometry.computeBoundingSphere();
  }

  const center = mesh.geometry.boundingSphere?.center ?? workingVector.set(0, 0, 0);
  workingVector.copy(center);
  mesh.localToWorld(workingVector);
  workingVector.project(camera);
  return workingVector.z;
}

function orderSupportedMeshesForSovereignPreview(
  meshes: Mesh[],
  camera: TransparencyRenderContext['camera'],
  layout: SovereignLayeredStorageMemoryLayout | null,
  workingVector: Vector3,
  champion: SovereignLayeredChampionConfig,
  regimeConfig: StablePreviewRegimeConfig
): Mesh[] {
  const primitiveScores = computePrimitivePreviewOrderingScores(
    meshes,
    camera,
    layout,
    workingVector,
    champion,
    regimeConfig
  );
  if (!primitiveScores) {
    return [...meshes].sort((left, right) =>
      estimateSovereignMeshOrder(left, camera, workingVector, champion, regimeConfig) -
      estimateSovereignMeshOrder(right, camera, workingVector, champion, regimeConfig)
    );
  }

  return [...meshes].sort(
    (left, right) => (primitiveScores.get(left) ?? 0) - (primitiveScores.get(right) ?? 0)
  );
}

function computePrimitivePreviewOrderingScores(
  meshes: Mesh[],
  camera: TransparencyRenderContext['camera'],
  layout: SovereignLayeredStorageMemoryLayout | null,
  workingVector: Vector3,
  champion: SovereignLayeredChampionConfig,
  regimeConfig: StablePreviewRegimeConfig
): Map<Mesh, number> | null {
  if (!(camera instanceof PerspectiveCamera) || !layout) {
    return null;
  }

  if (meshes.length > MAX_PREVIEW_PRIMITIVE_ORDER_MESHES) {
    return null;
  }

  const totalTriangleCount = meshes.reduce(
    (sum, mesh) => sum + estimateMeshTriangleCount(mesh),
    0
  );
  if (totalTriangleCount > MAX_PREVIEW_PRIMITIVE_ORDER_TRIANGLES) {
    return null;
  }

  const scores = new Map<Mesh, number>();
  for (const mesh of meshes) {
    const material = getRepresentativePhysicalMaterial(mesh.material);
    if (!material) {
      scores.set(mesh, estimateMeshFrontDepth(mesh, camera, workingVector));
      continue;
    }

    const tileFragments = collectMeshTileFragments(mesh, material, camera, layout);
    let minFragmentDepth = Number.POSITIVE_INFINITY;

    for (const fragments of tileFragments.values()) {
      for (const fragment of fragments) {
        minFragmentDepth = Math.min(minFragmentDepth, fragment.depth);
      }
    }

    if (!Number.isFinite(minFragmentDepth)) {
      scores.set(
        mesh,
        estimateSovereignMeshOrder(mesh, camera, workingVector, champion, regimeConfig)
      );
      continue;
    }

    const transmissionBias =
      0.08 +
      champion.transmissionGain * 0.08 +
      Math.max(0, champion.surfaceColorGain - 1) * 0.035;
    const roughnessBias = 0.015 + champion.roughnessGain * 0.05;
    const thicknessBias = 0.01 + champion.surfaceAlphaGain * 0.0125;
    const cardBias =
      regimeConfig.mode === 'card-majority' && regimeConfig.cardMeshes.has(mesh)
        ? regimeConfig.cardRetentionBoost
        : 0;

    scores.set(
      mesh,
      minFragmentDepth -
        (material.transmission ?? 0) * transmissionBias -
        (material.roughness ?? 0) * roughnessBias -
        (material.thickness ?? 0) * thicknessBias -
        cardBias
    );
  }

  return scores;
}

function estimateMeshTriangleCount(mesh: Mesh): number {
  const geometry = mesh.geometry;
  const index = geometry.getIndex();
  if (index) {
    return Math.floor(index.count / 3);
  }

  const position = geometry.getAttribute('position');
  return position ? Math.floor(position.count / 3) : 0;
}

function estimateSovereignMeshOrder(
  mesh: Mesh,
  camera: TransparencyRenderContext['camera'],
  workingVector: Vector3,
  champion: SovereignLayeredChampionConfig,
  regimeConfig: StablePreviewRegimeConfig
): number {
  const depth = estimateMeshFrontDepth(mesh, camera, workingVector);
  const material = getRepresentativePhysicalMaterial(mesh.material);
  if (!material) {
    return depth;
  }

  const transmission = material.transmission ?? 0;
  const roughness = material.roughness ?? 0;
  const thickness = material.thickness ?? 0;
  const clearcoat = material.clearcoat ?? 0;

  const transmissionWeight =
    0.12 +
    champion.transmissionGain * 0.09 +
    Math.max(0, champion.surfaceColorGain - 1) * 0.04;
  const roughnessWeight = 0.025 + champion.roughnessGain * 0.055;
  const thicknessWeight = 0.0125 + champion.surfaceAlphaGain * 0.01;
  const clearcoatWeight = 0.01 + champion.roughnessGain * 0.01;
  const cardBias =
    regimeConfig.mode === 'card-majority' && regimeConfig.cardMeshes.has(mesh)
      ? regimeConfig.cardRetentionBoost
      : 0;

  return (
    depth -
    transmission * transmissionWeight -
    roughness * roughnessWeight -
    thickness * thicknessWeight -
    clearcoat * clearcoatWeight -
    cardBias
  );
}

function getStablePreviewRegimeConfig(
  presetId: SovereignLayeredExperimentPresetId,
  meshes: Mesh[]
): StablePreviewRegimeConfig {
  const defaultConfig: StablePreviewRegimeConfig = {
    mode: 'shell-default',
    cardMethod: 'opacity-sort',
    cardMeshes: new Set<Mesh>(),
    cardOpacityGain: 1,
    cardColorGain: 1,
    cardRetentionBoost: 0,
    frontLayerBudget: 4,
    tailAlphaGain: 1,
    cardCoverageFloor: 0
  };

  if (presetId !== 'lab-regime-split-v1' && presetId !== 'lab-card-hybrid-v1') {
    return defaultConfig;
  }

  const cardMeshes = meshes.filter(isStablePreviewCardMesh);
  if (cardMeshes.length < 4) {
    return defaultConfig;
  }

  if (presetId === 'lab-card-hybrid-v1') {
    return {
      mode: 'card-majority',
      cardMethod: 'alpha-hash',
      cardMeshes: new Set(cardMeshes),
      cardOpacityGain: 1.0,
      cardColorGain: 1.0,
      cardRetentionBoost: 0.06,
      frontLayerBudget: 1,
      tailAlphaGain: 1.1,
      cardCoverageFloor: 0.3
    };
  }

  return {
    mode: 'card-majority',
    cardMethod: 'opacity-sort',
    cardMeshes: new Set(cardMeshes),
    cardOpacityGain: 0.75,
    cardColorGain: 0.85,
    cardRetentionBoost: 0.04,
    frontLayerBudget: 2,
    tailAlphaGain: 0.75,
    cardCoverageFloor: 0
  };
}

function isStablePreviewCardMesh(mesh: Mesh): boolean {
  const material = getRepresentativePhysicalMaterial(mesh.material);
  if (!material) {
    return false;
  }

  const geometryType = mesh.geometry.type.toLowerCase();
  const isPlaneLike = geometryType.includes('plane');
  const lowTransmission = (material.transmission ?? 0) <= 0.05;
  const lowThickness = (material.thickness ?? 0) <= 0.05;
  const lowRoughness = (material.roughness ?? 0) <= 0.2;
  const lowOpacity = material.opacity <= 0.5;
  const hasCoverageTexture = material.alphaMap !== null;

  return (
    isPlaneLike &&
    lowTransmission &&
    lowThickness &&
    lowRoughness &&
    (lowOpacity || hasCoverageTexture)
  );
}

function snapshotStablePreviewMaterials(
  meshes: Mesh[],
  regimeConfig: StablePreviewRegimeConfig,
  champion: SovereignLayeredChampionConfig
): Array<{ mesh: Mesh; material: Material; snapshot: StablePreviewMaterialSnapshot }> {
  if (meshes.length === 0) {
    return [];
  }

  const snapshots: Array<{ mesh: Mesh; material: Material; snapshot: StablePreviewMaterialSnapshot }> = [];
  const orderMap = new Map<Mesh, number>(meshes.map((mesh, index) => [mesh, index]));

  for (const mesh of meshes) {
    for (const material of toMaterialList(mesh.material)) {
      const snapshot: StablePreviewMaterialSnapshot = {
        opacity: material.opacity,
        color: 'color' in material && material.color instanceof Color ? material.color.clone() : null,
        alphaHash: material.alphaHash,
        alphaToCoverage: material.alphaToCoverage,
        transparent: material.transparent,
        depthWrite: material.depthWrite,
        forceSinglePass: material.forceSinglePass,
        side: material.side
      };

      if (material instanceof MeshPhysicalMaterial) {
        snapshot.roughness = material.roughness;
        snapshot.transmission = material.transmission;
        snapshot.thickness = material.thickness;
        snapshot.ior = material.ior;
        snapshot.clearcoat = material.clearcoat;
        snapshot.clearcoatRoughness = material.clearcoatRoughness;
        snapshot.attenuationDistance = material.attenuationDistance;
        snapshot.attenuationColor = material.attenuationColor.clone();
      }

      const isCardMesh = regimeConfig.cardMeshes.has(mesh);
      const isTunableGlass =
        material instanceof MeshPhysicalMaterial && (material.transmission ?? 0) > 0.05;
      if (!isCardMesh && !isTunableGlass) {
        continue;
      }

      snapshots.push({ mesh, material, snapshot });

      if (isCardMesh) {
        if (regimeConfig.cardMethod === 'alpha-hash') {
          material.alphaHash = true;
          material.alphaToCoverage = false;
          material.transparent = false;
          material.depthWrite = true;
          material.forceSinglePass = false;
          material.opacity = clamp(
            Math.max(material.opacity * regimeConfig.cardOpacityGain, regimeConfig.cardCoverageFloor),
            0.02,
            1
          );
        } else {
          material.opacity = clamp(material.opacity * regimeConfig.cardOpacityGain, 0.02, 1);
        }
        if ('color' in material && material.color instanceof Color) {
          material.color.copy(snapshot.color ?? material.color).multiplyScalar(regimeConfig.cardColorGain);
        }
        continue;
      }

      if (
        regimeConfig.mode === 'shell-default' &&
        material instanceof MeshPhysicalMaterial &&
        isTunableGlass
      ) {
        const orderIndex = orderMap.get(mesh) ?? 0;
        const frontRatio = 1 - orderIndex / Math.max(1, meshes.length - 1);
        applyStableGlassPreviewTuning(material, snapshot, champion, frontRatio);
      }
    }
  }

  return snapshots;
}

function restoreStablePreviewMaterials(
  snapshots: Array<{ mesh: Mesh; material: Material; snapshot: StablePreviewMaterialSnapshot }>
): void {
  for (const entry of snapshots) {
    entry.material.opacity = entry.snapshot.opacity;
    if ('color' in entry.material && entry.material.color instanceof Color && entry.snapshot.color) {
      entry.material.color.copy(entry.snapshot.color);
    }
    entry.material.alphaHash = entry.snapshot.alphaHash;
    entry.material.alphaToCoverage = entry.snapshot.alphaToCoverage;
    entry.material.transparent = entry.snapshot.transparent;
    entry.material.depthWrite = entry.snapshot.depthWrite;
    entry.material.forceSinglePass = entry.snapshot.forceSinglePass;
    entry.material.side = entry.snapshot.side;
    if (entry.material instanceof MeshPhysicalMaterial) {
      if (entry.snapshot.roughness !== undefined) {
        entry.material.roughness = entry.snapshot.roughness;
      }
      if (entry.snapshot.transmission !== undefined) {
        entry.material.transmission = entry.snapshot.transmission;
      }
      if (entry.snapshot.thickness !== undefined) {
        entry.material.thickness = entry.snapshot.thickness;
      }
      if (entry.snapshot.ior !== undefined) {
        entry.material.ior = entry.snapshot.ior;
      }
      if (entry.snapshot.clearcoat !== undefined) {
        entry.material.clearcoat = entry.snapshot.clearcoat;
      }
      if (entry.snapshot.clearcoatRoughness !== undefined) {
        entry.material.clearcoatRoughness = entry.snapshot.clearcoatRoughness;
      }
      if (entry.snapshot.attenuationDistance !== undefined) {
        entry.material.attenuationDistance = entry.snapshot.attenuationDistance;
      }
      if (entry.snapshot.attenuationColor) {
        entry.material.attenuationColor.copy(entry.snapshot.attenuationColor);
      }
    }
  }
}

function applyStableGlassPreviewTuning(
  material: MeshPhysicalMaterial,
  snapshot: StablePreviewMaterialSnapshot,
  champion: SovereignLayeredChampionConfig,
  frontRatio: number
): void {
  const clampedFrontRatio = clamp(frontRatio, 0, 1);
  const transmissionLift = Math.max(0, champion.transmissionGain - 1);
  const surfaceLift = Math.max(0, champion.surfaceColorGain - 1);
  const baseColor = snapshot.color ?? material.color;

  material.opacity = clamp(
    snapshot.opacity * (0.98 + clampedFrontRatio * 0.04 * champion.surfaceAlphaGain),
    0.04,
    1
  );
  material.transmission = clamp(
    (snapshot.transmission ?? material.transmission) * (1.0 + clampedFrontRatio * 0.02),
    0,
    1
  );
  material.roughness = clamp(
    (snapshot.roughness ?? material.roughness) * (1.0 + champion.roughnessGain * 0.35) +
      (1 - clampedFrontRatio) * 0.015,
    0.015,
    0.22
  );
  material.thickness = (snapshot.thickness ?? material.thickness) * (1.0 + clampedFrontRatio * 0.22);
  material.ior = clamp(
    (snapshot.ior ?? material.ior) + clampedFrontRatio * 0.08 + transmissionLift * 0.05,
    1,
    2.1
  );
  material.clearcoat = clamp(
    Math.max(snapshot.clearcoat ?? material.clearcoat, 0.28 + clampedFrontRatio * 0.5),
    0,
    1
  );
  material.clearcoatRoughness = clamp(
    (snapshot.clearcoatRoughness ?? material.clearcoatRoughness) * (0.82 - clampedFrontRatio * 0.14),
    0.01,
    0.14
  );
  material.color.copy(baseColor).multiplyScalar(1.0 + surfaceLift * (0.05 + clampedFrontRatio * 0.06));
  material.attenuationColor.copy(new Color(1, 1, 1)).lerp(baseColor, 0.38 + clampedFrontRatio * 0.18);
  material.attenuationDistance =
    (snapshot.attenuationDistance ?? 0) > 0
      ? Math.max(0.18, (snapshot.attenuationDistance ?? 0) * (0.88 - clampedFrontRatio * 0.08))
      : Math.max(0.52, material.thickness * (1.35 - clampedFrontRatio * 0.18));
}

function applyStableGlassInterfacePass(
  material: MeshPhysicalMaterial,
  snapshot: StablePreviewMaterialSnapshot,
  champion: SovereignLayeredChampionConfig,
  frontRatio: number,
  pass: 'back' | 'front'
): void {
  applyStableGlassPreviewTuning(material, snapshot, champion, frontRatio);

  if (pass === 'back') {
    material.side = BackSide;
    material.opacity = clamp(material.opacity * 0.96, 0.04, 1);
    material.transmission = clamp(material.transmission * 0.985, 0, 1);
    material.roughness = clamp(material.roughness + 0.012, 0.015, 0.25);
    material.clearcoat = clamp(material.clearcoat * 0.78, 0, 1);
    material.ior = clamp(material.ior - 0.03, 1, 2.1);
  } else {
    material.side = FrontSide;
    material.opacity = clamp(material.opacity * 1.02, 0.04, 1);
    material.transmission = clamp(material.transmission * 1.01, 0, 1);
    material.clearcoat = clamp(Math.max(material.clearcoat, 0.42 + frontRatio * 0.24), 0, 1);
    material.clearcoatRoughness = clamp(material.clearcoatRoughness * 0.92, 0.01, 0.16);
    material.ior = clamp(material.ior + 0.045, 1, 2.1);
  }
}

function collectSceneTransparentMeshes(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if (!(object instanceof Mesh)) {
      return;
    }
    const isTransparent = toMaterialList(object.material).some((material) => {
      if (material.transparent) {
        return true;
      }
      if (material.opacity < 0.999) {
        return true;
      }
      return material instanceof MeshPhysicalMaterial && (material.transmission ?? 0) > 0.05;
    });
    if (isTransparent) {
      meshes.push(object);
    }
  });
  return meshes;
}

function isStablePreviewSplitGlassMesh(mesh: Mesh): boolean {
  const physical = getRepresentativePhysicalMaterial(mesh.material);
  return (
    physical instanceof MeshPhysicalMaterial &&
    (physical.transmission ?? 0) > 0.05 &&
    physical.opacity > 0.02 &&
    !isStablePreviewCardMesh(mesh)
  );
}

function shouldUseStableSplitGlassReplay(meshes: Mesh[]): Mesh[] {
  // The current split-glass replay path is not stable for multi-mesh glass sets
  // such as Bottle Cluster and Mixed Transmission. Keep it disabled until a
  // scene-safe interface pass is ready.
  if (!ENABLE_STABLE_SPLIT_GLASS_REPLAY) {
    return [];
  }

  if (meshes.length === 0) {
    return meshes;
  }

  // Dense grouped glass scenes such as Bottle Cluster are more stable when we
  // keep the full-scene glass render intact and skip the shell replay overlay.
  if (meshes.length > MAX_STABLE_SPLIT_GLASS_REPLAY_MESHES) {
    return [];
  }

  return meshes;
}

function getRepresentativePhysicalMaterial(
  material: Material | Material[]
): MeshPhysicalMaterial | null {
  const list = Array.isArray(material) ? material : [material];
  return list.find((entry): entry is MeshPhysicalMaterial => entry instanceof MeshPhysicalMaterial) ?? null;
}

function buildLayerShaderTail(
  material: Material,
  depthBias: number,
  tail: boolean,
  options: SovereignLayeredOptions,
  champion: SovereignLayeredChampionConfig,
  previewRegimeMode: StablePreviewRegimeConfig['mode']
): string {
  const physical = material instanceof MeshPhysicalMaterial ? material : null;
  const transmission = physical?.transmission ?? 0;
  const thickness = physical?.thickness ?? 0;
  const roughness = physical?.roughness ?? 0;
  const clearcoat = physical?.clearcoat ?? 0;
  const attenuationDistance = physical?.attenuationDistance ?? 0;
  const attenuationColor = physical?.attenuationColor ?? null;
  const attenuationStrength =
    attenuationDistance > 0 ? Math.min(1, thickness / Math.max(attenuationDistance, 1e-3)) : 0;
  const tint = attenuationColor
    ? `${attenuationColor.r.toFixed(6)}, ${attenuationColor.g.toFixed(6)}, ${attenuationColor.b.toFixed(6)}`
    : '1.0, 1.0, 1.0';
  const baseAlpha = Math.min(
    0.92,
    Math.max(
      0.045,
      (1 - transmission) * 0.82 +
        thickness * 0.05 +
        roughness * 0.12 +
        clearcoat * 0.04 +
        attenuationStrength * 0.08
    )
  );
  const tailLift =
    tail && options.tailMode === 'weighted-collapse'
      ? 0.82
      : tail && options.tailMode === 'merge-farthest'
        ? 0.68
        : tail
          ? 0.0
          : 1.0;
  const transmissionAlphaScale =
    options.transmissionMode === 'screen-refraction' ? 0.9 : 1.03;
  const surfaceAlphaScale = champion.surfaceAlphaGain;
  const surfaceColorScale = champion.surfaceColorGain;
  const transmissionColorMix =
    options.transmissionMode === 'screen-refraction'
      ? Math.min(0.55, attenuationStrength * 0.65 + transmission * 0.2)
      : Math.min(0.8, attenuationStrength + transmission * 0.35);
  const screenRefractionLift =
    options.transmissionMode === 'screen-refraction'
      ? 0.96 - roughness * 0.08
      : 1.0;
  const cardLikePreview =
    previewRegimeMode === 'card-majority' &&
    transmission <= 0.05 &&
    thickness <= 0.05;
  const previewColorScale = cardLikePreview
    ? surfaceColorScale * 0.85
    : surfaceColorScale;
  const previewAlphaScale = cardLikePreview && tail ? 0.75 : 1.0;

  return `
    vec3 sovereignTint = vec3(${tint});
    float sovereignTransmission = ${transmission.toFixed(6)};
    float sovereignBaseAlpha = ${baseAlpha.toFixed(6)};
    float sovereignDepthBias = ${depthBias.toFixed(6)};
    float sovereignTailLift = ${tailLift.toFixed(6)};
    float sovereignSurfaceMask = sovereignTransmission > 0.001 ? 0.0 : 1.0;
    float sovereignAlpha = clamp(mix(diffuseColor.a * ${surfaceAlphaScale.toFixed(6)}, sovereignBaseAlpha, max(sovereignTransmission, 0.05)) * ${transmissionAlphaScale.toFixed(6)} * sovereignTailLift * ${previewAlphaScale.toFixed(6)}, 0.02, 0.96);
    vec3 sovereignColor = mix(outgoingLight, outgoingLight * sovereignTint, ${transmissionColorMix.toFixed(6)});
    sovereignColor *= mix(1.0, 0.88, roughness) * ${screenRefractionLift.toFixed(6)};
    sovereignColor = mix(sovereignColor * ${previewColorScale.toFixed(6)}, sovereignColor, 1.0 - sovereignSurfaceMask);
    gl_FragColor = vec4(sovereignColor * sovereignAlpha * sovereignDepthBias, sovereignAlpha);
  `;
}

function mapMaterials(
  material: Material | Material[],
  mapper: (material: Material) => Material
): Material | Material[] {
  return Array.isArray(material) ? material.map(mapper) : mapper(material);
}

function hideMeshes(meshes: Mesh[]): boolean[] {
  return meshes.map((mesh) => {
    const previous = mesh.visible;
    mesh.visible = false;
    return previous;
  });
}

function restoreMeshVisibility(meshes: Mesh[], visibility: boolean[]): void {
  for (let index = 0; index < meshes.length; index += 1) {
    meshes[index].visible = visibility[index] ?? true;
  }
}

function restoreMeshMaterials(states: TransparentMeshState[]): void {
  for (const state of states) {
    state.mesh.material = state.originalMaterial;
  }
}

function muteOpaqueColorWrites(
  meshes: Mesh[],
  snapshots: WeakMap<Material, MaterialSnapshot>
): void {
  for (const mesh of meshes) {
    for (const material of toMaterialList(mesh.material)) {
      if (!snapshots.has(material)) {
        snapshots.set(material, {
          colorWrite: material.colorWrite,
          transparent: material.transparent,
          depthWrite: material.depthWrite,
          side: material.side
        });
      }

      material.colorWrite = false;
      material.transparent = false;
      material.depthWrite = true;
    }
  }
}

function restoreOpaqueMaterialSnapshots(
  meshes: Mesh[],
  snapshots: WeakMap<Material, MaterialSnapshot>
): void {
  for (const mesh of meshes) {
    for (const material of toMaterialList(mesh.material)) {
      const snapshot = snapshots.get(material);
      if (!snapshot) {
        continue;
      }

      material.colorWrite = snapshot.colorWrite;
      material.transparent = snapshot.transparent;
      material.depthWrite = snapshot.depthWrite;
      material.side = snapshot.side;
    }
  }
}

function toMaterialList(material: Material | Material[]): Material[] {
  return Array.isArray(material) ? material : [material];
}

function buildStorageBridgeRecords(
  submission: SovereignLayeredStorageSubmission,
  champion: SovereignLayeredChampionConfig
): Array<{
  tileIndex: number;
  frontLayers: LayeredFragmentRecord[];
  tailLayer: LayeredFragmentRecord;
  rawFragmentCount: number;
}> {
  if (submission.tileRangeData.length === 0 || submission.rawCandidateData.length === 0) {
    return submission.tileRecords;
  }

  const records: Array<{
    tileIndex: number;
    frontLayers: LayeredFragmentRecord[];
    tailLayer: LayeredFragmentRecord;
    rawFragmentCount: number;
  }> = [];

  const floatsPerFragment = 8;
  const emptyTail: LayeredFragmentRecord = {
    depth: 1,
    premultipliedColor: [0, 0, 0],
    alpha: 0,
    transmittance: 1,
    roughness: 0,
    iorBucket: 0,
    thicknessBucket: 0,
    featureFlags: 0
  };

  for (let tileIndex = 0; tileIndex < submission.tileRangeData.length / 4; tileIndex += 1) {
    const rangeOffset = tileIndex * 4;
    const start = submission.tileRangeData[rangeOffset + 0] ?? 0;
    const count = submission.tileRangeData[rangeOffset + 1] ?? 0;
    if (count <= 0) {
      continue;
    }

    const fragments: LayeredFragmentRecord[] = [];
    for (let fragmentIndex = 0; fragmentIndex < count; fragmentIndex += 1) {
      const baseIndex = (start + fragmentIndex) * floatsPerFragment;
      fragments.push({
        depth: submission.rawCandidateData[baseIndex + 0] ?? 1,
        alpha: submission.rawCandidateData[baseIndex + 1] ?? 0,
        transmittance: submission.rawCandidateData[baseIndex + 2] ?? 1,
        roughness: submission.rawCandidateData[baseIndex + 3] ?? 0,
        premultipliedColor: [
          submission.rawCandidateData[baseIndex + 4] ?? 0,
          submission.rawCandidateData[baseIndex + 5] ?? 0,
          submission.rawCandidateData[baseIndex + 6] ?? 0
        ],
        iorBucket: 0,
        thicknessBucket: 0,
        featureFlags: submission.rawCandidateData[baseIndex + 7] ?? 0
      });
    }

    const selection = selectTopKFragments(
      fragments,
      champion.layerBudget,
      champion.tailMode,
      champion.retentionMode
    );

    records.push({
      tileIndex,
      frontLayers: selection.frontLayers,
      tailLayer:
        selection.tailLayers.length === 0
          ? emptyTail
          : selection.tailLayers.length === 1
            ? selection.tailLayers[0]
            : mergeLayers(selection.tailLayers),
      rawFragmentCount: fragments.length
    });
  }

  return records;
}

function resolveStorageTile(
  frontLayers: LayeredFragmentRecord[],
  tailLayer: LayeredFragmentRecord,
  champion: SovereignLayeredChampionConfig
): {
  color: [number, number, number];
  alpha: number;
  tailColor: [number, number, number];
  tailAlpha: number;
} {
  let remaining = 1;
  const color: [number, number, number] = [0, 0, 0];

  for (const layer of frontLayers) {
    const baseAlpha = Math.max(layer.alpha, 1e-5);
    const isTransmission = (layer.featureFlags & 1) !== 0;
    const adjustedAlpha = clamp01(
      baseAlpha *
        (isTransmission
          ? champion.transmissionMode === 'attenuated-mix'
            ? 1.03
            : 0.92
          : champion.surfaceAlphaGain)
    );
    const roughnessFactor = clamp(
      1 - layer.roughness * 0.35 * champion.roughnessGain,
      0.5,
      1.5
    );
    const colorGain = isTransmission
      ? champion.transmissionGain
      : champion.surfaceColorGain;
    const baseColor = [
      layer.premultipliedColor[0] / baseAlpha,
      layer.premultipliedColor[1] / baseAlpha,
      layer.premultipliedColor[2] / baseAlpha
    ] as [number, number, number];

    color[0] += baseColor[0] * adjustedAlpha * colorGain * roughnessFactor * remaining;
    color[1] += baseColor[1] * adjustedAlpha * colorGain * roughnessFactor * remaining;
    color[2] += baseColor[2] * adjustedAlpha * colorGain * roughnessFactor * remaining;

    const alphaTransmission = Math.max(
      0,
      1 - adjustedAlpha * champion.transmissionGain
    );
    const transmission = isTransmission
      ? clamp(
          alphaTransmission * 0.35 + layer.transmittance * 0.65,
          0,
          1
        )
      : alphaTransmission;
    remaining *= transmission;
  }

  const tailAlpha = clamp01(
    tailLayer.alpha * champion.tailGain
  );
  const safeTailAlpha = Math.max(tailLayer.alpha, 1e-5);
  const tailColor: [number, number, number] = [
    tailLayer.premultipliedColor[0] / safeTailAlpha,
    tailLayer.premultipliedColor[1] / safeTailAlpha,
    tailLayer.premultipliedColor[2] / safeTailAlpha
  ];
  color[0] += tailColor[0] * tailAlpha * remaining;
  color[1] += tailColor[1] * tailAlpha * remaining;
  color[2] += tailColor[2] * tailAlpha * remaining;

  return {
    color,
    alpha: clamp01(1 - remaining * (1 - tailAlpha)),
    tailColor,
    tailAlpha
  };
}

function writeBridgeTexel(
  target: Uint8Array,
  offset: number,
  color: [number, number, number],
  alpha: number
): void {
  target[offset + 0] = encodeBridgeChannel(color[0]);
  target[offset + 1] = encodeBridgeChannel(color[1]);
  target[offset + 2] = encodeBridgeChannel(color[2]);
  target[offset + 3] = encodeBridgeChannel(alpha);
}

function encodeBridgeChannel(value: number): number {
  return Math.round(clamp01(value) * 255);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function getDebugViewIndex(debugView: SovereignLayeredDebugView): number {
  switch (debugView) {
    case 'final':
      return 0;
    case 'layer-count':
      return 1;
    case 'unsupported-mask':
      return 2;
    case 'top-k-occupancy':
      return 3;
    case 'tail-residual':
      return 4;
    case 'refraction-surrogate':
      return 5;
  }
}

function getPreviewEffectiveTailMode(
  tailMode: SovereignLayeredOptions['tailMode']
): SovereignLayeredOptions['tailMode'] {
  return tailMode === 'drop-farthest'
    ? 'weighted-collapse'
    : tailMode;
}
