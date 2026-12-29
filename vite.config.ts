import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  // Relative base so assets resolve under the GitHub Pages sub-path.
  base: './',
  server: {
    port: 5173,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        showcase: resolve(__dirname, 'showcase.html'),
        worlds: resolve(__dirname, 'worlds.html'),
        guide: resolve(__dirname, 'guide.html'),
        play: resolve(__dirname, 'play.html'),
        studio: resolve(__dirname, 'studio.html'),
      },
    },
  },
});
