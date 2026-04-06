import {
  AddEquation,
  Color,
  CustomBlending,
  HalfFloatType,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  NearestFilter,
  NoBlending,
  Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  ZeroFactor,
  type Side
} from 'three';
import type { TransparencyMethod, TransparencyRenderContext } from './types';

interface MaterialSnapshot {
  colorWrite: boolean;
  side: Side;
  transparent: boolean;
  depthWrite: boolean;
}

interface PassMaterials {
  accumulation: Material;
  alpha: Material;
}

interface TransparentMeshState {
  mesh: Mesh;
  originalMaterial: Material | Material[];
}

interface TransparencyClassification {
  weightedMeshes: Mesh[];
  unsupportedMeshes: Mesh[];
}

interface ShaderPatchTarget {
  fragmentShader: string;
}

export class WeightedBlendedOITMethod implements TransparencyMethod {
  readonly id = 'weighted-oit' as const;
  readonly label = 'Weighted OIT';
  readonly description =
    'Experimental weighted transparency that accumulates shaded transparent layers before compositing them over the opaque scene.';

  private readonly opaqueTarget = this.createRenderTarget();
  private readonly accumulationTarget = this.createRenderTarget();
  private readonly alphaTarget = this.createRenderTarget();
  private readonly fullscreenScene = new Scene();
  private readonly fullscreenCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly compositeMaterial = new ShaderMaterial({
    name: 'SovereignWeightedComposite',
    uniforms: {
      tOpaque: { value: null },
      tAccumulation: { value: null },
      tAlpha: { value: null }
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
      uniform sampler2D tAccumulation;
      uniform sampler2D tAlpha;

      void main() {
        vec4 opaqueSample = texture2D(tOpaque, vUv);
        vec4 accumulationSample = texture2D(tAccumulation, vUv);
        vec4 alphaSample = texture2D(tAlpha, vUv);

        float weightedAlpha = max(accumulationSample.a, 1e-5);
        vec3 transparentColor = accumulationSample.rgb / weightedAlpha;
        float transparentAlpha = clamp(1.0 - alphaSample.a, 0.0, 1.0);
        vec3 compositeColor = mix(opaqueSample.rgb, transparentColor, transparentAlpha);

        gl_FragColor = vec4(compositeColor, 1.0);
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
  private readonly passMaterialCache = new WeakMap<Material, PassMaterials>();

  constructor() {
    const fullscreenQuad = new Mesh(new PlaneGeometry(2, 2), this.compositeMaterial);
    this.fullscreenScene.add(fullscreenQuad);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const targetWidth = Math.max(1, Math.round(width * pixelRatio));
    const targetHeight = Math.max(1, Math.round(height * pixelRatio));

    this.opaqueTarget.setSize(targetWidth, targetHeight);
    this.accumulationTarget.setSize(targetWidth, targetHeight);
    this.alphaTarget.setSize(targetWidth, targetHeight);
  }

  render(context: TransparencyRenderContext): boolean {
    const classification = classifyTransparentMeshes(context.scene);
    if (classification.weightedMeshes.length === 0) {
      return false;
    }

    const renderer = context.renderer;
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousClearAlpha = renderer.getClearAlpha();
    const previousClearColor = renderer.getClearColor(new Color());
    const previousBackground = context.scene.background;

    const opaqueMeshes = collectOpaqueMeshes(context.scene);
    const transparentStates = classification.weightedMeshes.map((mesh) => ({
      mesh,
      originalMaterial: mesh.material
    }));

    try {
      renderer.autoClear = true;

      this.renderOpaquePass(context, classification.weightedMeshes);

      context.scene.background = null;
      this.renderTransparentPass(
        context,
        opaqueMeshes,
        classification.unsupportedMeshes,
        transparentStates,
        'accumulation'
      );
      this.renderTransparentPass(
        context,
        opaqueMeshes,
        classification.unsupportedMeshes,
        transparentStates,
        'alpha'
      );

      context.scene.background = null;
      renderer.setRenderTarget(null);
      renderer.setClearColor(previousClearColor, previousClearAlpha);
      renderer.clear(true, true, true);

      this.compositeMaterial.uniforms.tOpaque.value = this.opaqueTarget.texture;
      this.compositeMaterial.uniforms.tAccumulation.value = this.accumulationTarget.texture;
      this.compositeMaterial.uniforms.tAlpha.value = this.alphaTarget.texture;
      renderer.render(this.fullscreenScene, this.fullscreenCamera);
    } finally {
      for (const { mesh, originalMaterial } of transparentStates) {
        mesh.material = originalMaterial;
      }

      restoreOpaqueMaterialSnapshots(opaqueMeshes, this.materialSnapshots);
      context.scene.background = previousBackground;
      renderer.setRenderTarget(previousTarget);
      renderer.autoClear = previousAutoClear;
      renderer.setClearColor(previousClearColor, previousClearAlpha);
    }

    return true;
  }

  dispose(): void {
    this.opaqueTarget.dispose();
    this.accumulationTarget.dispose();
    this.alphaTarget.dispose();
    this.compositeMaterial.dispose();

    this.fullscreenScene.traverse((object: Object3D) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
      }
    });
  }

  private renderOpaquePass(
    context: TransparencyRenderContext,
    transparentMeshes: Mesh[]
  ): void {
    const previousVisibility = hideMeshes(transparentMeshes);
    const renderer = context.renderer;

    renderer.setRenderTarget(this.opaqueTarget);
    renderer.setClearColor(new Color('#0a0d14'), 1);
    renderer.clear(true, true, true);
    renderer.render(context.scene, context.camera);

    restoreMeshVisibility(transparentMeshes, previousVisibility);
  }

  private renderTransparentPass(
    context: TransparencyRenderContext,
    opaqueMeshes: Mesh[],
    unsupportedMeshes: Mesh[],
    transparentStates: TransparentMeshState[],
    pass: keyof PassMaterials
  ): void {
    const renderer = context.renderer;
    const renderTarget = pass === 'accumulation' ? this.accumulationTarget : this.alphaTarget;

    renderer.setRenderTarget(renderTarget);
    renderer.setClearColor(new Color('#000000'), pass === 'accumulation' ? 0 : 1);
    renderer.clear(true, true, true);

    const previousUnsupportedVisibility = hideMeshes(unsupportedMeshes);
    muteOpaqueColorWrites(opaqueMeshes, this.materialSnapshots);

    try {
      for (const state of transparentStates) {
        state.mesh.material = mapMaterials(state.originalMaterial, (material) =>
          this.getPassMaterial(material)[pass]
        );
      }

      renderer.render(context.scene, context.camera);
    } finally {
      restoreMeshVisibility(unsupportedMeshes, previousUnsupportedVisibility);
    }
  }

  private getPassMaterial(material: Material): PassMaterials {
    const existing = this.passMaterialCache.get(material);
    if (existing) {
      return existing;
    }

    const accumulation = material.clone();
    accumulation.name = `${material.name || material.type}_WeightedAccumulation`;
    accumulation.transparent = true;
    accumulation.depthWrite = false;
    accumulation.blending = CustomBlending;
    accumulation.blendEquation = AddEquation;
    accumulation.blendSrc = OneFactor;
    accumulation.blendDst = OneFactor;
    accumulation.blendEquationAlpha = AddEquation;
    accumulation.blendSrcAlpha = OneFactor;
    accumulation.blendDstAlpha = OneFactor;
    accumulation.onBeforeCompile = (shader: ShaderPatchTarget) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        `
          float sovereignAlpha = clamp( diffuseColor.a, 0.0, 1.0 );
          gl_FragColor = vec4( outgoingLight * sovereignAlpha, sovereignAlpha );
        `
      );
    };
    accumulation.customProgramCacheKey = () =>
      `${material.type}:sovereign-accumulation-v1`;

    const alpha = material.clone();
    alpha.name = `${material.name || material.type}_WeightedAlpha`;
    alpha.transparent = true;
    alpha.depthWrite = false;
    alpha.blending = CustomBlending;
    alpha.blendEquation = AddEquation;
    alpha.blendSrc = ZeroFactor;
    alpha.blendDst = OneFactor;
    alpha.blendEquationAlpha = AddEquation;
    alpha.blendSrcAlpha = ZeroFactor;
    alpha.blendDstAlpha = OneMinusSrcAlphaFactor;
    alpha.onBeforeCompile = (shader: ShaderPatchTarget) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        `
          float sovereignAlpha = clamp( diffuseColor.a, 0.0, 1.0 );
          gl_FragColor = vec4( 0.0, 0.0, 0.0, sovereignAlpha );
        `
      );
    };
    alpha.customProgramCacheKey = () => `${material.type}:sovereign-alpha-v1`;

    const passMaterials = { accumulation, alpha };
    this.passMaterialCache.set(material, passMaterials);
    return passMaterials;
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

function classifyTransparentMeshes(root: Object3D): TransparencyClassification {
  const weightedMeshes: Mesh[] = [];
  const unsupportedMeshes: Mesh[] = [];

  root.traverse((object: Object3D) => {
    if (!(object instanceof Mesh)) {
      return;
    }

    const materials = toMaterialList(object.material);
    if (!materials.some(isTransparencyCandidate)) {
      return;
    }

    if (materials.some(isUnsupportedForWeightedOit)) {
      unsupportedMeshes.push(object);
      return;
    }

    weightedMeshes.push(object);
  });

  return {
    weightedMeshes,
    unsupportedMeshes
  };
}

function collectOpaqueMeshes(root: Object3D): Mesh[] {
  const opaqueMeshes: Mesh[] = [];

  root.traverse((object: Object3D) => {
    if (!(object instanceof Mesh)) {
      return;
    }

    if (toMaterialList(object.material).every((material) => !isTransparencyCandidate(material))) {
      opaqueMeshes.push(object);
    }
  });

  return opaqueMeshes;
}

function toMaterialList(material: Material | Material[]): Material[] {
  return Array.isArray(material) ? material : [material];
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

function muteOpaqueColorWrites(
  meshes: Mesh[],
  snapshots: WeakMap<Material, MaterialSnapshot>
): void {
  for (const mesh of meshes) {
    for (const material of toMaterialList(mesh.material)) {
      if (!snapshots.has(material)) {
        snapshots.set(material, {
          colorWrite: material.colorWrite,
          side: material.side,
          transparent: material.transparent,
          depthWrite: material.depthWrite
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
      material.side = snapshot.side;
      material.transparent = snapshot.transparent;
      material.depthWrite = snapshot.depthWrite;
    }
  }
}

function isTransparencyCandidate(material: Material): boolean {
  if (material instanceof MeshPhysicalMaterial) {
    return material.transparent || material.opacity < 1 || material.transmission > 0;
  }

  return material.transparent || material.opacity < 1;
}

function isUnsupportedForWeightedOit(material: Material): boolean {
  if (!(material instanceof MeshPhysicalMaterial)) {
    return false;
  }

  return material.transmission > 0;
}
