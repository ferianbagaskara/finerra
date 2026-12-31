import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const buildId =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env?.FINERRA_BUILD_ID ?? Date.now().toString(36);

export default defineConfig({
  base: './',
  define: {
    __FINERRA_BUILD_ID__: JSON.stringify(buildId),
  },
  plugins: [
    react(),
    tailwindcss(),

  ],
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (!normalized.includes('/node_modules/')) return undefined;
          if (
            normalized.includes('/recharts/') ||
            normalized.includes('/d3-') ||
            normalized.includes('/victory-vendor/') ||
            normalized.includes('/react-redux/') ||
            normalized.includes('/@reduxjs/toolkit/') ||
            normalized.includes('/immer/')
          ) {
            return 'charts-vendor';
          }
          if (normalized.includes('/@radix-ui/')) {
            return 'radix-vendor';
          }
          if (normalized.includes('/lucide-react/')) {
            return 'icons-vendor';
          }
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (
            normalized.includes('/zod/') ||
            normalized.includes('/zustand/') ||
            normalized.includes('/idb-keyval/')
          ) {
            return 'schema-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
