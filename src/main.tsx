import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { initTheme } from './lib/theme'
import '@fontsource-variable/atkinson-hyperlegible-next'
import '@fontsource-variable/atkinson-hyperlegible-mono'
import './index.css'

// Light, dark, or follow the OS (the default); picked in the sidebar.
initTheme()

// The offline service worker. When a release is deployed, the new worker takes over and the page
// reloads once onto it, so an open tab never keeps running a build whose files are gone.
registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
