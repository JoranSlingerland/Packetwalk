import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App'
import { initTheme } from './lib/theme'
import { startUpdateChecks } from './lib/update'
import '@fontsource-variable/atkinson-hyperlegible-next'
import '@fontsource-variable/atkinson-hyperlegible-mono'
import './index.css'

// Light, dark, or follow the OS (the default); picked in the sidebar.
initTheme()

// The offline service worker, and the check for a newer release (src/lib/update.ts).
startUpdateChecks()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
