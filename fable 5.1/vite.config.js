import { defineConfig } from 'vite';

// Relative base so the built dist/ works from file:// (Electron) and in Capacitor's WebView.
export default defineConfig({
  base: './',
  server: { port: 5181, host: true },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks: { phaser: ['phaser'] }
      }
    }
  }
});
