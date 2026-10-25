import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// dev 代理：/api 与 /media 转发到 Hono（3001）。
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
          {
            // 样张图片：CacheFirst，LRU 300 条 / 30 天，超配额即清
            urlPattern: /\/media\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'media',
              expiration: {
                maxEntries: 300,
                maxAgeSeconds: 60 * 60 * 24 * 30,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // 数据接口：NetworkFirst（网络优先）。
            // 不能用 StaleWhileRevalidate——旧数据先返回会吞掉变更后的 refetch，
            // 导致增删改之后页面必须手动刷新才能看到新数据（在线时永远直达服务器，
            // 离线/超时才回退缓存，保住野外弱网可看）
            // /api/export 刻意排除：导出是二进制下载（xlsx 可达数 MB），
            // 进 50 条上限的 api 缓存会挤掉正常接口数据、离线时还会回放旧文件
            urlPattern: /\/api\/(?!export).*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001',
      '/media': 'http://127.0.0.1:3001',
    },
  },
});
