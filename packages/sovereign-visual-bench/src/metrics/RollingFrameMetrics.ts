import type { RollingFrameSnapshot } from '../types';

export class RollingFrameMetrics {
  private readonly samples: number[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 120) {
    this.maxSamples = maxSamples;
  }

  push(frameMs: number): void {
    this.samples.push(frameMs);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }

  snapshot(): RollingFrameSnapshot {
    if (this.samples.length === 0) {
      return {
        averageFrameMs: 0,
        p95FrameMs: 0,
        maxFrameMs: 0,
        averageFps: 0,
        sampleCount: 0
      };
    }

    const sorted = [...this.samples].sort((a, b) => a - b);
    const sum = this.samples.reduce((total, value) => total + value, 0);
    const averageFrameMs = sum / this.samples.length;
    const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    const p95FrameMs = sorted[p95Index];
    const maxFrameMs = sorted[sorted.length - 1];

    return {
      averageFrameMs,
      p95FrameMs,
      maxFrameMs,
      averageFps: averageFrameMs > 0 ? 1000 / averageFrameMs : 0,
      sampleCount: this.samples.length
    };
  }

  reset(): void {
    this.samples.length = 0;
  }
}
