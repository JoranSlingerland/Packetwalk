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

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable, and works offline: a service worker precaches the built app.
    // It never handles /api, so online lookups always go to the network.
    VitePWA({
      registerType: 'autoUpdate',
      // src/main.tsx registers the worker through virtual:pwa-register (bundled, so the CSP's
      // script-src 'self' allows it). With 'auto' the plugin then injects no script of its own and
      // turns on skipWaiting and clientsClaim, so a new release takes over at once; with 'script'
      // it left them off, and each new worker waited until every tab and the installed app closed.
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
        navigateFallbackDenylist: [/^\/api\//],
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
