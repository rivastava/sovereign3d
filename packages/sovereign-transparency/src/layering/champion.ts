import type { SovereignLayeredChampionConfig } from '../types';
import {
  DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID,
  SOVEREIGN_LAYERED_EXPERIMENT_PRESETS
} from './experimentPresets';

export const SOVEREIGN_LAYERED_V1_CHAMPION: SovereignLayeredChampionConfig = {
  ...SOVEREIGN_LAYERED_EXPERIMENT_PRESETS[
    DEFAULT_SOVEREIGN_LAYERED_EXPERIMENT_PRESET_ID
  ].champion
};
