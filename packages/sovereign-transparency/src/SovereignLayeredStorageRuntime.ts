import { DEFAULT_SOVEREIGN_LAYERED_OPTIONS } from './defaults';
import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';
import {
  DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID,
  SOVEREIGN_LAYERED_EXPERIMENT_PRESETS
} from './layering/experimentPresets';
import {
  collectSovereignLayeredStorageSubmission,
  type SovereignLayeredStorageSubmission
} from './SovereignLayeredStorageCollector';
import { generateSovereignLayeredStorageKernelSources } from './SovereignLayeredStorageShaders';
import type { Object3D, PerspectiveCamera } from 'three';
import type {
  SovereignLayeredChampionConfig,
  SovereignLayeredRuntimeReport,
  SovereignLayeredStorageKernelSources,
  SovereignLayeredStorageMemoryLayout
} from './types';

interface ShaderModuleDescriptorLike {
  label?: string;
  code: string;
}

interface StorageRuntimeDeviceDescriptorLike {
  requiredFeatures?: Iterable<GPUFeatureName>;
}

interface StorageBufferDescriptorLike {
  label?: string;
  size: number;
  usage: number;
  mappedAtCreation?: boolean;
}

interface StorageTextureDescriptorLike {
  label?: string;
  size: {
    width: number;
    height: number;
    depthOrArrayLayers: number;
  };
  format: GPUTextureFormat | string;
  usage: number;
}

interface StorageTextureViewLike {}

interface StorageBindGroupLayoutDescriptorLike {
  label?: string;
  entries: Array<{
    binding: number;
    visibility: number;
    buffer?: {
      type?: 'storage' | 'read-only-storage';
    };
    storageTexture?: {
      access: 'write-only';
      format: string;
      viewDimension: '2d';
    };
  }>;
}

interface StoragePipelineLayoutDescriptorLike {
  label?: string;
  bindGroupLayouts: unknown[];
}

interface StorageComputePipelineDescriptorLike {
  label?: string;
  layout: unknown;
  compute: {
    module: unknown;
    entryPoint: string;
  };
}

interface StorageBindGroupDescriptorLike {
  label?: string;
  layout: unknown;
  entries: Array<{
    binding: number;
    resource: unknown;
  }>;
}

interface StorageCommandEncoderDescriptorLike {
  label?: string;
}

interface StorageComputePassDescriptorLike {
  label?: string;
}

interface StorageComputePassLike {
  setPipeline(pipeline: unknown): void;
  setBindGroup(index: number, bindGroup: unknown): void;
  dispatchWorkgroups(x: number, y?: number, z?: number): void;
  end(): void;
}

interface StorageCommandEncoderLike {
  beginComputePass(descriptor?: StorageComputePassDescriptorLike): StorageComputePassLike;
  copyTextureToBuffer?(source: unknown, destination: unknown, copySize: unknown): void;
  finish(): unknown;
}

interface StorageQueueLike {
  submit(commandBuffers: unknown[]): void;
  writeBuffer(
    buffer: unknown,
    bufferOffset: number,
    data: BufferSource,
    dataOffset?: number,
    size?: number
  ): void;
}

export interface StorageRuntimeDeviceLike {
  createShaderModule(descriptor: ShaderModuleDescriptorLike): unknown;
  createBuffer(descriptor: StorageBufferDescriptorLike): unknown;
  createTexture(descriptor: StorageTextureDescriptorLike): StorageRuntimeTextureLike;
  createBindGroupLayout(descriptor: StorageBindGroupLayoutDescriptorLike): unknown;
  createPipelineLayout(descriptor: StoragePipelineLayoutDescriptorLike): unknown;
  createComputePipeline(descriptor: StorageComputePipelineDescriptorLike): unknown;
  createBindGroup(descriptor: StorageBindGroupDescriptorLike): unknown;
  createCommandEncoder(descriptor?: StorageCommandEncoderDescriptorLike): StorageCommandEncoderLike;
  queue: StorageQueueLike;
}

export interface StorageRuntimeTextureLike {
  createView(): StorageTextureViewLike;
}

export interface StorageRuntimeAdapterLike {
  requestDevice(
    options?: StorageRuntimeDeviceDescriptorLike
  ): Promise<StorageRuntimeDeviceLike>;
}

export interface StorageRuntimeBootstrapProbe {
  hasWebGpu(): boolean;
  requestAdapter(): Promise<StorageRuntimeAdapterLike | null>;
}

export interface SovereignLayeredStorageRuntimeArtifacts {
  insertModule: unknown;
  resolveModule: unknown;
}

export interface SovereignLayeredStorageRuntimeResources {
  candidateBuffer: unknown;
  tileRangeBuffer: unknown;
  topKBuffer: unknown;
  tailBuffer: unknown;
  statsBuffer: unknown;
  readbackBuffer: unknown | null;
  allocatedBytes: number;
  bufferCount: number;
}

export interface SovereignLayeredStorageRuntimeComputeState {
  insertPipeline: unknown;
  resolvePipeline: unknown;
  insertBindGroup: unknown;
  resolveBindGroup: unknown;
  outputTexture: unknown;
  outputView: unknown;
  insertDispatchWidth: number;
  insertDispatchHeight: number;
  resolveDispatchWidth: number;
  resolveDispatchHeight: number;
  pipelineCount: number;
}

export class SovereignLayeredStorageRuntime {
  readonly label = 'Sovereign Layered Storage Runtime';
  private champion: SovereignLayeredChampionConfig;
  private device: StorageRuntimeDeviceLike | null = null;
  private artifacts: SovereignLayeredStorageRuntimeArtifacts | null = null;
  private resources: SovereignLayeredStorageRuntimeResources | null = null;
  private computeState: SovereignLayeredStorageRuntimeComputeState | null = null;
  private pendingLayout: SovereignLayeredStorageMemoryLayout | null = null;
  private lastError: string | null = null;
  private latestResolvedOutput:
    | {
        data: Uint8Array;
        width: number;
        height: number;
      }
    | null = null;
  private readbackPending = false;

  constructor(champion: SovereignLayeredChampionConfig = SOVEREIGN_LAYERED_V1_CHAMPION) {
    this.champion = { ...champion };
  }

  setChampion(champion: SovereignLayeredChampionConfig): void {
    this.champion = { ...champion };
    this.latestResolvedOutput = null;
    this.readbackPending = false;

    if (!this.device) {
      return;
    }

    this.destroyComputeState();
    this.destroyResources();
    this.artifacts = this.initialize(this.device);

    if (this.pendingLayout) {
      this.resources = this.createStorageResources(this.device, this.pendingLayout);
      this.computeState = this.createComputeState(this.device, this.pendingLayout);
    }
  }

  getRequiredFeatures(): GPUFeatureName[] {
    return [];
  }

  getKernelSources(): SovereignLayeredStorageKernelSources {
    return generateSovereignLayeredStorageKernelSources(this.champion);
  }

  getRuntimeReport(
    estimatedMemoryLayout: SovereignLayeredStorageMemoryLayout | null = null
  ): SovereignLayeredRuntimeReport {
    const defaultPreset =
      SOVEREIGN_LAYERED_EXPERIMENT_PRESETS[
        DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID
      ];
    return {
      path: this.artifacts ? 'webgpu-storage-runtime' : 'webgl-preview',
      activePresetId: defaultPreset.id,
      activePresetLabel: defaultPreset.label,
      champion: { ...this.champion },
      activeOptions: {
        ...DEFAULT_SOVEREIGN_LAYERED_OPTIONS,
        layerBudget: this.champion.layerBudget,
        tileSize: this.champion.tileSize,
        tailMode: this.champion.tailMode,
        transmissionMode: this.champion.transmissionMode
      },
      effectiveTailMode: this.champion.tailMode,
      storageRenderActive: false,
      storageComputeReady: this.computeState !== null,
      storageRuntimeReady: this.artifacts !== null,
      storageShaderModuleCount: this.artifacts ? 2 : 0,
      storagePipelineCount: this.computeState?.pipelineCount ?? 0,
      storageBufferCount: this.resources?.bufferCount ?? 0,
      allocatedStorageBytes: this.resources?.allocatedBytes ?? 0,
      storageError: this.lastError,
      estimatedMemoryLayout
    };
  }

  getLatestResolvedOutput():
    | {
        data: Uint8Array;
        width: number;
        height: number;
      }
    | null {
    return this.latestResolvedOutput;
  }

  createMemoryLayout(width: number, height: number): SovereignLayeredStorageMemoryLayout {
    const safeWidth = Math.max(1, Math.floor(width));
    const safeHeight = Math.max(1, Math.floor(height));
    const tilesX = Math.ceil(safeWidth / this.champion.tileSize);
    const tilesY = Math.ceil(safeHeight / this.champion.tileSize);
    const fragmentStrideBytes = 32;
    const tileRangeStrideBytes = 16;
    const candidateBudgetPerTile = Math.max(this.champion.layerBudget * 6, 12);
    const bytesPerTile =
      fragmentStrideBytes * (this.champion.layerBudget + 1 + candidateBudgetPerTile) +
      tileRangeStrideBytes;
    const estimatedBytes = tilesX * tilesY * bytesPerTile;

    return {
      width: safeWidth,
      height: safeHeight,
      tilesX,
      tilesY,
      tileSize: this.champion.tileSize,
      layerBudget: this.champion.layerBudget,
      fragmentStrideBytes,
      tileRangeStrideBytes,
      candidateBudgetPerTile,
      bytesPerTile,
      estimatedBytes
    };
  }

  initialize(device: StorageRuntimeDeviceLike): SovereignLayeredStorageRuntimeArtifacts {
    const kernels = this.getKernelSources();
    return {
      insertModule: device.createShaderModule({
        label: 'Sovereign Layered Insert WGSL',
        code: kernels.insertWGSL
      }),
      resolveModule: device.createShaderModule({
        label: 'Sovereign Layered Resolve WGSL',
        code: kernels.resolveWGSL
      })
    };
  }

  prepareResources(layout: SovereignLayeredStorageMemoryLayout): boolean {
    this.pendingLayout = layout;

    if (!this.device) {
      return false;
    }

    this.destroyResources();
    this.resources = this.createStorageResources(this.device, layout);
    this.computeState = this.createComputeState(this.device, layout);
    return true;
  }

  submitScene(root: Object3D, camera: PerspectiveCamera): boolean {
    if (!this.pendingLayout || !this.device || !this.resources) {
      return false;
    }

    const submission = collectSovereignLayeredStorageSubmission(
      root,
      camera,
      this.pendingLayout,
      this.champion
    );

    return this.submitSubmission(submission);
  }

  submitSubmission(submission: SovereignLayeredStorageSubmission): boolean {
    if (!this.pendingLayout || !this.device || !this.resources) {
      return false;
    }

    this.device.queue.writeBuffer(
      this.resources.candidateBuffer,
      0,
      submission.rawCandidateData as unknown as BufferSource
    );
    this.device.queue.writeBuffer(
      this.resources.tileRangeBuffer,
      0,
      submission.tileRangeData as unknown as BufferSource
    );
    this.device.queue.writeBuffer(
      this.resources.statsBuffer,
      0,
      new Uint32Array([
        submission.rawCandidateData.length / Math.max(1, this.pendingLayout.fragmentStrideBytes / 4),
        submission.submittedTileCount,
        submission.submittedFragmentCount,
        submission.meshCount,
        this.pendingLayout.tilesX * this.pendingLayout.tilesY,
        this.pendingLayout.candidateBudgetPerTile
      ])
    );
    return true;
  }

  async bootstrap(
    probe: StorageRuntimeBootstrapProbe = createBrowserStorageProbe()
  ): Promise<boolean> {
    if (!probe.hasWebGpu()) {
      this.artifacts = null;
      this.lastError = 'WebGPU is unavailable.';
      return false;
    }

    const adapter = await probe.requestAdapter();
    if (!adapter) {
      this.artifacts = null;
      this.lastError = 'A WebGPU adapter could not be created.';
      return false;
    }

    try {
      const device = await adapter.requestDevice({
        requiredFeatures: this.getRequiredFeatures()
      });
      this.device = device;
      this.artifacts = this.initialize(device);
      if (this.pendingLayout) {
        this.resources = this.createStorageResources(device, this.pendingLayout);
        this.computeState = this.createComputeState(device, this.pendingLayout);
      }
      this.lastError = null;
      return true;
    } catch (error) {
      this.device = null;
      this.artifacts = null;
      this.destroyComputeState();
      this.destroyResources();
      this.lastError = error instanceof Error ? error.message : 'Unknown storage runtime error.';
      return false;
    }
  }

  runComputeFrame(): boolean {
    if (!this.device || !this.computeState || !this.pendingLayout) {
      return false;
    }

    const encoder = this.device.createCommandEncoder({
      label: 'Sovereign Layered Compute Encoder'
    });
    const insertPass = encoder.beginComputePass({
      label: 'Sovereign Layered Insert Pass'
    });
    insertPass.setPipeline(this.computeState.insertPipeline);
    insertPass.setBindGroup(0, this.computeState.insertBindGroup);
    insertPass.dispatchWorkgroups(
      this.computeState.insertDispatchWidth,
      this.computeState.insertDispatchHeight,
      1
    );
    insertPass.end();

    const resolvePass = encoder.beginComputePass({
      label: 'Sovereign Layered Resolve Pass'
    });
    resolvePass.setPipeline(this.computeState.resolvePipeline);
    resolvePass.setBindGroup(0, this.computeState.resolveBindGroup);
    resolvePass.dispatchWorkgroups(
      this.computeState.resolveDispatchWidth,
      this.computeState.resolveDispatchHeight,
      1
    );
    resolvePass.end();

    const readbackBytesPerRow = alignTo(this.pendingLayout.width * 4, 256);
    const copyTextureToBuffer = encoder.copyTextureToBuffer?.bind(encoder);
    const shouldReadback =
      !this.readbackPending &&
      !!this.resources?.readbackBuffer &&
      typeof copyTextureToBuffer === 'function';
    if (shouldReadback) {
      copyTextureToBuffer(
        { texture: this.computeState.outputTexture },
        {
          buffer: this.resources!.readbackBuffer,
          bytesPerRow: readbackBytesPerRow,
          rowsPerImage: this.pendingLayout.height
        },
        {
          width: this.pendingLayout.width,
          height: this.pendingLayout.height,
          depthOrArrayLayers: 1
        }
      );
    }

    this.device.queue.submit([encoder.finish()]);
    if (shouldReadback) {
      void this.captureResolvedOutput(this.pendingLayout, readbackBytesPerRow);
    }
    return true;
  }

  dispose(): void {
    this.device = null;
    this.artifacts = null;
    this.pendingLayout = null;
    this.lastError = null;
    this.latestResolvedOutput = null;
    this.readbackPending = false;
    this.destroyComputeState();
    this.destroyResources();
  }

  private createStorageResources(
    device: StorageRuntimeDeviceLike,
    layout: SovereignLayeredStorageMemoryLayout
  ): SovereignLayeredStorageRuntimeResources {
    const tileCount = layout.tilesX * layout.tilesY;
    const candidateBytes = alignTo(
      Math.max(16, tileCount * layout.candidateBudgetPerTile * layout.fragmentStrideBytes),
      16
    );
    const tileRangeBytes = alignTo(
      Math.max(16, tileCount * layout.tileRangeStrideBytes),
      16
    );
    const topKBytes = alignTo(
      Math.max(16, tileCount * layout.layerBudget * layout.fragmentStrideBytes),
      16
    );
    const tailBytes = alignTo(Math.max(16, tileCount * layout.fragmentStrideBytes), 16);
    const statsBytes = 256;
    const usage = getStorageBufferUsageFlags();
    const readbackBytesPerRow = alignTo(layout.width * 4, 256);
    const readbackBytes = alignTo(readbackBytesPerRow * layout.height, 256);

    const candidateBuffer = device.createBuffer({
      label: 'Sovereign Layered Candidate Storage',
      size: candidateBytes,
      usage
    });
    const tileRangeBuffer = device.createBuffer({
      label: 'Sovereign Layered Tile Range Storage',
      size: tileRangeBytes,
      usage
    });
    const topKBuffer = device.createBuffer({
      label: 'Sovereign Layered Top-K Storage',
      size: topKBytes,
      usage
    });
    const tailBuffer = device.createBuffer({
      label: 'Sovereign Layered Tail Storage',
      size: tailBytes,
      usage
    });
    const statsBuffer = device.createBuffer({
      label: 'Sovereign Layered Runtime Stats',
      size: statsBytes,
      usage
    });
    const readbackBuffer = canCreateReadbackBuffer()
      ? device.createBuffer({
          label: 'Sovereign Layered Output Readback',
          size: readbackBytes,
          usage: getReadbackBufferUsageFlags()
        })
      : null;

    return {
      candidateBuffer,
      tileRangeBuffer,
      topKBuffer,
      tailBuffer,
      statsBuffer,
      readbackBuffer,
      allocatedBytes:
        candidateBytes +
        tileRangeBytes +
        topKBytes +
        tailBytes +
        statsBytes +
        (readbackBuffer ? readbackBytes : 0),
      bufferCount: readbackBuffer ? 6 : 5
    };
  }

  private destroyResources(): void {
    if (!this.resources) {
      return;
    }

    destroyBufferLike(this.resources.candidateBuffer);
    destroyBufferLike(this.resources.tileRangeBuffer);
    destroyBufferLike(this.resources.topKBuffer);
    destroyBufferLike(this.resources.tailBuffer);
    destroyBufferLike(this.resources.statsBuffer);
    destroyBufferLike(this.resources.readbackBuffer);
    this.resources = null;
  }

  private createComputeState(
    device: StorageRuntimeDeviceLike,
    layout: SovereignLayeredStorageMemoryLayout
  ): SovereignLayeredStorageRuntimeComputeState | null {
    if (!this.artifacts || !this.resources) {
      return null;
    }

    const outputTexture = device.createTexture({
      label: 'Sovereign Layered Output Texture',
      size: {
        width: layout.width,
        height: layout.height,
        depthOrArrayLayers: 1
      },
      format: 'rgba8unorm',
      usage: getStorageTextureUsageFlags()
    });
    const outputView = outputTexture.createView();

    const insertLayout = device.createBindGroupLayout({
      label: 'Sovereign Layered Insert Bind Group Layout',
      entries: [
        {
          binding: 0,
          visibility: getComputeShaderStageFlag(),
          buffer: { type: 'read-only-storage' }
        },
        {
          binding: 1,
          visibility: getComputeShaderStageFlag(),
          buffer: { type: 'read-only-storage' }
        },
        {
          binding: 2,
          visibility: getComputeShaderStageFlag(),
          buffer: { type: 'storage' }
        },
        {
          binding: 3,
          visibility: getComputeShaderStageFlag(),
          buffer: { type: 'storage' }
        }
      ]
    });
    const resolveLayout = device.createBindGroupLayout({
      label: 'Sovereign Layered Resolve Bind Group Layout',
      entries: [
        {
          binding: 0,
          visibility: getComputeShaderStageFlag(),
          buffer: { type: 'read-only-storage' }
        },
        {
          binding: 1,
          visibility: getComputeShaderStageFlag(),
          buffer: { type: 'read-only-storage' }
        },
        {
          binding: 2,
          visibility: getComputeShaderStageFlag(),
          buffer: { type: 'read-only-storage' }
        },
        {
          binding: 3,
          visibility: getComputeShaderStageFlag(),
          storageTexture: {
            access: 'write-only',
            format: 'rgba8unorm',
            viewDimension: '2d'
          }
        }
      ]
    });

    const insertPipeline = device.createComputePipeline({
      label: 'Sovereign Layered Insert Pipeline',
      layout: device.createPipelineLayout({
        label: 'Sovereign Layered Insert Pipeline Layout',
        bindGroupLayouts: [insertLayout]
      }),
      compute: {
        module: this.artifacts.insertModule,
        entryPoint: 'main'
      }
    });
    const resolvePipeline = device.createComputePipeline({
      label: 'Sovereign Layered Resolve Pipeline',
      layout: device.createPipelineLayout({
        label: 'Sovereign Layered Resolve Pipeline Layout',
        bindGroupLayouts: [resolveLayout]
      }),
      compute: {
        module: this.artifacts.resolveModule,
        entryPoint: 'main'
      }
    });

    const insertBindGroup = device.createBindGroup({
      label: 'Sovereign Layered Insert Bind Group',
      layout: insertLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.resources.candidateBuffer }
        },
        {
          binding: 1,
          resource: { buffer: this.resources.tileRangeBuffer }
        },
        {
          binding: 2,
          resource: { buffer: this.resources.topKBuffer }
        },
        {
          binding: 3,
          resource: { buffer: this.resources.tailBuffer }
        }
      ]
    });
    const resolveBindGroup = device.createBindGroup({
      label: 'Sovereign Layered Resolve Bind Group',
      layout: resolveLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.resources.topKBuffer }
        },
        {
          binding: 1,
          resource: { buffer: this.resources.tailBuffer }
        },
        {
          binding: 2,
          resource: { buffer: this.resources.statsBuffer }
        },
        {
          binding: 3,
          resource: outputView
        }
      ]
    });

    return {
      insertPipeline,
      resolvePipeline,
      insertBindGroup,
      resolveBindGroup,
      outputTexture,
      outputView,
      insertDispatchWidth: layout.tilesX,
      insertDispatchHeight: layout.tilesY,
      resolveDispatchWidth: Math.ceil(layout.width / 8),
      resolveDispatchHeight: Math.ceil(layout.height / 8),
      pipelineCount: 2
    };
  }

  private destroyComputeState(): void {
    if (!this.computeState) {
      return;
    }

    destroyTextureLike(this.computeState.outputTexture);
    this.computeState = null;
  }

  private async captureResolvedOutput(
    layout: SovereignLayeredStorageMemoryLayout,
    bytesPerRow: number
  ): Promise<void> {
    if (
      this.readbackPending ||
      !this.resources?.readbackBuffer ||
      !canMapReadbackBuffer(this.resources.readbackBuffer)
    ) {
      return;
    }

    this.readbackPending = true;

    try {
      await this.resources.readbackBuffer.mapAsync(getMapReadFlag());
      const mappedRange = this.resources.readbackBuffer.getMappedRange();
      const mappedBytes = new Uint8Array(mappedRange);
      const rowBytes = layout.width * 4;
      const resolvedBytes = new Uint8Array(rowBytes * layout.height);

      for (let row = 0; row < layout.height; row += 1) {
        const sourceOffset = row * bytesPerRow;
        const targetOffset = row * rowBytes;
        resolvedBytes.set(
          mappedBytes.subarray(sourceOffset, sourceOffset + rowBytes),
          targetOffset
        );
      }

      this.latestResolvedOutput = {
        data: resolvedBytes,
        width: layout.width,
        height: layout.height
      };
      this.resources.readbackBuffer.unmap();
    } catch (error) {
      this.lastError =
        error instanceof Error ? error.message : 'Output readback failed.';
    } finally {
      this.readbackPending = false;
    }
  }
}

function alignTo(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

function getStorageBufferUsageFlags(): number {
  if (typeof GPUBufferUsage !== 'undefined') {
    return (
      GPUBufferUsage.STORAGE |
      GPUBufferUsage.COPY_DST |
      GPUBufferUsage.COPY_SRC
    );
  }

  return 0;
}

function destroyBufferLike(buffer: unknown): void {
  if (
    typeof buffer === 'object' &&
    buffer !== null &&
    'destroy' in buffer &&
    typeof buffer.destroy === 'function'
  ) {
    buffer.destroy();
  }
}

function destroyTextureLike(texture: unknown): void {
  if (
    typeof texture === 'object' &&
    texture !== null &&
    'destroy' in texture &&
    typeof texture.destroy === 'function'
  ) {
    texture.destroy();
  }
}

function getStorageTextureUsageFlags(): number {
  if (typeof GPUTextureUsage !== 'undefined') {
    return (
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_SRC
    );
  }

  return 0;
}

function getReadbackBufferUsageFlags(): number {
  if (typeof GPUBufferUsage !== 'undefined') {
    return GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ;
  }

  return 0;
}

function canCreateReadbackBuffer(): boolean {
  return typeof GPUBufferUsage === 'undefined' || 'MAP_READ' in GPUBufferUsage;
}

function canMapReadbackBuffer(
  buffer: unknown
): buffer is {
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
} {
  return (
    typeof buffer === 'object' &&
    buffer !== null &&
    'mapAsync' in buffer &&
    typeof buffer.mapAsync === 'function' &&
    'getMappedRange' in buffer &&
    typeof buffer.getMappedRange === 'function' &&
    'unmap' in buffer &&
    typeof buffer.unmap === 'function'
  );
}

function getMapReadFlag(): number {
  if (typeof GPUMapMode !== 'undefined') {
    return GPUMapMode.READ;
  }

  return 1;
}

function getComputeShaderStageFlag(): number {
  if (typeof GPUShaderStage !== 'undefined') {
    return GPUShaderStage.COMPUTE;
  }

  return 0;
}

function createBrowserStorageProbe(): StorageRuntimeBootstrapProbe {
  return {
    hasWebGpu(): boolean {
      return typeof navigator !== 'undefined' && 'gpu' in navigator;
    },
    async requestAdapter(): Promise<StorageRuntimeAdapterLike | null> {
      if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
        return null;
      }

      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        return null;
      }

      return {
        async requestDevice(
          options?: StorageRuntimeDeviceDescriptorLike
        ): Promise<StorageRuntimeDeviceLike> {
          const device = await adapter.requestDevice(options);
          return wrapBrowserDevice(device);
        }
      };
    }
  };
}

function wrapBrowserDevice(device: GPUDevice): StorageRuntimeDeviceLike {
  return {
    createShaderModule(descriptor) {
      return device.createShaderModule(descriptor);
    },
    createBuffer(descriptor) {
      return device.createBuffer(descriptor);
    },
    createTexture(descriptor) {
      return device.createTexture(descriptor as GPUTextureDescriptor);
    },
    createBindGroupLayout(descriptor) {
      return device.createBindGroupLayout(descriptor as GPUBindGroupLayoutDescriptor);
    },
    createPipelineLayout(descriptor) {
      return device.createPipelineLayout(descriptor as GPUPipelineLayoutDescriptor);
    },
    createComputePipeline(descriptor) {
      return device.createComputePipeline(descriptor as GPUComputePipelineDescriptor);
    },
    createBindGroup(descriptor) {
      return device.createBindGroup(descriptor as GPUBindGroupDescriptor);
    },
    createCommandEncoder(descriptor) {
      return device.createCommandEncoder(descriptor);
    },
    queue: {
      submit(commandBuffers) {
        device.queue.submit(commandBuffers as GPUCommandBuffer[]);
      },
      writeBuffer(buffer, bufferOffset, data, dataOffset, size) {
        device.queue.writeBuffer(
          buffer as GPUBuffer,
          bufferOffset,
          data,
          dataOffset,
          size
        );
      }
    }
  };
}
