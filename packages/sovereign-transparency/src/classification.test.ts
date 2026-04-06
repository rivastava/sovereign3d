import { Group, Mesh, MeshPhysicalMaterial, SphereGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { analyzeTransparencyScene } from './classification';
import { DEFAULT_SOVEREIGN_LAYERED_OPTIONS } from './defaults';

describe('analyzeTransparencyScene', () => {
  it('counts supported and unsupported transparent meshes', () => {
    const root = new Group();

    root.add(
      new Mesh(
        new SphereGeometry(1),
        new MeshPhysicalMaterial({
          transparent: true,
          transmission: 0.85,
          thickness: 1.2,
          roughness: 0.1,
          clearcoat: 1
        })
      )
    );

    root.add(
      new Mesh(
        new SphereGeometry(1),
        new MeshPhysicalMaterial({
          transparent: true,
          transmission: 0.7,
          iridescence: 0.8
        })
      )
    );

    const analysis = analyzeTransparencyScene(root, DEFAULT_SOVEREIGN_LAYERED_OPTIONS);
    expect(analysis.transparentMeshCount).toBe(2);
    expect(analysis.supportedTransparentMeshCount).toBe(1);
    expect(analysis.unsupportedTransparentMeshCount).toBe(1);
    expect(analysis.transmissionMeshCount).toBe(2);
    expect(analysis.unsupportedMaterialReasons.join(' ')).toContain('Iridescence');
  });
});
