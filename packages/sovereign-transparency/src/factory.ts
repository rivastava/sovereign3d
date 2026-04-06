import type { WebGLRenderer } from 'three';
import { TransparencyEngine } from './TransparencyEngine';
import type { TransparencyEngineOptions } from './types';

export function createTransparencyEngine(
  renderer: WebGLRenderer,
  options: TransparencyEngineOptions = {}
): TransparencyEngine {
  return new TransparencyEngine(renderer, options);
}
