import type { Group } from 'three';

export type BenchmarkSceneId =
  | 'mixed-transmission'
  | 'intersecting-panes'
  | 'glass-shell'
  | 'glass-atrium'
  | 'bottle-cluster'
  | 'nested-lens-stack'
  | 'alpha-card-stack'
  | 'layered-shells';

export interface BenchmarkSceneDefinition {
  id: BenchmarkSceneId;
  label: string;
  description: string;
  focusAreas: string[];
  createRoot(): Group;
}

export interface RollingFrameSnapshot {
  averageFrameMs: number;
  p95FrameMs: number;
  maxFrameMs: number;
  averageFps: number;
  sampleCount: number;
}
