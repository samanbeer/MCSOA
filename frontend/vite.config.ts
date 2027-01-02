import { defineConfig } from 'vite';
import legacy from '@vitejs/plugin-legacy';
import react from '@vitejs/plugin-react';
import { oldBrowsers } from './old-browsers';

export default defineConfig({
  plugins: [
    react(),
    // Old phones with Android 7 may still have a browser from 2016. Newer ones do not load this.
    legacy({ targets: ['chrome >= 51'] }),
    oldBrowsers(),
  ],
  build: { cssTarget: 'chrome51' },
  server: {
    port: 5173,
    proxy: {
      // Keep the original Host header: the backend compares it with Origin
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
        changeOrigin: false,
      },
    },
  },
});
