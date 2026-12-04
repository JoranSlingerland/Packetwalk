/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// `npm run preview` sends the same CSP as production nginx, read from its snippet,
// so a CSP break shows up locally before it ships.
const nginxHeaders = readFileSync(new URL('./nginx/security-headers.conf', import.meta.url), 'utf8')
const csp = /Content-Security-Policy "([^"]+)"/.exec(nginxHeaders)?.[1]
if (!csp) throw new Error('Content-Security-Policy not found in nginx/security-headers.conf')

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
    include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
  },
})
