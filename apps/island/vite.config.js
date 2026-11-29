import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const apiTarget = process.env.ISLAND_API || 'http://localhost:3000'

export default defineConfig({
  root: rootDir,
  base: './',
  plugins: [vue()],
  define: {
    __OFFLINE__: 'false',
    __API_BASE__: JSON.stringify('')
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('../../shared', import.meta.url)),
      '@plane': fileURLToPath(new URL('../plane-hall/src', import.meta.url))
    }
  },
  server: {
    port: 5175,
    fs: { allow: [repoRoot] },
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true }
    }
  },
  build: {
    outDir: fileURLToPath(new URL('../../dist/island', import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 3500
  }
})
