import {
  ClampToEdgeWrapping,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NearestFilter,
  PlaneGeometry,
  RGBAFormat,
  SphereGeometry,
  TorusKnotGeometry,
  UnsignedByteType
} from 'three';
import type { BenchmarkSceneDefinition, BenchmarkSceneId } from '../types';

export const BENCHMARK_SCENES: BenchmarkSceneDefinition[] = [
  {
    id: 'mixed-transmission',
    label: 'Mixed Transmission',
    description:
      'Combines intersecting glass panes, transmission, and a coated transparent hero object in one compact scene.',
    focusAreas: [
      'intersecting transparency',
      'transmission shading',
      'double-sided panes',
      'sorting sensitivity'
    ],
    createRoot: createMixedTransmissionScene
  },
  {
    id: 'intersecting-panes',
    label: 'Intersecting Panes',
    description:
      'A focused stress scene for order-dependent transparency artifacts across crossing transparent planes.',
    focusAreas: [
      'plane intersection artifacts',
      'view-dependent sorting',
      'alpha blend instability'
    ],
    createRoot: createIntersectingPanesScene
  },
  {
    id: 'glass-shell',
    label: 'Glass Shell',
    description:
      'A transmissive shell enclosing an opaque core to stress transmission and internal depth composition.',
    focusAreas: [
      'shell transmission',
      'depth composition',
      'interior visibility'
    ],
    createRoot: createGlassShellScene
  },
  {
    id: 'glass-atrium',
    label: 'Glass Atrium',
    description:
      'A denser hero glass composition with nested shells, offset lens bodies, and opaque inserts for richer transmission stress without planar cheats.',
    focusAreas: [
      'thick transmission stacks',
      'multi-object glass overlap',
      'hero-scene material identity',
      'nested shell and lens interactions'
    ],
    createRoot: createGlassAtriumScene
  },
  {
    id: 'bottle-cluster',
    label: 'Bottle Cluster',
    description:
      'A dense arrangement of overlapping glass vessels to stress curved-body refraction, attenuation, and bottle-to-bottle stacking.',
    focusAreas: [
      'curved transmissive overlap',
      'bottle silhouette preservation',
      'thickness tint and attenuation',
      'clustered refraction readability'
    ],
    createRoot: createBottleClusterScene
  },
  {
    id: 'nested-lens-stack',
    label: 'Nested Lens Stack',
    description:
      'A compressed stack of refractive lenses and shells meant to expose front-interface ordering and layered refraction stability.',
    focusAreas: [
      'lens interface ordering',
      'nested refraction',
      'front-layer retention',
      'rough and smooth glass contrast'
    ],
    createRoot: createNestedLensStackScene
  },
  {
    id: 'alpha-card-stack',
    label: 'Alpha Card Stack',
    description:
      'A layered card scene for coverage artifacts, alpha-hash noise, and partial order ambiguity.',
    focusAreas: [
      'alpha coverage',
      'layered cards',
      'foliage-like failure modes'
    ],
    createRoot: createAlphaCardStackScene
  },
  {
    id: 'layered-shells',
    label: 'Layered Shells',
    description:
      'Nested transmissive shells for multi-layer refraction and tail-layer approximation stress.',
    focusAreas: [
      'nested transparency',
      'top-k layering',
      'tail approximation pressure'
    ],
    createRoot: createLayeredShellsScene
  }
];

export function getBenchmarkSceneById(id: BenchmarkSceneId): BenchmarkSceneDefinition {
  const match = BENCHMARK_SCENES.find((scene) => scene.id === id);
  if (!match) {
    throw new Error(`Unknown benchmark scene: ${id}`);
  }

  return match;
}

function createMixedTransmissionScene(): Group {
  const root = new Group();
  root.name = 'Mixed Transmission';

  root.add(createPedestal());

  const shell = new Mesh(new SphereGeometry(1, 96, 96), createGlassMaterial('#9bdcff', 0.9, 1.4));
  shell.position.set(-1.15, 0.2, 0);
  root.add(shell);

  const knot = new Mesh(
    new TorusKnotGeometry(0.55, 0.2, 220, 32),
    new MeshPhysicalMaterial({
      color: '#ff9ec8',
      metalness: 0,
      roughness: 0.12,
      transmission: 0.78,
      thickness: 0.5,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      ior: 1.32,
      transparent: true,
      opacity: 0.86
    })
  );
  knot.position.set(1.2, 0.45, 0.2);
  root.add(knot);

  root.add(...createIntersectingPanePair());
  return root;
}

function createIntersectingPanesScene(): Group {
  const root = new Group();
  root.name = 'Intersecting Panes';

  root.add(createPedestal());
  root.add(...createIntersectingPanePair());

  const core = new Mesh(
    new SphereGeometry(0.42, 48, 48),
    new MeshStandardMaterial({
      color: '#f4f8ff',
      metalness: 0.2,
      roughness: 0.25
    })
  );
  core.position.set(0, 0.3, 0);
  root.add(core);

  return root;
}

function createGlassShellScene(): Group {
  const root = new Group();
  root.name = 'Glass Shell';

  root.add(createPedestal());

  const shell = new Mesh(new SphereGeometry(1.1, 96, 96), createGlassMaterial('#8ecfff', 0.92, 1.7));
  shell.position.y = 0.3;
  root.add(shell);

  const inner = new Mesh(
    new TorusKnotGeometry(0.48, 0.17, 180, 32),
    new MeshStandardMaterial({
      color: '#f7c86f',
      metalness: 0.75,
      roughness: 0.18
    })
  );
  inner.position.y = 0.35;
  root.add(inner);

  return root;
}

function createGlassAtriumScene(): Group {
  const root = new Group();
  root.name = 'Glass Atrium';

  const outerShellMaps = createGlassSurfaceMaps(11, 'swirl');
  const middleShellMaps = createGlassSurfaceMaps(17, 'ripple');
  const lensLeftMaps = createGlassSurfaceMaps(23, 'striated');
  const lensRightMaps = createGlassSurfaceMaps(29, 'swirl');
  const arcMaps = createGlassSurfaceMaps(31, 'striated');
  const columnMapsA = createGlassSurfaceMaps(37, 'striated');
  const columnMapsB = createGlassSurfaceMaps(41, 'ripple');
  const suspendedLensMaps = createGlassSurfaceMaps(43, 'swirl');

  const pedestal = createPedestal();
  pedestal.scale.set(1.28, 1, 1.28);
  root.add(pedestal);

  const outerShell = new Mesh(
    new SphereGeometry(1.08, 96, 96),
    createHeroGlassMaterial('#8fd7ff', 0.82, 1.65, {
      roughness: 0.035,
      roughnessMap: outerShellMaps.roughnessMap,
      bumpMap: outerShellMaps.bumpMap,
      bumpScale: 0.012,
      ior: 1.48
    })
  );
  outerShell.position.set(-0.15, 0.26, 0.08);
  root.add(outerShell);

  const middleShell = new Mesh(
    new SphereGeometry(0.78, 96, 96),
    createHeroGlassMaterial('#ffc0dd', 0.56, 0.82, {
      roughness: 0.055,
      roughnessMap: middleShellMaps.roughnessMap,
      bumpMap: middleShellMaps.bumpMap,
      bumpScale: 0.01,
      ior: 1.36
    })
  );
  middleShell.position.set(-0.08, 0.33, 0.02);
  root.add(middleShell);

  const innerShell = new Mesh(
    new SphereGeometry(0.44, 72, 72),
    createHeroGlassMaterial('#dffff0', 0.7, 0.34, {
      roughness: 0.035,
      ior: 1.3
    })
  );
  innerShell.position.set(-0.02, 0.42, -0.04);
  root.add(innerShell);

  const heroCore = new Mesh(
    new TorusKnotGeometry(0.42, 0.13, 220, 32),
    new MeshStandardMaterial({
      color: '#f4c979',
      metalness: 0.82,
      roughness: 0.16
    })
  );
  heroCore.position.set(0.08, 0.42, 0.06);
  heroCore.rotation.x = 0.3;
  heroCore.rotation.z = -0.16;
  root.add(heroCore);

  const lensLeft = new Mesh(
    new SphereGeometry(0.54, 72, 72),
    createHeroGlassMaterial('#78ffd7', 0.72, 1.1, {
      roughness: 0.07,
      roughnessMap: lensLeftMaps.roughnessMap,
      bumpMap: lensLeftMaps.bumpMap,
      bumpScale: 0.022,
      ior: 1.42
    })
  );
  lensLeft.position.set(-1.52, 0.16, 0.5);
  lensLeft.scale.set(0.62, 1.1, 1.0);
  root.add(lensLeft);

  const lensRight = new Mesh(
    new SphereGeometry(0.58, 72, 72),
    createHeroGlassMaterial('#ffe0a0', 0.68, 0.95, {
      roughness: 0.085,
      roughnessMap: lensRightMaps.roughnessMap,
      bumpMap: lensRightMaps.bumpMap,
      bumpScale: 0.026,
      ior: 1.34
    })
  );
  lensRight.position.set(1.45, 0.26, -0.22);
  lensRight.scale.set(1.08, 0.72, 0.54);
  root.add(lensRight);

  const rearGlassArc = new Mesh(
    new TorusKnotGeometry(0.36, 0.1, 180, 24),
    createHeroGlassMaterial('#fbb4ff', 0.62, 0.42, {
      roughness: 0.075,
      roughnessMap: arcMaps.roughnessMap,
      bumpMap: arcMaps.bumpMap,
      bumpScale: 0.018,
      ior: 1.31
    })
  );
  rearGlassArc.position.set(0.98, 0.78, -0.72);
  rearGlassArc.rotation.x = 0.5;
  rearGlassArc.rotation.y = -0.35;
  root.add(rearGlassArc);

  const atriumColumnA = new Mesh(
    new CylinderGeometry(0.26, 0.18, 1.9, 40),
    createHeroGlassMaterial('#83f4de', 0.58, 0.52, {
      roughness: 0.09,
      roughnessMap: columnMapsA.roughnessMap,
      bumpMap: columnMapsA.bumpMap,
      bumpScale: 0.024,
      ior: 1.24
    })
  );
  atriumColumnA.position.set(-0.92, 0.12, -0.42);
  atriumColumnA.rotation.z = 0.18;
  root.add(atriumColumnA);

  const atriumColumnB = new Mesh(
    new CylinderGeometry(0.18, 0.28, 1.55, 40),
    createHeroGlassMaterial('#ffb6a0', 0.52, 0.44, {
      roughness: 0.085,
      roughnessMap: columnMapsB.roughnessMap,
      bumpMap: columnMapsB.bumpMap,
      bumpScale: 0.02,
      ior: 1.22
    })
  );
  atriumColumnB.position.set(1.08, 0.22, 0.34);
  atriumColumnB.rotation.x = 0.24;
  atriumColumnB.rotation.z = -0.22;
  root.add(atriumColumnB);

  const suspendedLens = new Mesh(
    new SphereGeometry(0.34, 64, 64),
    createHeroGlassMaterial('#d8c2ff', 0.6, 0.28, {
      roughness: 0.065,
      roughnessMap: suspendedLensMaps.roughnessMap,
      bumpMap: suspendedLensMaps.bumpMap,
      bumpScale: 0.018,
      ior: 1.2
    })
  );
  suspendedLens.position.set(0.84, 1.1, -0.18);
  suspendedLens.scale.set(0.82, 1.28, 0.58);
  root.add(suspendedLens);

  const sideColumn = new Mesh(
    new CylinderGeometry(0.2, 0.24, 1.25, 32),
    new MeshStandardMaterial({
      color: '#d7dde8',
      metalness: 0.22,
      roughness: 0.28
    })
  );
  sideColumn.position.set(-1.02, -0.14, -0.96);
  root.add(sideColumn);

  const frontPuck = new Mesh(
    new CylinderGeometry(0.24, 0.24, 0.18, 40),
    new MeshStandardMaterial({
      color: '#faf6ef',
      metalness: 0.08,
      roughness: 0.22
    })
  );
  frontPuck.position.set(0.78, -0.86, 0.96);
  root.add(frontPuck);

  return root;
}

function createBottleClusterScene(): Group {
  const root = new Group();
  root.name = 'Bottle Cluster';

  const pedestal = createPedestal();
  pedestal.scale.set(1.18, 1, 1.18);
  root.add(pedestal);

  const bottleA = createGlassBottle({
    color: '#92daff',
    opacity: 0.82,
    thickness: 1.15,
    ior: 1.47,
    roughness: 0.06,
    seed: 51,
    mode: 'striated',
    bodyHeight: 1.78,
    bodyRadius: 0.34,
    neckHeight: 0.56,
    neckRadius: 0.11,
    bumpScale: 0.02
  });
  bottleA.position.set(-0.92, -0.02, 0.28);
  bottleA.rotation.y = 0.18;
  root.add(bottleA);

  const bottleB = createGlassBottle({
    color: '#ffd7a6',
    opacity: 0.72,
    thickness: 0.95,
    ior: 1.36,
    roughness: 0.1,
    seed: 57,
    mode: 'ripple',
    bodyHeight: 1.52,
    bodyRadius: 0.28,
    neckHeight: 0.48,
    neckRadius: 0.09,
    bumpScale: 0.024
  });
  bottleB.position.set(-0.12, -0.06, -0.2);
  bottleB.rotation.y = -0.36;
  root.add(bottleB);

  const bottleC = createGlassBottle({
    color: '#9effd8',
    opacity: 0.74,
    thickness: 1.05,
    ior: 1.42,
    roughness: 0.075,
    seed: 63,
    mode: 'swirl',
    bodyHeight: 1.96,
    bodyRadius: 0.31,
    neckHeight: 0.64,
    neckRadius: 0.1,
    bumpScale: 0.018
  });
  bottleC.position.set(0.66, -0.01, 0.22);
  bottleC.rotation.y = 0.52;
  root.add(bottleC);

  const bottleD = createGlassBottle({
    color: '#f3c6ff',
    opacity: 0.68,
    thickness: 0.88,
    ior: 1.31,
    roughness: 0.11,
    seed: 71,
    mode: 'striated',
    bodyHeight: 1.36,
    bodyRadius: 0.24,
    neckHeight: 0.42,
    neckRadius: 0.08,
    bumpScale: 0.022
  });
  bottleD.position.set(1.18, -0.11, -0.42);
  bottleD.rotation.y = -0.28;
  root.add(bottleD);

  const rearLensMaps = createGlassSurfaceMaps(73, 'swirl');
  const rearLens = new Mesh(
    new SphereGeometry(0.74, 72, 72),
    createHeroGlassMaterial('#d4f7ff', 0.52, 0.64, {
      roughness: 0.08,
      roughnessMap: rearLensMaps.roughnessMap,
      bumpMap: rearLensMaps.bumpMap,
      bumpScale: 0.016,
      ior: 1.28
    })
  );
  rearLens.position.set(0.04, 0.36, -1.04);
  rearLens.scale.set(1.42, 0.48, 0.72);
  root.add(rearLens);

  return root;
}

function createNestedLensStackScene(): Group {
  const root = new Group();
  root.name = 'Nested Lens Stack';

  const pedestal = createPedestal();
  pedestal.scale.set(1.1, 1, 1.1);
  root.add(pedestal);

  const rearShellMaps = createGlassSurfaceMaps(81, 'swirl');
  const rearShell = new Mesh(
    new SphereGeometry(1.02, 96, 96),
    createHeroGlassMaterial('#a6dcff', 0.74, 1.25, {
      roughness: 0.04,
      roughnessMap: rearShellMaps.roughnessMap,
      bumpMap: rearShellMaps.bumpMap,
      bumpScale: 0.012,
      ior: 1.46
    })
  );
  rearShell.position.set(0, 0.34, -0.1);
  rearShell.scale.set(0.94, 1.04, 0.7);
  root.add(rearShell);

  const lensMapsA = createGlassSurfaceMaps(83, 'striated');
  const frontLens = new Mesh(
    new SphereGeometry(0.84, 72, 72),
    createHeroGlassMaterial('#f9d2a8', 0.66, 0.92, {
      roughness: 0.09,
      roughnessMap: lensMapsA.roughnessMap,
      bumpMap: lensMapsA.bumpMap,
      bumpScale: 0.022,
      ior: 1.34
    })
  );
  frontLens.position.set(0.08, 0.28, 0.58);
  frontLens.scale.set(1.18, 0.38, 1.18);
  root.add(frontLens);

  const lensMapsB = createGlassSurfaceMaps(89, 'ripple');
  const midLens = new Mesh(
    new SphereGeometry(0.66, 72, 72),
    createHeroGlassMaterial('#aefddf', 0.62, 0.74, {
      roughness: 0.065,
      roughnessMap: lensMapsB.roughnessMap,
      bumpMap: lensMapsB.bumpMap,
      bumpScale: 0.018,
      ior: 1.39
    })
  );
  midLens.position.set(-0.12, 0.47, 0.14);
  midLens.scale.set(0.82, 1.26, 0.46);
  root.add(midLens);

  const lensMapsC = createGlassSurfaceMaps(97, 'swirl');
  const innerLens = new Mesh(
    new SphereGeometry(0.44, 64, 64),
    createHeroGlassMaterial('#f6c4ff', 0.58, 0.42, {
      roughness: 0.055,
      roughnessMap: lensMapsC.roughnessMap,
      bumpMap: lensMapsC.bumpMap,
      bumpScale: 0.014,
      ior: 1.28
    })
  );
  innerLens.position.set(0.16, 0.51, -0.08);
  innerLens.scale.set(0.64, 1.42, 0.52);
  root.add(innerLens);

  const sideLensMaps = createGlassSurfaceMaps(101, 'striated');
  const sideLens = new Mesh(
    new CylinderGeometry(0.14, 0.18, 1.74, 40),
    createHeroGlassMaterial('#d7f7ff', 0.5, 0.52, {
      roughness: 0.095,
      roughnessMap: sideLensMaps.roughnessMap,
      bumpMap: sideLensMaps.bumpMap,
      bumpScale: 0.018,
      ior: 1.24
    })
  );
  sideLens.position.set(0.92, 0.2, -0.24);
  sideLens.rotation.z = 0.46;
  sideLens.rotation.x = 0.18;
  root.add(sideLens);

  return root;
}

function createAlphaCardStackScene(): Group {
  const root = new Group();
  root.name = 'Alpha Card Stack';

  root.add(createPedestal());

  const colors = ['#79f0b0', '#ffd166', '#ff7f7f', '#87b3ff', '#d4a5ff', '#ffffff'];
  for (let index = 0; index < colors.length; index += 1) {
    const pane = new Mesh(
      new PlaneGeometry(1.8, 2.1),
      new MeshPhysicalMaterial({
        color: colors[index],
        alphaMap: createCardMaskTexture(index),
        transparent: true,
        opacity: 1,
        roughness: 0.08,
        metalness: 0,
        side: DoubleSide
      })
    );
    pane.position.set(-0.35 + index * 0.14, 0.45, -0.65 + index * 0.16);
    pane.rotation.y = -0.72 + index * 0.26;
    root.add(pane);
  }

  return root;
}

function createCardMaskTexture(seed: number): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / (size - 1);
      const v = y / (size - 1);
      const mask = sampleCardMask(seed, u, v);
      const value = Math.round(mask * 255);
      const offset = (y * size + x) * 4;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function sampleCardMask(seed: number, u: number, v: number): number {
  const centeredU = u * 2 - 1;
  const centeredV = v * 2 - 1;

  if (seed % 3 === 0) {
    const primaryLeaf = ellipse(centeredU + 0.18, centeredV, 0.62, 0.88);
    const secondaryLeaf = ellipse(centeredU - 0.22, centeredV * 0.92, 0.55, 0.76);
    const notch = ellipse(centeredU * 1.2, centeredV + 0.12, 0.14, 0.22);
    return primaryLeaf > 0.5 || secondaryLeaf > 0.5 ? (notch > 0.5 ? 0 : 1) : 0;
  }

  if (seed % 3 === 1) {
    const horizontal = Math.abs(centeredV) < 0.11;
    const vertical = Math.abs(centeredU) < 0.11;
    const diagonalA = Math.abs(centeredU - centeredV) < 0.08;
    const diagonalB = Math.abs(centeredU + centeredV) < 0.08;
    return horizontal || vertical || diagonalA || diagonalB ? 1 : 0;
  }

  const ribbonA = Math.sin((u * 6.8 + seed * 0.3) * Math.PI) > -0.15;
  const ribbonB = Math.cos((v * 5.4 + seed * 0.2) * Math.PI) > 0.2;
  const cut = Math.abs(centeredU) + Math.abs(centeredV) > 1.36;
  return ribbonA && ribbonB && !cut ? 1 : 0;
}

function ellipse(x: number, y: number, rx: number, ry: number): number {
  return (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1 ? 1 : 0;
}

function createLayeredShellsScene(): Group {
  const root = new Group();
  root.name = 'Layered Shells';

  root.add(createPedestal());

  const outer = new Mesh(new SphereGeometry(1.15, 96, 96), createGlassMaterial('#94d9ff', 0.82, 1.2));
  outer.position.y = 0.25;
  root.add(outer);

  const middle = new Mesh(new SphereGeometry(0.82, 96, 96), createGlassMaterial('#ffb4d9', 0.55, 0.8));
  middle.position.y = 0.32;
  root.add(middle);

  const inner = new Mesh(new SphereGeometry(0.48, 72, 72), createGlassMaterial('#d9fff2', 0.72, 0.45));
  inner.position.y = 0.4;
  root.add(inner);

  return root;
}

function createPedestal(): Mesh {
  const pedestal = new Mesh(
    new CylinderGeometry(1.7, 1.95, 0.35, 64),
    new MeshStandardMaterial({
      color: '#141b24',
      metalness: 0.72,
      roughness: 0.35
    })
  );
  pedestal.position.y = -1;
  return pedestal;
}

function createIntersectingPanePair(): Mesh[] {
  const paneA = new Mesh(
    new PlaneGeometry(2.1, 2.1),
    new MeshPhysicalMaterial({
      color: '#65f5c4',
      transparent: true,
      opacity: 0.34,
      roughness: 0.05,
      metalness: 0,
      side: DoubleSide
    })
  );
  paneA.position.set(0, 0.55, -0.4);
  paneA.rotation.y = Math.PI / 4;

  const paneB = new Mesh(
    new PlaneGeometry(2.1, 2.1),
    new MeshPhysicalMaterial({
      color: '#ff8b7a',
      transparent: true,
      opacity: 0.34,
      roughness: 0.05,
      metalness: 0,
      side: DoubleSide
    })
  );
  paneB.position.set(0.08, 0.55, 0.15);
  paneB.rotation.y = -Math.PI / 3.4;

  return [paneA, paneB];
}

function createGlassMaterial(color: string, opacity: number, thickness: number): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: new Color(color),
    metalness: 0,
    roughness: 0.03,
    transmission: 1,
    thickness,
    ior: 1.45,
    transparent: true,
    opacity
  });
}

function createHeroGlassMaterial(
  color: string,
  opacity: number,
  thickness: number,
  overrides: Partial<MeshPhysicalMaterial> = {}
): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: new Color(color),
    metalness: 0,
    roughness: 0.03,
    transmission: 1,
    thickness,
    ior: 1.45,
    transparent: true,
    opacity,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    ...overrides
  });
}

function createGlassBottle(options: {
  color: string;
  opacity: number;
  thickness: number;
  ior: number;
  roughness: number;
  seed: number;
  mode: 'ripple' | 'striated' | 'swirl';
  bodyHeight: number;
  bodyRadius: number;
  neckHeight: number;
  neckRadius: number;
  bumpScale: number;
}): Group {
  const group = new Group();
  const maps = createGlassSurfaceMaps(options.seed, options.mode);

  const materialOverrides = {
    roughness: options.roughness,
    roughnessMap: maps.roughnessMap,
    bumpMap: maps.bumpMap,
    bumpScale: options.bumpScale,
    ior: options.ior
  };

  const body = new Mesh(
    new CylinderGeometry(options.bodyRadius * 0.94, options.bodyRadius, options.bodyHeight, 48),
    createHeroGlassMaterial(options.color, options.opacity, options.thickness, materialOverrides)
  );
  body.position.y = -0.08 + options.bodyHeight * 0.5;
  group.add(body);

  const shoulder = new Mesh(
    new SphereGeometry(options.bodyRadius * 1.08, 48, 48),
    createHeroGlassMaterial(options.color, options.opacity * 0.96, options.thickness * 0.82, {
      ...materialOverrides,
      roughness: options.roughness * 0.9 + 0.01
    })
  );
  shoulder.position.y = options.bodyHeight - 0.06;
  shoulder.scale.set(1.02, 0.42, 1.02);
  group.add(shoulder);

  const neck = new Mesh(
    new CylinderGeometry(options.neckRadius, options.neckRadius * 1.08, options.neckHeight, 40),
    createHeroGlassMaterial(options.color, options.opacity * 0.92, options.thickness * 0.74, {
      ...materialOverrides,
      roughness: options.roughness * 1.08
    })
  );
  neck.position.y = options.bodyHeight + options.neckHeight * 0.36;
  group.add(neck);

  const lip = new Mesh(
    new SphereGeometry(options.neckRadius * 1.16, 32, 32),
    createHeroGlassMaterial(options.color, options.opacity * 0.9, options.thickness * 0.52, {
      ...materialOverrides,
      roughness: options.roughness * 1.2
    })
  );
  lip.position.y = options.bodyHeight + options.neckHeight * 0.76;
  lip.scale.set(1.0, 0.38, 1.0);
  group.add(lip);

  return group;
}

function createGlassSurfaceMaps(
  seed: number,
  mode: 'ripple' | 'striated' | 'swirl'
): { roughnessMap: DataTexture; bumpMap: DataTexture } {
  return {
    roughnessMap: createGlassSurfaceTexture(seed, mode, 0.42, 0.92),
    bumpMap: createGlassSurfaceTexture(seed + 97, mode, 0.35, 0.78)
  };
}

function createGlassSurfaceTexture(
  seed: number,
  mode: 'ripple' | 'striated' | 'swirl',
  low: number,
  high: number
): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / (size - 1);
      const v = y / (size - 1);
      const value = Math.round(sampleGlassSurface(seed, mode, u, v, low, high) * 255);
      const offset = (y * size + x) * 4;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function sampleGlassSurface(
  seed: number,
  mode: 'ripple' | 'striated' | 'swirl',
  u: number,
  v: number,
  low: number,
  high: number
): number {
  const centeredU = u * 2 - 1;
  const centeredV = v * 2 - 1;
  const radius = Math.sqrt(centeredU * centeredU + centeredV * centeredV);
  const angle = Math.atan2(centeredV, centeredU);
  const phase = seed * 0.173;

  let base = 0.5;
  if (mode === 'ripple') {
    base =
      0.5 +
      Math.sin(radius * 14.0 + phase) * 0.18 +
      Math.cos((centeredU * 7.0 + centeredV * 5.0) + phase * 0.8) * 0.12;
  } else if (mode === 'striated') {
    base =
      0.5 +
      Math.sin((centeredU * 18.0 + centeredV * 2.5) + phase) * 0.22 +
      Math.cos(centeredV * 11.0 - phase * 0.6) * 0.08;
  } else {
    base =
      0.5 +
      Math.sin(angle * 6.0 + radius * 10.0 + phase) * 0.18 +
      Math.cos(radius * 17.0 - phase * 0.7) * 0.11;
  }

  const clamped = Math.max(0, Math.min(1, base));
  return low + (high - low) * clamped;
}
