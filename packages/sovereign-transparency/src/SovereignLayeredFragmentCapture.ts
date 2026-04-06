import {
  BackSide,
  Color,
  FrontSide,
  Mesh,
  MeshPhysicalMaterial,
  NearestFilter,
  NoBlending,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type Material,
  type PerspectiveCamera,
  type Side,
  type WebGLRenderer
} from 'three';
import { collectTransparentMeshSupport } from './classification';
import {
  buildSovereignLayeredStorageSubmission,
  createMaterialFragmentRecord,
  type SovereignLayeredStorageSubmission
} from './SovereignLayeredStorageCollector';
import type {
  LayeredFragmentRecord,
  SovereignLayeredChampionConfig,
  SovereignLayeredStorageMemoryLayout,
  TransparentMeshSupportEntry
} from './types';

const TILE_SAMPLE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.5],
  [0.2, 0.2],
  [0.8, 0.2],
  [0.2, 0.8],
  [0.8, 0.8]
];

interface CapturePass {
  side: Side;
  kind: 'front' | 'back';
}

interface TileCaptureAccumulator {
  coverage: number;
  depthSum: number;
  sampleCount: number;
}

interface MaterialCaptureShape {
  mesh: Mesh;
  material: MeshPhysicalMaterial;
}

export function buildCapturePasses(material: MeshPhysicalMaterial): CapturePass[] {
  if (material.transmission > 0 || material.thickness > 0) {
    return [
      { side: FrontSide, kind: 'front' },
      { side: BackSide, kind: 'back' }
    ];
  }

  return [{ side: FrontSide, kind: 'front' }];
}

export function decodePackedDepthRgb(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  return clamp01(rn + gn / 255 + bn / 65025);
}

export function captureSovereignLayeredStorageSubmission(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  layout: SovereignLayeredStorageMemoryLayout,
  champion: SovereignLayeredChampionConfig,
  supportEntries: TransparentMeshSupportEntry[] = collectTransparentMeshSupport(scene)
): SovereignLayeredStorageSubmission | null {
  const captureShapes = supportEntries
    .filter((entry) => entry.supported)
    .map((entry) => createMaterialCaptureShape(entry.mesh))
    .filter((shape): shape is MaterialCaptureShape => shape !== null);

  if (captureShapes.length === 0) {
    return null;
  }

  const renderTarget = new WebGLRenderTarget(layout.width, layout.height, {
    format: RGBAFormat,
    type: UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
    magFilter: NearestFilter,
    minFilter: NearestFilter
  });
  const captureMaterial = createCaptureMaterial(camera.near, camera.far);
  const pixelBuffer = new Uint8Array(layout.width * layout.height * 4);
  const tileFragments = new Map<number, LayeredFragmentRecord[]>();
  const allMeshes = collectAllMeshes(scene);
  const originalVisibility = new Map<Mesh, boolean>(
    allMeshes.map((mesh) => [mesh, mesh.visible])
  );
  const previousTarget = renderer.getRenderTarget();
  const previousClearAlpha = renderer.getClearAlpha();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousAutoClear = renderer.autoClear;
  const previousBackground = scene.background;
  let submittedFragmentCount = 0;

  try {
    renderer.autoClear = true;
    scene.background = null;

    for (const shape of captureShapes) {
      const passes = buildCapturePasses(shape.material);
      const originalMaterial = shape.mesh.material;

      for (const pass of passes) {
        for (const mesh of allMeshes) {
          mesh.visible = mesh === shape.mesh;
        }

        captureMaterial.side = pass.side;
        shape.mesh.material = captureMaterial;

        renderer.setRenderTarget(renderTarget);
        renderer.setClearColor(new Color('#000000'), 0);
        renderer.clear(true, true, true);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(
          renderTarget,
          0,
          0,
          layout.width,
          layout.height,
          pixelBuffer
        );

        const captured = extractTileFragmentsFromPixels(
          pixelBuffer,
          layout,
          shape.material,
          pass.kind
        );

        for (const [tileIndex, fragments] of captured) {
          const existing = tileFragments.get(tileIndex) ?? [];
          existing.push(...fragments);
          tileFragments.set(tileIndex, existing);
          submittedFragmentCount += fragments.length;
        }
      }

      shape.mesh.material = originalMaterial;
    }
  } finally {
    for (const mesh of allMeshes) {
      mesh.visible = originalVisibility.get(mesh) ?? true;
    }
    scene.background = previousBackground;
    renderer.setRenderTarget(previousTarget);
    renderer.autoClear = previousAutoClear;
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    renderTarget.dispose();
    captureMaterial.dispose();
  }

  return buildSovereignLayeredStorageSubmission(
    tileFragments,
    layout,
    champion,
    captureShapes.length,
    submittedFragmentCount
  );
}

function createCaptureMaterial(cameraNear: number, cameraFar: number): ShaderMaterial {
  return new ShaderMaterial({
    name: 'SovereignLayeredFragmentCapture',
    uniforms: {
      uNear: { value: cameraNear },
      uFar: { value: cameraFar }
    },
    vertexShader: `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      vec3 packDepthToRgb(const in float value) {
        vec3 encode = fract(vec3(1.0, 255.0, 65025.0) * value);
        encode -= encode.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0);
        return encode;
      }

      void main() {
        vec3 packedDepth = packDepthToRgb(gl_FragCoord.z);
        gl_FragColor = vec4(packedDepth, 1.0);
      }
    `,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    blending: NoBlending,
    toneMapped: false
  });
}

function extractTileFragmentsFromPixels(
  pixelBuffer: Uint8Array,
  layout: SovereignLayeredStorageMemoryLayout,
  material: MeshPhysicalMaterial,
  kind: 'front' | 'back'
): Map<number, LayeredFragmentRecord[]> {
  const captured = new Map<number, LayeredFragmentRecord[]>();

  for (let tileY = 0; tileY < layout.tilesY; tileY += 1) {
    for (let tileX = 0; tileX < layout.tilesX; tileX += 1) {
      const accumulator: TileCaptureAccumulator = {
        coverage: 0,
        depthSum: 0,
        sampleCount: 0
      };

      for (const [offsetX, offsetY] of TILE_SAMPLE_OFFSETS) {
        const sampleX = Math.min(
          layout.width - 1,
          Math.floor(tileX * layout.tileSize + offsetX * (layout.tileSize - 1))
        );
        const sampleYTop = Math.min(
          layout.height - 1,
          Math.floor(tileY * layout.tileSize + offsetY * (layout.tileSize - 1))
        );
        const sampleY = layout.height - 1 - sampleYTop;
        const baseIndex = (sampleY * layout.width + sampleX) * 4;
        const alpha = pixelBuffer[baseIndex + 3] / 255;
        if (alpha <= 0.001) {
          continue;
        }

        accumulator.coverage += alpha / TILE_SAMPLE_OFFSETS.length;
        accumulator.depthSum += decodePackedDepthRgb(
          pixelBuffer[baseIndex + 0],
          pixelBuffer[baseIndex + 1],
          pixelBuffer[baseIndex + 2]
        );
        accumulator.sampleCount += 1;
      }

      if (accumulator.sampleCount === 0 || accumulator.coverage <= 0.001) {
        continue;
      }

      const tileIndex = tileY * layout.tilesX + tileX;
      const fragment = createMaterialFragmentRecord(
        material,
        accumulator.depthSum / accumulator.sampleCount,
        kind === 'back' ? accumulator.coverage * 0.92 : accumulator.coverage
      );
      captured.set(tileIndex, [fragment]);
    }
  }

  return captured;
}

function createMaterialCaptureShape(mesh: Mesh): MaterialCaptureShape | null {
  const material = getRepresentativeMaterial(mesh.material);
  if (!material) {
    return null;
  }

  return {
    mesh,
    material
  };
}

function getRepresentativeMaterial(material: Material | Material[]): MeshPhysicalMaterial | null {
  const list = Array.isArray(material) ? material : [material];
  return (
    list.find((entry): entry is MeshPhysicalMaterial => entry instanceof MeshPhysicalMaterial) ??
    null
  );
}

function collectAllMeshes(root: Scene): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh) {
      meshes.push(object);
    }
  });
  return meshes;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
