import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the built site works from any path - a subfolder, GitHub Pages,
// or a file:// preview - without a rebuild.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173 },
});
