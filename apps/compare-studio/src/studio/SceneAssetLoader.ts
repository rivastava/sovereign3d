import {
  Box3,
  Group,
  LoadingManager,
  Matrix4,
  Vector3
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LoadedSceneAsset } from './types';

export class SceneAssetLoader {
  private readonly loader: GLTFLoader;

  constructor() {
    const manager = new LoadingManager();
    this.loader = new GLTFLoader(manager);
  }

  async loadGlb(file: File): Promise<LoadedSceneAsset> {
    const arrayBuffer = await file.arrayBuffer();
    const blob = new Blob([arrayBuffer], { type: file.type || 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);

    try {
      const gltf = await this.loader.loadAsync(url);
      const root = new Group();
      root.name = file.name;
      root.add(gltf.scene);
      this.normalizeRoot(root);
      return {
        root,
        label: file.name
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private normalizeRoot(root: Group): void {
    const bounds = new Box3().setFromObject(root);
    const size = new Vector3();
    const center = new Vector3();
    bounds.getSize(size);
    bounds.getCenter(center);

    const maxAxis = Math.max(size.x, size.y, size.z);
    if (maxAxis <= 0) {
      return;
    }

    const scale = 3 / maxAxis;
    const matrix = new Matrix4()
      .makeTranslation(-center.x, -center.y, -center.z)
      .multiply(new Matrix4().makeScale(scale, scale, scale));

    root.applyMatrix4(matrix);
    root.updateMatrixWorld(true);
  }
}
