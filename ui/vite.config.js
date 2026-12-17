import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'path';

export default defineConfig({
  plugins: [svelte({ configFile: resolve(__dirname, 'svelte.config.js') })],
  root: resolve(__dirname, 'src/pages'),
  publicDir: resolve(__dirname, '../assets/ui'),
  base: './',
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'src/pages/index.html'),
        login: resolve(__dirname, 'src/pages/login.html'),
      },
    },
  },
  resolve: {
    alias: {
      '$lib': resolve(__dirname, 'src/lib'),
      '$components': resolve(__dirname, 'src/components'),
    },
  },
});
