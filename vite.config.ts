import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// base: './' – web funguje na GitHub Pages v podadresáři repozitáře i lokálně.
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 120000 },
} as any);
