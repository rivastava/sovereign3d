# sovereign3d

`sovereign3d` is a WebGPU-first rendering workspace for advanced real-time glass, transparency, and visual benchmarking on the web.

This repository is for public runtime code and public-facing benchmark surfaces.

## Status

This project is currently **experimental**.

- The compare app is usable for internal and public inspection.
- Rendering methods under `Sovereign Layered` are research-grade and may change quickly.
- The codebase is organized for public development, but not every renderer path should be treated as production-ready yet.

## Scope

The first public focus areas are:

- `apps/compare-studio`
  A lightweight drag-and-drop comparison app for loading GLB/GLTF scenes and toggling rendering methods side by side.
- `packages/sovereign-transparency`
  Advanced transparency, transmission, and glass rendering methods for real-time web rendering, including the Sovereign Layered research path.
- `packages/sovereign-visual-bench`
  Scene suites and metrics for evaluating visual quality, stability, and cost.

## Repository Rules

- Keep this repo public-code clean.
- Do not commit experimental notes, benchmark captures, generated reports, or local research artifacts here.
- Keep large experiment outputs and private iteration material outside this repository.
- Favor modular packages over one monolithic application.

## Technical Direction

- WebGPU-first
- Modern `three` as the integration layer for the first compare app
- Reusable renderer subsystems packaged independently from the demo app
- Benchmark-driven development for transparency, transmission, and material quality
- Keep public runtime code here and private discovery outputs outside this repo

## Initial Layout

```text
apps/
  compare-studio/
packages/
  sovereign-transparency/
  sovereign-visual-bench/
```

## Why One Workspace

The public direction is a shared rendering workspace rather than separate repos at the start:

- the compare app needs the same benchmark scenes as the rendering packages
- transparency and visual benchmark work share infrastructure
- the packages can still be split out later if one of them becomes a standalone product

## Quick Start

```bash
pnpm install
pnpm dev:compare
```

Run the transparency tests:

```bash
pnpm test:transparency
```

Build the compare app:

```bash
pnpm build:compare
```

## Current Product Shape

The recommended first shipped surface is not a general-purpose viewer. It is:

- a lightweight comparison app for drag-and-drop GLB/GLTF scenes
- plus reusable rendering packages that can be consumed independently

This keeps the demo useful while making the real value portable.

## Publishing Notes

- License: [MIT](./LICENSE)
- Contributing guide: [CONTRIBUTING.md](./CONTRIBUTING.md)
- Change log: [CHANGELOG.md](./CHANGELOG.md)
