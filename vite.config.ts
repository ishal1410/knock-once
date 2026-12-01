import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        rappingTable: resolve(import.meta.dirname, 'apps/rapping-table/index.html'),
        jack: resolve(import.meta.dirname, 'apps/jack/index.html'),
      },
    },
  },
});