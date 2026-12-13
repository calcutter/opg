import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { watch: { ignored: ['**/native/**', '**/.opg-checks/**'] } },
  build: { chunkSizeWarningLimit: 1700 }
});
