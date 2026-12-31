import { defineConfig } from 'vite';

export default defineConfig({
  // Relatif, jadi jalan di /sisa-bara/ (GitHub Pages) maupun di akar.
  base: './',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  // Three.js sendirian sudah di atas batas peringatan bawaan.
  build: { chunkSizeWarningLimit: 1000 },
});
