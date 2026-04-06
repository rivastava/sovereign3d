export type FeaturedRenderMode = 'standard' | 'sovereign-layered';

export type LegacyRenderMode =
  | 'alpha-hash'
  | 'alpha-to-coverage'
  | 'single-pass-transparency'
  | 'weighted-oit';

export type AvailableRenderMode = FeaturedRenderMode | LegacyRenderMode;

export interface RenderModeDescriptor {
  id: AvailableRenderMode;
  label: string;
  description: string;
  featured: boolean;
  ready: boolean;
}

export const RENDER_MODES: RenderModeDescriptor[] = [
  {
    id: 'standard',
    label: 'Standard',
    description: 'Stock three.js transparent material behavior.',
    featured: true,
    ready: true
  },
  {
    id: 'sovereign-layered',
    label: 'Sovereign Layered',
    description:
      'Experimental sovereign layered transparency candidate. Use this for side-by-side inspection against the three.js baseline.',
    featured: true,
    ready: true
  },
  {
    id: 'weighted-oit',
    label: 'Weighted OIT',
    description:
      'Legacy weighted accumulation reference mode for approximate order-independent transparency.',
    featured: false,
    ready: true
  },
  {
    id: 'alpha-hash',
    label: 'Alpha Hash',
    description:
      'Uses alpha hashed transparency to reduce sorting errors at the cost of noise.',
    featured: false,
    ready: true
  },
  {
    id: 'alpha-to-coverage',
    label: 'Alpha To Coverage',
    description:
      'Uses alpha-to-coverage for smoother edges with MSAA-friendly masking behavior.',
    featured: false,
    ready: true
  },
  {
    id: 'single-pass-transparency',
    label: 'Single Pass',
    description:
      'Forces single-pass rendering on double-sided transparent materials to inspect draw-cost and artifact tradeoffs.',
    featured: false,
    ready: true
  }
];
