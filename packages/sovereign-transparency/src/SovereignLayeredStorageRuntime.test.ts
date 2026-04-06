import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, PerspectiveCamera, Scene, SphereGeometry } from 'three';
import { SOVEREIGN_LAYERED_V1_CHAMPION } from './layering/champion';
import { SovereignLayeredStorageRuntime } from './SovereignLayeredStorageRuntime';

describe('SovereignLayeredStorageRuntime', () => {
  it('reports storage runtime metadata and memory layout', () => {
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);
    const layout = runtime.createMemoryLayout(1920, 1080);
    const report = runtime.getRuntimeReport(layout);

    expect(report.path).toBe('webgl-preview');
    expect(report.storageRenderActive).toBe(false);
    expect(report.storageComputeReady).toBe(false);
    expect(report.champion.layerBudget).toBe(2);
    expect(report.storageRuntimeReady).toBe(false);
    expect(report.storagePipelineCount).toBe(0);
    expect(report.storageBufferCount).toBe(0);
    expect(report.allocatedStorageBytes).toBe(0);
    expect(layout.tilesX).toBe(320);
    expect(layout.tilesY).toBe(180);
    expect(layout.estimatedBytes).toBeGreaterThan(0);
  });

  it('updates the storage champion and derived layout when experiments change', () => {
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);

    runtime.setChampion({
      ...SOVEREIGN_LAYERED_V1_CHAMPION,
      tileSize: 24,
      transmissionGain: 1.3,
      surfaceColorGain: 1.6
    });

    const layout = runtime.createMemoryLayout(1920, 1080);
    const report = runtime.getRuntimeReport(layout);

    expect(report.champion.tileSize).toBe(24);
    expect(report.champion.transmissionGain).toBe(1.3);
    expect(report.champion.surfaceColorGain).toBe(1.6);
    expect(layout.tileSize).toBe(24);
    expect(layout.tilesX).toBe(80);
  });

  it('creates shader modules for both kernels', () => {
    const created: Array<{ label?: string; code: string }> = [];
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);

    runtime.initialize({
      createShaderModule(descriptor) {
        created.push(descriptor);
        return { ok: true, label: descriptor.label };
      },
      createBuffer() {
        return { ok: true };
      },
      createTexture() {
        return {
          createView() {
            return { ok: true };
          }
        };
      },
      createBindGroupLayout() {
        return { ok: true };
      },
      createPipelineLayout() {
        return { ok: true };
      },
      createComputePipeline() {
        return { ok: true };
      },
      createBindGroup() {
        return { ok: true };
      },
      createCommandEncoder() {
        return {
          beginComputePass() {
            return {
              setPipeline() {},
              setBindGroup() {},
              dispatchWorkgroups() {},
              end() {}
            };
          },
          finish() {
            return { ok: true };
          }
        };
      },
      queue: {
        submit() {},
        writeBuffer() {}
      }
    });

    expect(created).toHaveLength(2);
    expect(created[0].label).toContain('Insert');
    expect(created[1].label).toContain('Resolve');
  });

  it('bootstraps and marks the storage runtime as ready', async () => {
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);

    const ready = await runtime.bootstrap({
      hasWebGpu: () => true,
      requestAdapter: async () => ({
        requestDevice: async () => ({
          createShaderModule(descriptor) {
            return { label: descriptor.label };
          },
          createBuffer(descriptor) {
            return { label: descriptor.label, size: descriptor.size };
          },
          createTexture() {
            return {
              createView() {
                return { ok: true };
              }
            };
          },
          createBindGroupLayout() {
            return { ok: true };
          },
          createPipelineLayout() {
            return { ok: true };
          },
          createComputePipeline() {
            return { ok: true };
          },
          createBindGroup() {
            return { ok: true };
          },
          createCommandEncoder() {
            return {
              beginComputePass() {
                return {
                  setPipeline() {},
                  setBindGroup() {},
                  dispatchWorkgroups() {},
                  end() {}
                };
              },
              finish() {
                return { ok: true };
              }
            };
          },
          queue: {
            submit() {},
            writeBuffer() {}
          }
        })
      })
    });

    const report = runtime.getRuntimeReport(runtime.createMemoryLayout(800, 600));
    expect(ready).toBe(true);
    expect(report.path).toBe('webgpu-storage-runtime');
    expect(report.storageRenderActive).toBe(false);
    expect(report.storageComputeReady).toBe(false);
    expect(report.storageRuntimeReady).toBe(true);
    expect(report.storageShaderModuleCount).toBe(2);
    expect(report.storagePipelineCount).toBe(0);
    expect(report.storageBufferCount).toBe(0);
    expect(report.allocatedStorageBytes).toBe(0);
    expect(report.storageError).toBeNull();
  });

  it('allocates storage buffers once a layout is prepared', async () => {
    const buffers: Array<{ label?: string; size: number }> = [];
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);
    const layout = runtime.createMemoryLayout(640, 360);

    const ready = await runtime.bootstrap({
      hasWebGpu: () => true,
      requestAdapter: async () => ({
        requestDevice: async () => ({
          createShaderModule(descriptor) {
            return { label: descriptor.label };
          },
          createBuffer(descriptor) {
            const buffer = { label: descriptor.label, size: descriptor.size };
            buffers.push(buffer);
            return buffer;
          },
          createTexture() {
            return {
              createView() {
                return { ok: true };
              }
            };
          },
          createBindGroupLayout() {
            return { ok: true };
          },
          createPipelineLayout() {
            return { ok: true };
          },
          createComputePipeline() {
            return { ok: true };
          },
          createBindGroup() {
            return { ok: true };
          },
          createCommandEncoder() {
            return {
              beginComputePass() {
                return {
                  setPipeline() {},
                  setBindGroup() {},
                  dispatchWorkgroups() {},
                  end() {}
                };
              },
              finish() {
                return { ok: true };
              }
            };
          },
          queue: {
            submit() {},
            writeBuffer() {}
          }
        })
      })
    });

    expect(ready).toBe(true);
    expect(runtime.prepareResources(layout)).toBe(true);

    const report = runtime.getRuntimeReport(layout);
    expect(buffers).toHaveLength(6);
    expect(report.storageRenderActive).toBe(false);
    expect(report.storageComputeReady).toBe(true);
    expect(report.storagePipelineCount).toBe(2);
    expect(report.storageBufferCount).toBe(6);
    expect(report.allocatedStorageBytes).toBeGreaterThan(layout.estimatedBytes);
  });

  it('encodes and submits a compute frame once compute state is prepared', async () => {
    const submitted: unknown[][] = [];
    const dispatched: Array<[number, number, number]> = [];
    let copied = 0;
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);
    const layout = runtime.createMemoryLayout(320, 180);

    const ready = await runtime.bootstrap({
      hasWebGpu: () => true,
      requestAdapter: async () => ({
        requestDevice: async () => ({
          createShaderModule(descriptor) {
            return { label: descriptor.label };
          },
          createBuffer(descriptor) {
            return { label: descriptor.label, size: descriptor.size };
          },
          createTexture() {
            return {
              createView() {
                return { ok: true };
              }
            };
          },
          createBindGroupLayout() {
            return { ok: true };
          },
          createPipelineLayout() {
            return { ok: true };
          },
          createComputePipeline(descriptor) {
            return { label: descriptor.label };
          },
          createBindGroup(descriptor) {
            return { label: descriptor.label };
          },
          createCommandEncoder() {
            return {
              beginComputePass() {
                return {
                  setPipeline() {},
                  setBindGroup() {},
                  dispatchWorkgroups(x, y = 1, z = 1) {
                    dispatched.push([x, y, z]);
                  },
                  end() {}
                };
              },
              copyTextureToBuffer() {
                copied += 1;
              },
              finish() {
                return { ok: true };
              }
            };
          },
          queue: {
            submit(commandBuffers) {
              submitted.push(commandBuffers);
            },
            writeBuffer() {}
          }
        })
      })
    });

    expect(ready).toBe(true);
    expect(runtime.prepareResources(layout)).toBe(true);
    expect(runtime.runComputeFrame()).toBe(true);
    expect(dispatched).toHaveLength(2);
    expect(submitted).toHaveLength(1);
    expect(copied).toBe(1);
  });

  it('skips readback copy while the previous readback is still pending', async () => {
    const submitted: unknown[][] = [];
    let copied = 0;
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);
    const layout = runtime.createMemoryLayout(320, 180);

    const ready = await runtime.bootstrap({
      hasWebGpu: () => true,
      requestAdapter: async () => ({
        requestDevice: async () => ({
          createShaderModule(descriptor) {
            return { label: descriptor.label };
          },
          createBuffer(descriptor) {
            return { label: descriptor.label, size: descriptor.size };
          },
          createTexture() {
            return {
              createView() {
                return { ok: true };
              }
            };
          },
          createBindGroupLayout() {
            return { ok: true };
          },
          createPipelineLayout() {
            return { ok: true };
          },
          createComputePipeline(descriptor) {
            return { label: descriptor.label };
          },
          createBindGroup(descriptor) {
            return { label: descriptor.label };
          },
          createCommandEncoder() {
            return {
              beginComputePass() {
                return {
                  setPipeline() {},
                  setBindGroup() {},
                  dispatchWorkgroups() {},
                  end() {}
                };
              },
              copyTextureToBuffer() {
                copied += 1;
              },
              finish() {
                return { ok: true };
              }
            };
          },
          queue: {
            submit(commandBuffers) {
              submitted.push(commandBuffers);
            },
            writeBuffer() {}
          }
        })
      })
    });

    expect(ready).toBe(true);
    expect(runtime.prepareResources(layout)).toBe(true);
    (runtime as unknown as { readbackPending: boolean }).readbackPending = true;
    expect(runtime.runComputeFrame()).toBe(true);
    expect(submitted).toHaveLength(1);
    expect(copied).toBe(0);
  });

  it('uploads a collected scene submission into the storage buffers', async () => {
    const writes: Array<{ offset: number; byteLength: number }> = [];
    const runtime = new SovereignLayeredStorageRuntime(SOVEREIGN_LAYERED_V1_CHAMPION);
    const layout = runtime.createMemoryLayout(320, 180);
    const scene = new Scene();
    const mesh = new Mesh(
      new SphereGeometry(0.5, 16, 16),
      new MeshPhysicalMaterial({
        color: '#f2b8ff',
        transmission: 0.95,
        roughness: 0.12,
        thickness: 0.3
      })
    );
    scene.add(mesh);
    const camera = new PerspectiveCamera(55, 320 / 180, 0.01, 50);
    camera.position.set(0, 0, 4);
    camera.lookAt(0, 0, 0);

    const ready = await runtime.bootstrap({
      hasWebGpu: () => true,
      requestAdapter: async () => ({
        requestDevice: async () => ({
          createShaderModule(descriptor) {
            return { label: descriptor.label };
          },
          createBuffer(descriptor) {
            return { label: descriptor.label, size: descriptor.size };
          },
          createTexture() {
            return {
              createView() {
                return { ok: true };
              }
            };
          },
          createBindGroupLayout() {
            return { ok: true };
          },
          createPipelineLayout() {
            return { ok: true };
          },
          createComputePipeline(descriptor) {
            return { label: descriptor.label };
          },
          createBindGroup(descriptor) {
            return { label: descriptor.label };
          },
          createCommandEncoder() {
            return {
              beginComputePass() {
                return {
                  setPipeline() {},
                  setBindGroup() {},
                  dispatchWorkgroups() {},
                  end() {}
                };
              },
              finish() {
                return { ok: true };
              }
            };
          },
          queue: {
            submit() {},
            writeBuffer(_buffer, offset, data) {
              const byteLength =
                data instanceof ArrayBuffer ? data.byteLength : data.byteLength;
              writes.push({ offset, byteLength });
            }
          }
        })
      })
    });

    expect(ready).toBe(true);
    expect(runtime.prepareResources(layout)).toBe(true);
    expect(runtime.submitScene(scene, camera)).toBe(true);
    expect(writes).toHaveLength(3);
    expect(writes[0].byteLength).toBeGreaterThan(0);
    expect(writes[1].byteLength).toBeGreaterThan(0);
    expect(writes[2].byteLength).toBe(24);
  });
});
