import {
  Mesh,
  MeshPhysicalMaterial,
  type Material,
  type Object3D
} from 'three';
import type {
  SovereignLayeredOptions,
  TransparentMeshSupportEntry,
  TransparencySceneAnalysis
} from './types';

export function analyzeTransparencyScene(
  root: Object3D | null,
  options: SovereignLayeredOptions
): TransparencySceneAnalysis {
  if (!root) {
    return {
      transparentMeshCount: 0,
      supportedTransparentMeshCount: 0,
      unsupportedTransparentMeshCount: 0,
      transmissionMeshCount: 0,
      unsupportedMaterialReasons: [],
      supportedMaterialFamilies: [],
      estimatedFrontLayerOccupancy: 0,
      estimatedTailMeshCount: 0
    };
  }

  const supportEntries = collectTransparentMeshSupport(root);
  const supportedFamilies = new Set<string>();
  const unsupportedReasons = new Set<string>();
  let transmissionMeshCount = 0;

  for (const entry of supportEntries) {
    if (entry.materialFamily === 'physical-transmission') {
      transmissionMeshCount += 1;
    }

    if (entry.supported) {
      supportedFamilies.add(entry.materialFamily);
      continue;
    }

    for (const reason of entry.reasons) {
      unsupportedReasons.add(reason);
    }
  }

  const supportedTransparentMeshCount = supportEntries.filter((entry) => entry.supported).length;
  const unsupportedTransparentMeshCount = supportEntries.length - supportedTransparentMeshCount;

  return {
    transparentMeshCount: supportEntries.length,
    supportedTransparentMeshCount,
    unsupportedTransparentMeshCount,
    transmissionMeshCount,
    unsupportedMaterialReasons: Array.from(unsupportedReasons),
    supportedMaterialFamilies: Array.from(supportedFamilies),
    estimatedFrontLayerOccupancy: Math.min(options.layerBudget, supportedTransparentMeshCount),
    estimatedTailMeshCount: Math.max(0, supportedTransparentMeshCount - options.layerBudget)
  };
}

export function collectTransparentMeshSupport(root: Object3D): TransparentMeshSupportEntry[] {
  const entries: TransparentMeshSupportEntry[] = [];

  root.traverse((object: Object3D) => {
    if (!(object instanceof Mesh)) {
      return;
    }

    const materials = toMaterialList(object.material);
    if (!materials.some(isTransparencyCandidate)) {
      return;
    }

    const materialReasons = new Set<string>();
    const families = new Set<string>();
    let supported = true;

    for (const material of materials) {
      const reasons = getUnsupportedMaterialReasons(material);
      const family = getMaterialFamily(material);
      families.add(family);

      if (reasons.length > 0) {
        supported = false;
        for (const reason of reasons) {
          materialReasons.add(reason);
        }
      }
    }

    entries.push({
      mesh: object,
      supported,
      reasons: Array.from(materialReasons),
      materialFamily: Array.from(families).join('+') || 'unknown'
    });
  });

  return entries;
}

export function getUnsupportedMaterialReasons(material: Material): string[] {
  if (!(material instanceof MeshPhysicalMaterial)) {
    return ['Only MeshPhysicalMaterial is supported by Sovereign Layered v1.'];
  }

  const reasons: string[] = [];

  if (material.iridescence > 0) {
    reasons.push('Iridescence is outside the v1 supported material subset.');
  }

  if (material.anisotropy > 0) {
    reasons.push('Anisotropy is outside the v1 supported material subset.');
  }

  if (material.sheen > 0) {
    reasons.push('Sheen-heavy materials are outside the v1 supported material subset.');
  }

  if (material.alphaTest > 0) {
    reasons.push('Alpha-tested foliage and card materials are not part of the v1 target.');
  }

  return reasons;
}

export function getMaterialFamily(material: Material): string {
  if (material instanceof MeshPhysicalMaterial) {
    if (material.transmission > 0) {
      return 'physical-transmission';
    }

    return 'physical-transparent';
  }

  return material.type.toLowerCase();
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
