import { serve } from '@hono/node-server'
import { createApp } from './app'
import { loadConfig } from './config'
import { createServices } from './services'

const config = loadConfig()
const services = await createServices(config)
const app = createApp(services, {
  rateLimitPerMinute: config.rateLimitPerMinute,
  portChecksPerMinute: config.portChecksPerMinute,
  allowedEmails: config.allowedEmails,
})

const server = serve({ fetch: app.fetch, port: config.port, serverOptions: { requestTimeout: 45_000 } }, () => {
  const on = services
    .status()
    .providers.map((p) => `${p.id}${p.enabled ? '' : ' (off)'}`)
    .join(', ')
  console.log(`Packetwalk lookup server on :${config.port}; providers: ${on}`)
  const n = config.allowedEmails.length
  console.log(n ? `Sign-in required: ${n} allowed ${n === 1 ? 'account' : 'accounts'}` : 'No sign-in: ALLOWED_EMAILS is not set')
})

const stop = () => server.close(() => process.exit(0))
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
