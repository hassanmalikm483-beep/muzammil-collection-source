import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        filename: 'sw.js',
        manifestFilename: 'manifest.json',
        includeAssets: [
          '.well-known/assetlinks.json',
        ],
        manifest: {
          id: '/',
          name: 'MUZAMMIL COLLECTION',
          short_name: 'MUZAMMIL',
          description: 'MUZAMMIL COLLECTION — Clothing Shop Management System. Created by Malik Hassan Ayub.',
          theme_color: '#080A0F',
          background_color: '#090B10',
          display: 'standalone',
          display_override: ['standalone'],
          orientation: 'any',
          start_url: '/',
          scope: '/',
          prefer_related_applications: false,
          lang: 'en',
          dir: 'ltr',
          categories: ['business', 'productivity', 'shopping'],
          shortcuts: [
            {
              name: 'POS Sales',
              short_name: 'POS',
              description: 'Open Point of Sale billing screen',
              url: '/?page=sales',
              icons: [
                {
                  src: '/icons/icon-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
              ],
            },
            {
              name: 'Stock & Inventory',
              short_name: 'Stock',
              description: 'View clothing inventory and stock',
              url: '/?page=stock',
              icons: [
                {
                  src: '/icons/icon-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
              ],
            },
            {
              name: 'Add Stock',
              short_name: 'Add Stock',
              description: 'Add new products or purchase stock',
              url: '/?page=add-stock',
              icons: [
                {
                  src: '/icons/icon-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
              ],
            },
          ],
          icons: [
            {
              src: '/icons/icon-72x72.png',
              sizes: '72x72',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-96x96.png',
              sizes: '96x96',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-128x128.png',
              sizes: '128x128',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-144x144.png',
              sizes: '144x144',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-152x152.png',
              sizes: '152x152',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-384x384.png',
              sizes: '384x384',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/maskable-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/icons/maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/logo-192.webp',
              sizes: '192x192',
              type: 'image/webp',
              purpose: 'any',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          // Precache ONLY safe static app-shell assets (never API, auth, or private records)
          globPatterns: ['**/*.{js,css,html,ico,png,webp,svg,woff,woff2}'],
          globIgnores: ['**/node_modules/**/*', 'sw.js', 'workbox-*.js'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/manifest\.json$/,
            /^\/manifest\.webmanifest$/,
            /^\/sw\.js$/,
            /^\/firebase-messaging-sw\.js$/,
            /^\/offline\.html$/,
            /^\/_redirects$/,
            /^\/_headers$/,
            /^\/\.well-known\//,
          ],
          runtimeCaching: [
            {
              // Explicitly never cache any same-origin API/auth/session routes
              urlPattern: /^\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'mc-google-fonts-css-v1',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'mc-google-fonts-files-v1',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        // Keep dev SW disabled: vite-plugin-pwa's dev helper invokes import.meta.hot.send
        // before Vite 8's WebSocket connects (and when DISABLE_HMR=true), throwing SendBeforeConnectError.
        // /public/manifest.json handles dev installability and production builds emit dist/sw.js.
        devOptions: {
          enabled: false,
          type: 'module',
          navigateFallback: '/index.html',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds, and keeps manifest.webmanifest synced in dist/. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(process.cwd(), 'dist');
          const srcAssets = path.resolve(process.cwd(), 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const distManifestJson = path.resolve(distDir, 'manifest.json');
          const distManifestWeb = path.resolve(distDir, 'manifest.webmanifest');
          if (fs.existsSync(distManifestJson)) {
            fs.copyFileSync(distManifestJson, distManifestWeb);
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(process.cwd(), '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      fs: {
        deny: [
          '.env',
          '.env.*',
          '*.{db,db-wal,db-shm,sqlite,sqlite3,pem,key,p12,jks,keystore}',
          '**/exports/**',
          '**/backups/**',
          '**/data/**',
          '**/.git/**',
        ],
      },
    },
  };
});
