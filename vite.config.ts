/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// `npm run preview` sends the same CSP as production nginx, read from its snippet,
// so a CSP break shows up locally before it ships.
const nginxHeaders = readFileSync(new URL('./nginx/security-headers.conf', import.meta.url), 'utf8')
const csp = /Content-Security-Policy "([^"]+)"/.exec(nginxHeaders)?.[1]
if (!csp) throw new Error('Content-Security-Policy not found in nginx/security-headers.conf')

// The release this build is, from the image build (CI passes the tag's version, "edge" on main);
// "dev" for a local build. Baked into the bundle and written to /version.json, which an open page
// reads to name the version it can update to.
const appVersion = process.env.APP_VERSION || 'dev'
const appCommit = (process.env.APP_COMMIT ?? '').slice(0, 7)

export default defineConfig({
  define: {
    'import.meta.env.APP_VERSION': JSON.stringify(appVersion),
    'import.meta.env.APP_COMMIT': JSON.stringify(appCommit),
  },
  plugins: [
    {
      name: 'packetwalk-version',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version: appVersion, commit: appCommit }),
        })
      },
    },
    react(),
    tailwindcss(),
    // Installable, and works offline: a service worker precaches the built app.
    // It never handles /api, so online lookups always go to the network.
    VitePWA({
      // A new release installs in the background and waits; src/lib/update.ts asks the user
      // (update now, later, or dismiss) and then tells the waiting worker to take over.
      registerType: 'prompt',
      // src/lib/update.ts registers the worker through virtual:pwa-register (bundled, so the CSP's
      // script-src 'self' allows it); 'auto' then injects no script of its own.
      injectRegister: 'auto',
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Packetwalk',
        short_name: 'Packetwalk',
        description: 'Local-first networking toolkit: subnetting, Azure network planning and offline analysis.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#14181e',
        theme_color: '#14181e',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // The sign-in pages must reach the server: /oauth2/callback finishes signing in.
        navigateFallbackDenylist: [/^\/api\//, /^\/oauth2\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // The optional lookup server (npm run dev:api), like nginx does in production.
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  preview: {
    headers: { 'Content-Security-Policy': csp },
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
