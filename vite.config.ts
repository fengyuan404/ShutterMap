import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// dev 代理：/api 与 /media 转发到 Hono（3001）。
// 注意用 127.0.0.1 而非 localhost，避免 Windows 下 Node 解析到 IPv6 导致代理 ECONNREFUSED。
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001',
      '/media': 'http://127.0.0.1:3001',
    },
  },
});
