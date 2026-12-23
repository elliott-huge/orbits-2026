import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs work from any GitHub Pages repository subpath.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
