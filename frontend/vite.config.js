import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'https://miniroombooking.netlify.app',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'https://miniroombooking.netlify.app',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});

