import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: {
      '@sovereign3d/visual-bench': fileURLToPath(
        new URL('../../packages/sovereign-visual-bench/src/index.ts', import.meta.url)
      ),
      '@sovereign3d/sovereign-transparency': fileURLToPath(
        new URL('../../packages/sovereign-transparency/src/index.ts', import.meta.url)
      )
    }
  },
  server: {
    host: '0.0.0.0',
    port: 4173
  }
});
