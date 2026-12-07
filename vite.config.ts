import { defineConfig } from 'vite'
export default defineConfig({
  build: { target: 'esnext', outDir: 'dist', chunkSizeWarningLimit: 4000 },
})
