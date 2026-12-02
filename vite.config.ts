import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// La app se compila a dist/ y el Worker la sirve como assets.
// En desarrollo, /api se redirige al Worker local (wrangler dev en el puerto 8787).
export default defineConfig({
  plugins: [preact()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { host: true, proxy: { '/api': 'http://localhost:8787' } },
  test: { include: ['test/**/*.test.ts'] },
} as any);
