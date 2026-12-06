import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devRegistryOrigin = env.VITE_DEV_REGISTRY_ORIGIN || 'http://localhost:5000';

  return {
    plugins: [react()],
    server: {
      proxy: {
        '/v2': {
          target: devRegistryOrigin,
          changeOrigin: true,
          secure: true,
        },
        '/registry-meta': {
          target: devRegistryOrigin,
          changeOrigin: true,
          secure: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      css: true,
    },
  };
});
