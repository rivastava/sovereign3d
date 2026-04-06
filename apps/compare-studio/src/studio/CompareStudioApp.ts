import {
  Color,
  DirectionalLight,
  Mesh,
  Object3D,
  Texture,
  type Material
} from 'three';
import {
  BENCHMARK_SCENES,
  RollingFrameMetrics,
  getBenchmarkSceneById,
  type BenchmarkSceneDefinition,
  type BenchmarkSceneId
} from '@sovereign3d/visual-bench';
import type {
  SovereignLayeredDebugView,
  SovereignLayeredExperimentPresetId,
  SovereignLayeredExperimentPreset,
  TransparencyCapabilityReport,
  SovereignLayeredRuntimeReport,
  TransparencySceneAnalysis
} from '@sovereign3d/sovereign-transparency';
import {
  DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID,
  SOVEREIGN_LAYERED_EXPERIMENT_PRESET_LIST
} from '@sovereign3d/sovereign-transparency';
import { SceneAssetLoader } from './SceneAssetLoader';
import { RendererController } from './RendererController';
import {
  RENDER_MODES,
  type AvailableRenderMode
} from './renderModes';
import type {
  LoadedSceneAsset,
  RuntimeStats,
  SceneStats
} from './types';

const DEBUG_VIEWS: Array<{
  id: SovereignLayeredDebugView;
  label: string;
}> = [
  { id: 'final', label: 'Final' },
  { id: 'layer-count', label: 'Layer Count' },
  { id: 'unsupported-mask', label: 'Unsupported Mask' },
  { id: 'top-k-occupancy', label: 'Top-K Occupancy' },
  { id: 'tail-residual', label: 'Tail Residual' },
  { id: 'refraction-surrogate', label: 'Refraction Surrogate' }
];

const EMPTY_CAPABILITY_REPORT: TransparencyCapabilityReport = {
  webgpuSupported: false,
  requiredFeaturesAvailable: false,
  previewRuntimeActive: true,
  fallbackMode: 'standard',
  unsupportedMaterialReasons: ['Initializing transparency capabilities...']
};

const EMPTY_SCENE_ANALYSIS: TransparencySceneAnalysis = {
  transparentMeshCount: 0,
  supportedTransparentMeshCount: 0,
  unsupportedTransparentMeshCount: 0,
  transmissionMeshCount: 0,
  unsupportedMaterialReasons: [],
  supportedMaterialFamilies: [],
  estimatedFrontLayerOccupancy: 0,
  estimatedTailMeshCount: 0
};

const EMPTY_RUNTIME_REPORT: SovereignLayeredRuntimeReport = {
  path: 'webgl-preview',
  activePresetId: DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID,
  activePresetLabel: 'Lab Glass Atrium v1',
  champion: {
    layerBudget: 2,
    tileSize: 6,
    retentionMode: 'transmission-priority',
    tailMode: 'drop-farthest',
    transmissionMode: 'attenuated-mix',
    transmissionGain: 1.45,
    roughnessGain: 0.05,
    tailGain: 1.0,
    surfaceAlphaGain: 1.1,
    surfaceColorGain: 1.6
  },
  activeOptions: {
    layerBudget: 2,
    tileSize: 6,
    tailMode: 'drop-farthest',
    transmissionMode: 'attenuated-mix',
    debugView: 'final'
  },
  effectiveTailMode: 'weighted-collapse',
  storageRenderActive: false,
  storageComputeReady: false,
  storageRuntimeReady: false,
  storageShaderModuleCount: 0,
  storagePipelineCount: 0,
  storageBufferCount: 0,
  allocatedStorageBytes: 0,
  storageError: null,
  estimatedMemoryLayout: null
};

export class CompareStudioApp {
  private readonly loader = new SceneAssetLoader();
  private readonly root: HTMLElement;
  private readonly captureMode: boolean;

  private canvasHost!: HTMLDivElement;
  private featuredModeButtons!: HTMLDivElement;
  private legacyModeButtons!: HTMLDivElement;
  private statusLabel!: HTMLParagraphElement;
  private statsList!: HTMLUListElement;
  private runtimeStatsList!: HTMLUListElement;
  private fileInput!: HTMLInputElement;
  private sceneLabel!: HTMLSpanElement;
  private benchmarkSelect!: HTMLSelectElement;
  private benchmarkDescription!: HTMLParagraphElement;
  private benchmarkFocusList!: HTMLUListElement;
  private unloadButton!: HTMLButtonElement;
  private resetButton!: HTMLButtonElement;
  private stressButton!: HTMLButtonElement;
  private capabilityList!: HTMLUListElement;
  private sceneAnalysisList!: HTMLUListElement;
  private experimentPresetRow!: HTMLDivElement;
  private experimentPresetSelect!: HTMLSelectElement;
  private debugViewRow!: HTMLDivElement;
  private debugViewSelect!: HTMLSelectElement;

  private renderer!: RendererController;
  private currentMode: AvailableRenderMode = 'standard';
  private currentAsset: LoadedSceneAsset | null = null;
  private selectedBenchmarkId: BenchmarkSceneId = 'mixed-transmission';
  private currentSovereignExperimentPreset: SovereignLayeredExperimentPresetId =
    DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID;
  private currentDebugView: SovereignLayeredDebugView = 'final';
  private animationHandle = 0;
  private stressRunning = false;
  private stressIteration = 0;
  private readonly frameMetrics = new RollingFrameMetrics(180);
  private lastFrameTime = performance.now();
  private capabilityReport: TransparencyCapabilityReport = {
    ...EMPTY_CAPABILITY_REPORT
  };
  private runtimeReport: SovereignLayeredRuntimeReport = {
    ...EMPTY_RUNTIME_REPORT
  };

  constructor(root: HTMLElement) {
    this.root = root;
    const urlState = parseStudioUrlState(window.location.search);
    this.selectedBenchmarkId = urlState.scene;
    this.currentMode = urlState.mode;
    this.currentSovereignExperimentPreset = urlState.preset;
    this.currentDebugView = urlState.debugView;
    this.captureMode = urlState.hideUi;
  }

  mount(): void {
    this.root.innerHTML = this.renderShell();
    this.captureElements();

    this.renderer = new RendererController(this.canvasHost);
    this.renderer.initializeEnvironment();
    this.renderer.setSovereignLayeredExperimentPreset(this.currentSovereignExperimentPreset);
    this.currentDebugView = 'final';
    this.renderer.setSovereignLayeredDebugView(this.currentDebugView);
    this.addKeyLight();
    this.loadDefaultScene();
    this.bindEvents();

    this.onResize();
    window.addEventListener('resize', this.onResize);
    this.animate();
    void this.initializeTransparency();
  }

  private renderShell(): string {
    return `
      <div class="studio-shell${this.captureMode ? ' capture-mode' : ''}">
        <aside class="studio-sidebar">
          <div class="studio-brand">
            <p class="eyebrow">sovereign3d</p>
            <h1>Compare Studio</h1>
            <p class="lede">
              Drop a GLB or GLTF scene and compare sovereign transparency research modes against the three.js baseline.
            </p>
          </div>

          <details class="panel panel-disclosure" open>
            <summary class="panel-summary">
              <span>Scene</span>
            </summary>
            <div class="panel-body">
              <label class="select-label">
                <span>Built-in benchmark</span>
                <select id="benchmark-select" class="benchmark-select">
                  ${BENCHMARK_SCENES.map(
                    (scene: BenchmarkSceneDefinition) =>
                      `<option value="${scene.id}" ${
                        scene.id === this.selectedBenchmarkId ? 'selected' : ''
                      }>${scene.label}</option>`
                  ).join('')}
                </select>
              </label>
              <p id="benchmark-description" class="hint"></p>
              <ul id="benchmark-focus-list" class="focus-list"></ul>
              <label class="file-button">
                <input id="file-input" type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" />
                <span>Load GLB / GLTF</span>
              </label>
              <div class="scene-actions">
                <button id="reset-button" class="secondary-button" type="button">Load benchmark scene</button>
                <button id="unload-button" class="secondary-button" type="button">Unload current scene</button>
              </div>
              <p class="hint">You can also drag and drop directly onto the viewport.</p>
              <p class="scene-name">Current scene: <span id="scene-label">Mixed Transmission</span></p>
            </div>
          </details>

          <details class="panel panel-disclosure" open>
            <summary class="panel-summary">
              <span>Render Modes</span>
            </summary>
            <div class="panel-body">
              <p class="panel-subtitle">Primary modes</p>
              <div id="featured-mode-buttons" class="mode-buttons"></div>
              <p id="status-label" class="mode-description"></p>
              <div id="experiment-preset-row" class="debug-row" hidden>
                <label class="select-label">
                  <span>Sovereign experiment</span>
                  <select id="experiment-preset-select" class="benchmark-select">
                    ${SOVEREIGN_LAYERED_EXPERIMENT_PRESET_LIST.map(
                      (preset: SovereignLayeredExperimentPreset) =>
                        `<option value="${preset.id}" ${
                          preset.id === this.currentSovereignExperimentPreset
                            ? 'selected'
                            : ''
                        }>${preset.label}</option>`
                    ).join('')}
                  </select>
                </label>
              </div>
              <details class="developer-panel diagnostics-panel">
                <summary>Diagnostics</summary>
                <div id="debug-view-row" class="debug-row" hidden>
                  <label class="select-label">
                    <span>Sovereign debug view</span>
                    <select id="debug-view-select" class="benchmark-select">
                      ${DEBUG_VIEWS.map(
                        (view) => `<option value="${view.id}">${view.label}</option>`
                      ).join('')}
                    </select>
                  </label>
                </div>
                <ul id="capability-list" class="stats-list compact-list"></ul>
                <ul id="scene-analysis-list" class="stats-list compact-list"></ul>
              </details>
              <details class="developer-panel">
                <summary>Research modes</summary>
                <div id="legacy-mode-buttons" class="mode-buttons legacy-buttons"></div>
              </details>
            </div>
          </details>

          <details class="panel panel-disclosure">
            <summary class="panel-summary">
              <span>Scene Stats</span>
            </summary>
            <div class="panel-body">
              <ul id="stats-list" class="stats-list"></ul>
            </div>
          </details>

          <details class="panel panel-disclosure">
            <summary class="panel-summary">
              <span>Runtime</span>
            </summary>
            <div class="panel-body">
              <ul id="runtime-stats-list" class="stats-list"></ul>
              <button id="stress-button" class="secondary-button full-width" type="button">
                Run lifecycle stress
              </button>
              <p class="hint">
                Replaces and disposes test scenes repeatedly so we can watch geometry, texture, and program counts.
              </p>
            </div>
          </details>
        </aside>

        <main id="canvas-host" class="canvas-host">
          <div class="drop-overlay">
            <div class="drop-card">
              <strong>Drop GLB / GLTF</strong>
              <span>Use the left panel or drag a model here to compare transparency handling.</span>
            </div>
          </div>
        </main>
      </div>
    `;
  }

  private captureElements(): void {
    this.canvasHost = this.root.querySelector<HTMLDivElement>('#canvas-host')!;
    this.featuredModeButtons = this.root.querySelector<HTMLDivElement>('#featured-mode-buttons')!;
    this.legacyModeButtons = this.root.querySelector<HTMLDivElement>('#legacy-mode-buttons')!;
    this.statusLabel = this.root.querySelector<HTMLParagraphElement>('#status-label')!;
    this.statsList = this.root.querySelector<HTMLUListElement>('#stats-list')!;
    this.runtimeStatsList = this.root.querySelector<HTMLUListElement>('#runtime-stats-list')!;
    this.fileInput = this.root.querySelector<HTMLInputElement>('#file-input')!;
    this.sceneLabel = this.root.querySelector<HTMLSpanElement>('#scene-label')!;
    this.benchmarkSelect = this.root.querySelector<HTMLSelectElement>('#benchmark-select')!;
    this.benchmarkDescription = this.root.querySelector<HTMLParagraphElement>('#benchmark-description')!;
    this.benchmarkFocusList = this.root.querySelector<HTMLUListElement>('#benchmark-focus-list')!;
    this.unloadButton = this.root.querySelector<HTMLButtonElement>('#unload-button')!;
    this.resetButton = this.root.querySelector<HTMLButtonElement>('#reset-button')!;
    this.stressButton = this.root.querySelector<HTMLButtonElement>('#stress-button')!;
    this.capabilityList = this.root.querySelector<HTMLUListElement>('#capability-list')!;
    this.sceneAnalysisList = this.root.querySelector<HTMLUListElement>('#scene-analysis-list')!;
    this.experimentPresetRow = this.root.querySelector<HTMLDivElement>('#experiment-preset-row')!;
    this.experimentPresetSelect = this.root.querySelector<HTMLSelectElement>('#experiment-preset-select')!;
    this.debugViewRow = this.root.querySelector<HTMLDivElement>('#debug-view-row')!;
    this.debugViewSelect = this.root.querySelector<HTMLSelectElement>('#debug-view-select')!;
    this.experimentPresetSelect.value = this.currentSovereignExperimentPreset;
    this.debugViewSelect.value = this.currentDebugView;
  }

  private bindEvents(): void {
    this.benchmarkSelect.addEventListener('change', () => {
      this.selectedBenchmarkId = this.benchmarkSelect.value as BenchmarkSceneId;
      this.updateBenchmarkDetails();
      this.loadSelectedBenchmark();
      this.syncUrlState();
    });

    this.debugViewSelect.addEventListener('change', () => {
      this.currentDebugView = this.debugViewSelect.value as SovereignLayeredDebugView;
      this.renderer.setSovereignLayeredDebugView(this.currentDebugView);
      this.reapplyCurrentSceneMode();
      this.syncUrlState();
      this.updateSovereignLayeredDiagnostics();
    });

    this.experimentPresetSelect.addEventListener('change', () => {
      this.currentSovereignExperimentPreset =
        this.experimentPresetSelect.value as SovereignLayeredExperimentPresetId;
      this.renderer.setSovereignLayeredExperimentPreset(this.currentSovereignExperimentPreset);
      this.currentDebugView = 'final';
      this.renderer.setSovereignLayeredDebugView(this.currentDebugView);
      this.reapplyCurrentSceneMode();
      this.runtimeReport = this.renderer.getSovereignLayeredRuntimeReport();
      this.syncUrlState();
      this.updateModeUI();
      this.updateSovereignLayeredDiagnostics();
    });

    this.fileInput.addEventListener('change', async (event) => {
      const file = event.target instanceof HTMLInputElement ? event.target.files?.[0] : null;
      if (!file) {
        return;
      }

      await this.loadAsset(file);
      this.fileInput.value = '';
    });

    this.unloadButton.addEventListener('click', () => {
      this.unloadCurrentAsset();
    });

    this.resetButton.addEventListener('click', () => {
      this.loadSelectedBenchmark();
    });

    this.stressButton.addEventListener('click', async () => {
      if (this.stressRunning) {
        this.stressRunning = false;
        this.stressButton.textContent = 'Run lifecycle stress';
        return;
      }

      this.stressRunning = true;
      this.stressButton.textContent = 'Stop lifecycle stress';
      await this.runLifecycleStress();
      this.stressRunning = false;
      this.stressButton.textContent = 'Run lifecycle stress';
    });

    this.canvasHost.addEventListener('dragover', (event) => {
      event.preventDefault();
      this.canvasHost.dataset.dragging = 'true';
    });

    this.canvasHost.addEventListener('dragleave', () => {
      delete this.canvasHost.dataset.dragging;
    });

    this.canvasHost.addEventListener('drop', async (event) => {
      event.preventDefault();
      delete this.canvasHost.dataset.dragging;

      const file = Array.from(event.dataTransfer?.files ?? []).find((candidate) =>
        /\.(glb|gltf)$/i.test(candidate.name)
      );

      if (!file) {
        return;
      }

      await this.loadAsset(file);
    });

    this.buildModeButtons();
    this.updateModeUI();
    this.updateBenchmarkDetails();
  }

  private buildModeButtons(): void {
    this.featuredModeButtons.innerHTML = '';
    this.legacyModeButtons.innerHTML = '';

    for (const mode of RENDER_MODES) {
      const button = document.createElement('button');
      button.className = 'mode-button';
      button.type = 'button';
      button.textContent = mode.label;
      button.dataset.mode = mode.id;
      button.addEventListener('click', () => {
        const availability = this.renderer.getModeAvailability(mode.id);
        if (!mode.ready || !availability.ready) {
          return;
        }

        this.setMode(mode.id);
      });

      const target = mode.featured ? this.featuredModeButtons : this.legacyModeButtons;
      target.append(button);
    }
  }

  private async initializeTransparency(): Promise<void> {
    this.capabilityReport = await this.renderer.initializeTransparency();
    this.runtimeReport = this.renderer.getSovereignLayeredRuntimeReport();
    this.updateModeUI();
    this.updateSovereignLayeredDiagnostics();
  }

  private async loadAsset(file: File): Promise<void> {
    if (this.stressRunning) {
      this.stressRunning = false;
      this.stressButton.textContent = 'Run lifecycle stress';
    }

    this.sceneLabel.textContent = `Loading ${file.name}...`;

    try {
      const asset = await this.loader.loadGlb(file);
      this.setCurrentAsset(asset);
    } catch (error) {
      console.error(error);
      this.sceneLabel.textContent = `Failed to load ${file.name}`;
    }
  }

  private loadDefaultScene(): void {
    this.loadSelectedBenchmark();
  }

  private loadSelectedBenchmark(): void {
    const scene = getBenchmarkSceneById(this.selectedBenchmarkId);
    const asset: LoadedSceneAsset = {
      label: scene.label,
      root: scene.createRoot(),
      dispose() {
        disposeObjectTree(asset.root);
      }
    };
    this.setCurrentAsset(asset);
  }

  private setCurrentAsset(asset: LoadedSceneAsset): void {
    if (this.currentAsset) {
      this.renderer.scene.remove(this.currentAsset.root);
      this.currentAsset.dispose?.();
    }

    this.currentAsset = asset;
    this.renderer.scene.add(asset.root);
    this.sceneLabel.textContent = asset.label;
    this.renderer.controls.target.set(0, 0.8, 0);
    this.renderer.controls.update();
    this.renderer.applyRenderMode(asset.root, this.currentMode);
    this.updateStats(this.renderer.collectSceneStats(asset.root));
    this.updateRuntimeStats(this.renderer.collectRuntimeStats());
    this.updateSceneActionState();
    this.updateSovereignLayeredDiagnostics();
    this.frameMetrics.reset();
    this.lastFrameTime = performance.now();
    this.syncUrlState();
  }

  private unloadCurrentAsset(): void {
    if (!this.currentAsset) {
      return;
    }

    this.renderer.scene.remove(this.currentAsset.root);
    this.currentAsset.dispose?.();
    this.currentAsset = null;
    this.sceneLabel.textContent = 'No active scene';
    this.updateStats({
      meshCount: 0,
      materialCount: 0,
      transparentMaterialCount: 0,
      doubleSidedTransparentCount: 0
    });
    this.updateRuntimeStats(this.renderer.collectRuntimeStats());
    this.updateSceneActionState();
    this.updateSovereignLayeredDiagnostics();
    this.syncUrlState();
  }

  private setMode(mode: AvailableRenderMode): void {
    this.currentMode = mode;
    if (mode === 'sovereign-layered' && this.currentDebugView !== 'final') {
      this.currentDebugView = 'final';
      this.renderer.setSovereignLayeredDebugView(this.currentDebugView);
    }
    if (this.currentAsset) {
      this.renderer.applyRenderMode(this.currentAsset.root, mode);
      this.updateStats(this.renderer.collectSceneStats(this.currentAsset.root));
    }
    this.updateModeUI();
    this.updateSovereignLayeredDiagnostics();
    this.syncUrlState();
  }

  private reapplyCurrentSceneMode(): void {
    if (!this.currentAsset) {
      return;
    }

    this.renderer.applyRenderMode(this.currentAsset.root, this.currentMode);
    this.updateStats(this.renderer.collectSceneStats(this.currentAsset.root));
    this.updateRuntimeStats(this.renderer.collectRuntimeStats());
  }

  private updateModeUI(): void {
    const descriptor = RENDER_MODES.find((entry) => entry.id === this.currentMode);
    const availability = this.renderer.getModeAvailability(this.currentMode);
    const preset =
      this.currentMode === 'sovereign-layered'
        ? getExperimentPresetById(this.renderer.getSovereignLayeredExperimentPreset())
        : null;

    const descriptionParts = [descriptor?.description ?? ''];
    if (preset) {
      descriptionParts.push(`Active experiment: ${preset.label}. ${preset.description}`);
    }
    if (!availability.ready && availability.reason) {
      descriptionParts.push(`Fallback: ${availability.fallbackMode}. ${availability.reason}`);
    }

    this.statusLabel.textContent = descriptionParts.join(' ').trim();
    this.experimentPresetRow.hidden = this.currentMode !== 'sovereign-layered';
    this.debugViewRow.hidden = this.currentMode !== 'sovereign-layered';
    if (preset) {
      this.experimentPresetSelect.value = preset.id;
    }
    this.debugViewSelect.value = this.currentDebugView;

    for (const button of [
      ...this.featuredModeButtons.querySelectorAll<HTMLButtonElement>('button'),
      ...this.legacyModeButtons.querySelectorAll<HTMLButtonElement>('button')
    ]) {
      const buttonMode = button.dataset.mode as AvailableRenderMode;
      const buttonAvailability = this.renderer.getModeAvailability(buttonMode);
      button.dataset.active = String(buttonMode === this.currentMode);
      button.disabled = !buttonAvailability.ready;
      button.title = buttonAvailability.reason ?? '';
    }
  }

  private syncUrlState(): void {
    const url = new URL(window.location.href);
    url.searchParams.set('scene', this.selectedBenchmarkId);
    url.searchParams.set('mode', this.currentMode);
    url.searchParams.set('preset', this.currentSovereignExperimentPreset);
    url.searchParams.set('debug', this.currentDebugView);
    if (this.captureMode) {
      url.searchParams.set('ui', '0');
    } else {
      url.searchParams.delete('ui');
    }
    window.history.replaceState({}, '', url);
  }

  private updateStats(stats: SceneStats): void {
    const rows = [
      ['Meshes', String(stats.meshCount)],
      ['Materials', String(stats.materialCount)],
      ['Transparent materials', String(stats.transparentMaterialCount)],
      ['Double-sided transparent', String(stats.doubleSidedTransparentCount)]
    ];

    this.statsList.innerHTML = rows
      .map(
        ([label, value]) =>
          `<li><span class="stats-label">${label}</span><strong>${value}</strong></li>`
      )
      .join('');
  }

  private updateRuntimeStats(stats: RuntimeStats): void {
    const frameSnapshot = this.frameMetrics.snapshot();
    const rows = [
      ['Geometries', String(stats.geometries)],
      ['Textures', String(stats.textures)],
      ['Programs', String(stats.programs)],
      ['Frame', String(stats.frame)],
      ['Avg frame ms', formatMetric(frameSnapshot.averageFrameMs)],
      ['P95 frame ms', formatMetric(frameSnapshot.p95FrameMs)],
      ['Avg FPS', formatMetric(frameSnapshot.averageFps)],
      ['Stress iteration', String(this.stressIteration)]
    ];

    this.runtimeStatsList.innerHTML = rows
      .map(
        ([label, value]) =>
          `<li><span class="stats-label">${label}</span><strong>${value}</strong></li>`
      )
      .join('');
  }

  private updateSovereignLayeredDiagnostics(): void {
    const capabilityRows = [
      ['WebGPU', this.capabilityReport.webgpuSupported ? 'Yes' : 'No'],
      ['Runtime path', this.runtimeReport.path],
      [
        'Visible lane',
        'Stable layered preview'
      ],
      [
        'Storage research',
        this.capabilityReport.requiredFeaturesAvailable ? 'Ready' : 'Unavailable'
      ],
      [
        'Storage runtime',
        this.runtimeReport.storageRuntimeReady ? 'Initialized' : this.runtimeReport.storageError ? 'Error' : 'Idle'
      ],
      [
        'Storage render',
        this.debugViewSelect.value === 'final'
          ? 'Parked in final mode'
          : this.runtimeReport.storageRenderActive
            ? 'Debug view active'
            : 'Not ready'
      ],
      [
        'Storage compute',
        this.runtimeReport.storageComputeReady ? 'Prepared' : 'Not prepared'
      ],
      [
        'Shader modules',
        String(this.runtimeReport.storageShaderModuleCount)
      ],
      [
        'Pipelines',
        String(this.runtimeReport.storagePipelineCount)
      ],
      [
        'Storage buffers',
        String(this.runtimeReport.storageBufferCount)
      ],
      ['Fallback', this.capabilityReport.fallbackMode],
      [
        'Active preset',
        `${this.runtimeReport.activePresetLabel} (${this.runtimeReport.activePresetId})`
      ],
      [
        'Preset objective',
        getExperimentPresetById(this.runtimeReport.activePresetId)?.objective ?? 'Unknown'
      ],
      [
        'Champion',
        `K${this.runtimeReport.champion.layerBudget} / tile ${this.runtimeReport.champion.tileSize}`
      ],
      [
        'Retention law',
        this.runtimeReport.champion.retentionMode
      ],
      [
        'Tail mode',
        this.runtimeReport.champion.tailMode
      ],
      [
        'Active tail mode',
        this.runtimeReport.effectiveTailMode
      ],
      [
        'Surface gain',
        `${this.runtimeReport.champion.surfaceColorGain.toFixed(2)}`
      ],
      [
        'Storage memory',
        this.runtimeReport.storageRuntimeReady
          ? `${(this.runtimeReport.allocatedStorageBytes / (1024 * 1024)).toFixed(2)} MB allocated`
          : this.runtimeReport.estimatedMemoryLayout
            ? `${(this.runtimeReport.estimatedMemoryLayout.estimatedBytes / (1024 * 1024)).toFixed(2)} MB estimated`
            : 'Unknown'
      ]
    ];

    this.capabilityList.innerHTML = capabilityRows
      .map(
        ([label, value]) =>
          `<li><span class="stats-label">${label}</span><strong>${value}</strong></li>`
      )
      .join('');

    const analysis = this.currentAsset
      ? this.renderer.getTransparencySceneAnalysis(this.currentAsset.root)
      : EMPTY_SCENE_ANALYSIS;

    const debugView = this.renderer.getSovereignLayeredDebugView();
    const analysisRows = getAnalysisRows(analysis, debugView);
    this.sceneAnalysisList.innerHTML = analysisRows
      .map(
        ([label, value]) =>
          `<li><span class="stats-label">${label}</span><strong>${value}</strong></li>`
      )
      .join('');
  }

  private updateSceneActionState(): void {
    const hasScene = this.currentAsset !== null;
    this.unloadButton.disabled = !hasScene;
  }

  private updateBenchmarkDetails(): void {
    const scene = getBenchmarkSceneById(this.selectedBenchmarkId);
    this.benchmarkDescription.textContent = scene.description;
    this.benchmarkFocusList.innerHTML = scene.focusAreas
      .map((item: string) => `<li>${item}</li>`)
      .join('');
  }

  private addKeyLight(): void {
    const key = new DirectionalLight(new Color('#ffffff'), 1.9);
    key.position.set(4, 6, 5);
    this.renderer.scene.add(key);
  }

  private onResize = (): void => {
    const { clientWidth, clientHeight } = this.canvasHost;
    this.renderer.setSize(clientWidth, clientHeight);
  };

  private animate = (): void => {
    const now = performance.now();
    this.frameMetrics.push(now - this.lastFrameTime);
    this.lastFrameTime = now;
    this.renderer.render();
    this.updateRuntimeStats(this.renderer.collectRuntimeStats());
    this.animationHandle = window.requestAnimationFrame(this.animate);
  };

  private async runLifecycleStress(): Promise<void> {
    this.stressIteration = 0;

    for (let iteration = 1; iteration <= 24; iteration += 1) {
      if (!this.stressRunning) {
        break;
      }

      this.stressIteration = iteration;
      const scene = buildStressScene(iteration);
      const asset: LoadedSceneAsset = {
        label: `Stress ${iteration}: ${scene.label}`,
        root: scene.createRoot(),
        dispose() {
          disposeObjectTree(asset.root);
        }
      };

      this.setCurrentAsset(asset);
      await wait(120);
    }
  }

  dispose(): void {
    window.cancelAnimationFrame(this.animationHandle);
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
  }
}

function disposeObjectTree(root: Object3D): void {
  root.traverse((object: Object3D) => {
    if (!(object instanceof Mesh)) {
      return;
    }

    object.geometry.dispose();

    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      disposeMaterialTextures(material);
      material.dispose();
    }
  });
}

function disposeMaterialTextures(material: Material): void {
  const keys = [
    'map',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'clearcoatMap',
    'clearcoatNormalMap',
    'clearcoatRoughnessMap',
    'displacementMap',
    'emissiveMap',
    'envMap',
    'iridescenceMap',
    'iridescenceThicknessMap',
    'lightMap',
    'metalnessMap',
    'normalMap',
    'roughnessMap',
    'sheenColorMap',
    'sheenRoughnessMap',
    'specularColorMap',
    'specularIntensityMap',
    'thicknessMap',
    'transmissionMap'
  ] as const;

  const materialRecord = material as unknown as Record<string, unknown>;

  for (const key of keys) {
    const maybeTexture = materialRecord[key];
    if (maybeTexture instanceof Texture) {
      maybeTexture.dispose();
    }
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function buildStressScene(iteration: number): BenchmarkSceneDefinition {
  return BENCHMARK_SCENES[iteration % BENCHMARK_SCENES.length];
}

function formatMetric(value: number): string {
  return value > 0 ? value.toFixed(2) : '0.00';
}

function parseStudioUrlState(search: string): {
  scene: BenchmarkSceneId;
  mode: AvailableRenderMode;
  preset: SovereignLayeredExperimentPresetId;
  debugView: SovereignLayeredDebugView;
  hideUi: boolean;
} {
  const params = new URLSearchParams(search);
  const requestedScene = params.get('scene');
  const requestedMode = params.get('mode');
  const requestedPreset = params.get('preset');
  const requestedDebugView = params.get('debug');
  const ui = params.get('ui');

  const scene = BENCHMARK_SCENES.some((entry) => entry.id === requestedScene)
    ? (requestedScene as BenchmarkSceneId)
    : 'mixed-transmission';
  const mode = RENDER_MODES.some((entry) => entry.id === requestedMode)
    ? (requestedMode as AvailableRenderMode)
    : 'standard';
  const preset = getExperimentPresetById(
    (requestedPreset as SovereignLayeredExperimentPresetId) ??
      DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID
  )
    ? (requestedPreset as SovereignLayeredExperimentPresetId)
    : DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID;
  const debugView = DEBUG_VIEWS.some((entry) => entry.id === requestedDebugView)
    ? (requestedDebugView as SovereignLayeredDebugView)
    : 'final';

  return {
    scene,
    mode,
    preset,
    debugView,
    hideUi: ui === '0'
  };
}

function getExperimentPresetById(
  presetId: SovereignLayeredExperimentPresetId
): SovereignLayeredExperimentPreset | undefined {
  return SOVEREIGN_LAYERED_EXPERIMENT_PRESET_LIST.find((preset) => preset.id === presetId);
}

function getAnalysisRows(
  analysis: TransparencySceneAnalysis,
  debugView: SovereignLayeredDebugView
): Array<[string, string]> {
  const baseRows: Array<[string, string]> = [
    ['Transparent meshes', String(analysis.transparentMeshCount)],
    ['Supported transparent', String(analysis.supportedTransparentMeshCount)],
    ['Unsupported transparent', String(analysis.unsupportedTransparentMeshCount)]
  ];

  switch (debugView) {
    case 'layer-count':
      return [
        ...baseRows,
        ['Estimated front layers', String(analysis.estimatedFrontLayerOccupancy)],
        ['Estimated tail meshes', String(analysis.estimatedTailMeshCount)]
      ];
    case 'unsupported-mask':
      return [
        ...baseRows,
        [
          'Unsupported reasons',
          analysis.unsupportedMaterialReasons.join(' | ') || 'None'
        ]
      ];
    case 'top-k-occupancy':
      return [
        ...baseRows,
        ['Top-K occupancy', String(analysis.estimatedFrontLayerOccupancy)]
      ];
    case 'tail-residual':
      return [
        ...baseRows,
        ['Tail residual', String(analysis.estimatedTailMeshCount)]
      ];
    case 'refraction-surrogate':
      return [
        ...baseRows,
        ['Transmission meshes', String(analysis.transmissionMeshCount)],
        [
          'Material families',
          analysis.supportedMaterialFamilies.join(', ') || 'None'
        ]
      ];
    case 'final':
    default:
      return [
        ...baseRows,
        ['Transmission meshes', String(analysis.transmissionMeshCount)],
        [
          'Families',
          analysis.supportedMaterialFamilies.join(', ') || 'None'
        ]
      ];
  }
}
