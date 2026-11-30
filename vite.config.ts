import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from https://<user>.github.io/cfb-rankings/ on GitHub Pages.
export default defineConfig({
  base: '/cfb-rankings/',
  plugins: [react()],
});
