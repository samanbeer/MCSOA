import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
