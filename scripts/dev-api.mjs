// Local lookup server: rebuilds server/ on change and restarts it.
// The Vite dev server and `npm run preview` forward /api to it (port 8787).
// Settings come from .env when there is one (see .env.example), then the shell.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

const run = (cmd, args) => spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' })
const build = run('npx', ['vite', 'build', '--config', 'vite.server.config.ts', '--watch'])

const wait = setInterval(() => {
  if (!existsSync('dist-server/server.mjs')) return
  clearInterval(wait)
  const server = run('node', ['--env-file-if-exists=.env', '--watch', 'dist-server/server.mjs'])
  const stop = () => {
    build.kill()
    server.kill()
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}, 500)
