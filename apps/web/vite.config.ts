import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const buildEnv = loadEnv(mode, process.cwd(), '');
  const apiBase = buildEnv.VITE_API_BASE_URL?.trim();
  if (mode === 'production' && apiBase && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(apiBase)) {
    throw new Error('VITE_API_BASE_URL points to localhost in a production build. Set it to /api/v1 or the deployed API URL.');
  }

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:4000',
          changeOrigin: true,
        },
      },
    },
  };
});
