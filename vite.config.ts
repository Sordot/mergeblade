/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/')) {
            return 'vendor';
          }
          if (
            normalized.includes('/src/engine/') ||
            normalized.includes('/src/data/')
          ) {
            return 'engine';
          }
          if (normalized.includes('/src/renderer/')) {
            return 'renderer';
          }
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
  },
});
