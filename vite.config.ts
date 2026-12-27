import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// dev 代理：/api（含受保护媒体 /api/media/*）转发到 Hono（3001）。
// 注意用 127.0.0.1 而非 localhost，避免 Windows 下 Node 解析到 IPv6 导致代理 ECONNREFUSED。
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 更新策略：检测到新版本时不自动刷新页面（避免操作中状态归零），
      // 由 UpdatePrompt 组件提示用户确认刷新（virtual:pwa-register/react）
      registerType: 'prompt',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'ShutterMap · 摄影机位工作台',
        short_name: 'ShutterMap',
        description: '在地图上沉淀你的每一个摄影机位：位置、朝向、焦段、样张与备注。',
        lang: 'zh-CN',
        theme_color: '#0c0a09',
        background_color: '#0c0a09',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 关键：新 SW 激活后立即接管现有页面（clients.claim），页面才会收到 controllerchange。
        // registerType: 'prompt' 只把 skipWaiting 交给用户点击触发；若缺 clientsClaim，
        // 点击后新 SW 虽已激活，但旧页面不会被接管，workbox-window 的 controlling 事件不触发，
        // 表现为「点立即刷新没有任何反应」（2026-10 实锤）。
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        runtimeCaching: [
          {
            // 瓦片：CacheFirst，LRU 300 条 / 14 天（§7.5 野外弱网可用）。
            // 天地图（t{0-7}.tianditu.gov.cn 瓦片 + api.tianditu.gov.cn 搜索接口）按其
            // 服务条款禁止持久缓存/批量下载，刻意不在此列（§7.1/§7.8），勿加。
            // （EOX s2cloudless 曾随 §7.15 影像源接入并加缓存，2026-10-25 用户反馈
            //   10m 分辨率不满足需求移除该源，缓存规则同步撤销）
            urlPattern: /^https:\/\/(tile\.openstreetmap\.org|server\.arcgisonline\.com)\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-tiles',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Phase 1（ADR 0001/0002）：/api/*（含认证数据与受保护媒体 /api/media/*）与旧 /media/*
          // 刻意不配置运行时缓存——避免同一浏览器切换账号/退出后离线缓存泄漏；仅保留 app shell 与
          // 公共地图瓦片缓存。AuthGate 会在启动/退出/401 时清理旧版本遗留的 api、media cache。
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001',
    },
  },
});
