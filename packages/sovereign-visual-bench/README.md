# sovereign-visual-bench

`@sovereign3d/visual-bench` provides reusable scene suites and lightweight metrics for evaluating transparency and material rendering behavior.

It is intentionally small in the first phase:

- built-in benchmark scenes for common transparency failure cases
- scene metadata describing which artifact classes each scene is meant to expose
- rolling frame metrics that can be reused by demo apps and package-level experiments

This package is for reusable code only. Large captures and benchmark results should stay outside the public repo.
