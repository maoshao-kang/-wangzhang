import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

export default defineConfig(({ command }) => ({
  root: rootDir,
  base: './',
  plugins: [vue()],
  define: {
    __OFFLINE__: 'false',
    __API_BASE__: JSON.stringify(command === 'serve' ? 'http://localhost:3000' : '')
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('../../shared', import.meta.url))
    }
  },
  server: {
    port: 5173,
    fs: { allow: [repoRoot] }
  },
  build: {
    outDir: fileURLToPath(new URL('../../dist/plane', import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 3500
  }
}))