import { describe, expect, it } from 'vitest';
import { SovereignLayeredMethod } from './SovereignLayeredMethod';

describe('SovereignLayeredMethod', () => {
  it('uses a preserving tail mode in the live preview path', () => {
    const method = new SovereignLayeredMethod();

    const report = method.getRuntimeReport();

    expect(report.champion.tailMode).toBe('drop-farthest');
    expect(report.effectiveTailMode).toBe('weighted-collapse');
    expect(report.storageRenderActive).toBe(false);
    expect(report.storageComputeReady).toBe(false);

    method.dispose();
  });

  it('switches sovereign experiment presets into the runtime report', () => {
    const method = new SovereignLayeredMethod();

    method.setExperimentPreset('weakspot-v2');

    const report = method.getRuntimeReport();

    expect(report.activePresetId).toBe('weakspot-v2');
    expect(report.activePresetLabel).toBe('Weakspot v2');
    expect(report.champion.surfaceColorGain).toBe(1.6);
    expect(report.champion.transmissionGain).toBe(1.3);

    method.dispose();
  });

  it('exposes the lab card hybrid preset through the runtime report', () => {
    const method = new SovereignLayeredMethod();

    method.setExperimentPreset('lab-card-hybrid-v1');

    const report = method.getRuntimeReport();

    expect(report.activePresetId).toBe('lab-card-hybrid-v1');
    expect(report.activePresetLabel).toBe('Lab Card Hybrid v1');
    expect(report.champion.layerBudget).toBe(1);
    expect(report.champion.tailGain).toBe(1.1);

    method.dispose();
  });

  it('exposes the lab glass refraction preset through the runtime report', () => {
    const method = new SovereignLayeredMethod();

    method.setExperimentPreset('lab-glass-refraction-v1');

    const report = method.getRuntimeReport();

    expect(report.activePresetId).toBe('lab-glass-refraction-v1');
    expect(report.activePresetLabel).toBe('Lab Glass Refraction v1');
    expect(report.champion.transmissionMode).toBe('screen-refraction');
    expect(report.champion.transmissionGain).toBe(1.55);

    method.dispose();
  });
});
