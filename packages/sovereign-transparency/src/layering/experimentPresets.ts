import type {
  SovereignLayeredChampionConfig,
  SovereignLayeredExperimentPreset,
  SovereignLayeredExperimentPresetId
} from '../types';

function buildPreset(
  id: SovereignLayeredExperimentPresetId,
  label: string,
  description: string,
  objective: string,
  champion: SovereignLayeredChampionConfig
): SovereignLayeredExperimentPreset {
  return {
    id,
    label,
    description,
    objective,
    champion
  };
}

export const DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID: SovereignLayeredExperimentPresetId =
  'lab-glass-atrium-v1';

export const SOVEREIGN_LAYERED_EXPERIMENT_PRESETS: Record<
  SovereignLayeredExperimentPresetId,
  SovereignLayeredExperimentPreset
> = {
  'lab-glass-atrium-v1': buildPreset(
    'lab-glass-atrium-v1',
    'Lab Glass Atrium v1',
    'Glass-only atrium-weighted champion from the private shell search lane, tuned for nested shells, textured lenses, and dense transmission overlap.',
    'Glass-only frontier with atrium-family promotion',
    {
      layerBudget: 2,
      tileSize: 6,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'attenuated-mix',
      transmissionGain: 1.45,
      roughnessGain: 0.05,
      tailGain: 1.0,
      surfaceAlphaGain: 1.1,
      surfaceColorGain: 1.6
    }
  ),
  'lab-glass-refraction-v1': buildPreset(
    'lab-glass-refraction-v1',
    'Lab Glass Refraction v1',
    'Opt-in glass experiment that adds a normal-driven refracted background lookup on top of the stable shell-aware glass preview.',
    'Screen-space refraction surrogate for shell and bottle scenes',
    {
      layerBudget: 2,
      tileSize: 6,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'screen-refraction',
      transmissionGain: 1.55,
      roughnessGain: 0.08,
      tailGain: 1.0,
      surfaceAlphaGain: 1.08,
      surfaceColorGain: 1.55
    }
  ),
  'lab-card-hybrid-v1': buildPreset(
    'lab-card-hybrid-v1',
    'Lab Card Hybrid v1',
    'Fence-targeted card transparency champion from the private hybrid search lane, intended for alpha-card and thin-plane scenes.',
    'Hybrid hash/stochastic front coverage with shell guard holdout',
    {
      layerBudget: 1,
      tileSize: 8,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'attenuated-mix',
      transmissionGain: 1.1,
      roughnessGain: 0.15,
      tailGain: 1.1,
      surfaceAlphaGain: 1.0,
      surfaceColorGain: 1.0
    }
  ),
  'lab-regime-split-v1': buildPreset(
    'lab-regime-split-v1',
    'Lab Regime Split v1',
    'Current lab regime-split candidate: shell champion by default, with a card-aware branch for dense alpha-card scenes.',
    'Shell/card regime split from the lab frontier',
    {
      layerBudget: 2,
      tileSize: 8,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'attenuated-mix',
      transmissionGain: 1.35,
      roughnessGain: 0.15,
      tailGain: 1.0,
      surfaceAlphaGain: 1.15,
      surfaceColorGain: 1.7
    }
  ),
  'lab-champion-v1': buildPreset(
    'lab-champion-v1',
    'Lab Champion v1',
    'Current lab champion from the unified robust holdout frontier.',
    'Unified robust holdout frontier',
    {
      layerBudget: 2,
      tileSize: 8,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'attenuated-mix',
      transmissionGain: 1.35,
      roughnessGain: 0.15,
      tailGain: 1.0,
      surfaceAlphaGain: 1.15,
      surfaceColorGain: 1.7
    }
  ),
  'balanced-v1': buildPreset(
    'balanced-v1',
    'Balanced v1',
    'Balanced storage candidate from the earlier holdout-winning search surface.',
    'Overall storage-balanced quality/performance',
    {
      layerBudget: 2,
      tileSize: 16,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'attenuated-mix',
      transmissionGain: 1.1,
      roughnessGain: 0.75,
      tailGain: 1.0,
      surfaceAlphaGain: 1.0,
      surfaceColorGain: 1.3
    }
  ),
  'refine-v2': buildPreset(
    'refine-v2',
    'Refine v2',
    'Refined storage champion from the broader follow-up search and holdout pass.',
    'Broader storage-refinement search',
    {
      layerBudget: 2,
      tileSize: 16,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'attenuated-mix',
      transmissionGain: 1.2,
      roughnessGain: 0.6,
      tailGain: 1.0,
      surfaceAlphaGain: 1.0,
      surfaceColorGain: 1.45
    }
  ),
  'weakspot-v2': buildPreset(
    'weakspot-v2',
    'Weakspot v2',
    'Sharper candidate aimed at the weak pane and alpha-card families.',
    'Weak-family recovery search',
    {
      layerBudget: 2,
      tileSize: 16,
      retentionMode: 'transmission-priority',
      tailMode: 'drop-farthest',
      transmissionMode: 'attenuated-mix',
      transmissionGain: 1.3,
      roughnessGain: 0.45,
      tailGain: 1.0,
      surfaceAlphaGain: 1.1,
      surfaceColorGain: 1.6
    }
  )
};

export const SOVEREIGN_LAYERED_EXPERIMENT_PRESET_LIST = Object.values(
  SOVEREIGN_LAYERED_EXPERIMENT_PRESETS
);
