import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function buildExternalOriginRegex(rawUrl?: string): RegExp | null {
  if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
    return null;
  }
  try {
    const origin = new URL(rawUrl).origin;
    const escaped = origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escaped}(?:/|$)`, 'i');
  } catch {
    return null;
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const runtimeCaching: NonNullable<
    NonNullable<Parameters<typeof VitePWA>[0]>['workbox']
  >['runtimeCaching'] = [
    {
      urlPattern: ({ url }) => url.pathname === '/api' || url.pathname.startsWith('/api/'),
      handler: 'NetworkOnly',
    },
    {
      urlPattern: ({ url }) => url.pathname === '/uploads' || url.pathname.startsWith('/uploads/'),
      handler: 'NetworkOnly',
    },
  ];

  const apiHostRegex = buildExternalOriginRegex(env.VITE_API_URL);
  if (apiHostRegex) {
    runtimeCaching.push({
      urlPattern: apiHostRegex,
      handler: 'NetworkOnly',
    });
  }

  const backendOriginRegex = buildExternalOriginRegex(env.VITE_BACKEND_ORIGIN);
  if (backendOriginRegex) {
    runtimeCaching.push({
      urlPattern: backendOriginRegex,
      handler: 'NetworkOnly',
    });
  }

  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png', 'sw-push.js'],
        manifest: {
          name: 'AL QASR Stock',
          short_name: 'AL QASR',
          description: 'AL QASR Stationery Stock Updation & Replenishment System',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#F8FAFC',
          theme_color: '#172554',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          importScripts: ['/sw-push.js'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api(?:\/|$)/,
            /^\/uploads(?:\/|$)/,
            /^\/manifest\.webmanifest$/,
            /^\/sw\.js$/,
            /^\/sw-push\.js$/,
            /^\/registerSW\.js$/,
            /^\/workbox-.*\.js$/,
          ],
          globPatterns: ['**/*.{js,css,html,svg,ico}'],
          runtimeCaching,
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
        '/uploads': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
      },
    },
  };
});
