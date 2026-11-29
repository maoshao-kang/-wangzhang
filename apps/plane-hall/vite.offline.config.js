import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { fileURLToPath, URL } from 'node:url'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

// 离线单文件版：A + B + 题库工坊，dist/index.html 双击可玩
export default defineConfig({
  root: rootDir,
  base: './',
  // 手势模型只服务在线版的摄像头识别；离线单文件版保持单文件，不拷贝 public。
  publicDir: false,
  plugins: [vue(), viteSingleFile({ removeViteModuleLoader: true })],
  define: {
    __OFFLINE__: 'true',
    __API_BASE__: '""'
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('../../shared', import.meta.url))
    }
  },
  build: {
    outDir: fileURLToPath(new URL('../../dist', import.meta.url)),
    emptyOutDir: false,
    assetsInlineLimit: 100 * 1024 * 1024,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000
  }
})