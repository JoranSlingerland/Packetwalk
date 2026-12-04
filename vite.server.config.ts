import { defineConfig } from 'vite'

// Bundles the lookup server (server/main.ts) and its dependencies into one
// file, so its image needs only Node and the geo database.
export default defineConfig({
  build: {
    ssr: 'server/main.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'server.mjs' } },
  },
  ssr: { noExternal: true, target: 'node' },
})
