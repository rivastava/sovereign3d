# Compare Studio

`compare-studio` is the first public app in `sovereign3d`.

It is intentionally small:

- drag and drop a `GLB` or `GLTF`
- inspect transparent material behavior
- toggle transparency policies on a modern `three` baseline

## Current State

Implemented today:

- latest `three` baseline scaffold
- Vite + TypeScript app
- drag-and-drop `GLB/GLTF` loading
- built-in transparency benchmark scenes
- lifecycle load/unload stress controls
- live scene and runtime stats
- featured public modes:
  - standard
  - sovereign layered
- developer reference modes:
  - weighted OIT
  - alpha hash
  - alpha-to-coverage
  - single-pass transparency
- sovereign layered diagnostics:
  - capability reporting
  - unsupported material reasons
  - scene analysis views

Planned next:

- depth peeling
- visual debug overlays for sovereign layered
- benchmark capture hooks
- WebGPU-backed advanced rendering paths

## Commands

From the repo root:

```bash
pnpm install
pnpm --filter @sovereign3d/compare-studio dev
```

Build:

```bash
pnpm --filter @sovereign3d/compare-studio build
```
