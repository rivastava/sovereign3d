# Contributing

Thanks for contributing to `sovereign3d`.

## Development Setup

```bash
pnpm install
pnpm dev:compare
```

Useful checks:

```bash
pnpm test:transparency
pnpm build:compare
```

## Contribution Guidelines

- Keep the repo public-code clean.
- Do not commit local benchmark captures, generated reports, research notes, or private lab artifacts.
- Prefer focused package-level changes over unrelated workspace churn.
- If a renderer path is experimental, describe it honestly in docs and UI.
- Keep new public APIs small and intentional.

## Pull Request Checklist

- The app builds successfully.
- Transparency tests pass.
- No local machine paths or private research references were introduced.
- New docs describe the current state honestly.

## Scope

This repository is best suited for:

- rendering runtime code
- benchmark scenes
- compare-studio UX for inspecting rendering methods
- reusable packages for transparency, visual benchmarking, and related rendering infrastructure

Private discovery loops and large experiment outputs should stay outside this repo.
