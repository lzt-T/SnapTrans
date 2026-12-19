import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Vite 配置：对接 Tauri 2 开发端口 1425 与 @/ 路径别名 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  clearScreen: false,
  server: {
    port: 1425,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
});
