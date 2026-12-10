import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Read VITE_* variables from the project-root .env shared with the server.
  // Only VITE_-prefixed values reach the browser; DATABASE_URL etc. stay server-side.
  envDir: '..',
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000' },
  },
});
