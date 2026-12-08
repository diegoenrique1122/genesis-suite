import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

import { registerGenesisServiceWorker } from './services/pushNotifications.js'
import { installStaleBundleRecovery } from './services/staleBundleRecovery.js'
import { supabase } from './supabaseClient'
import { initSessionStore } from './session/sessionStore.js'

installStaleBundleRecovery()

// F7.2b: una sola escucha de Supabase Auth para toda la app, antes de pintar (recibe también PASSWORD_RECOVERY y el retorno
// desde enlaces de autenticación aunque Login aún no esté cargado).
initSessionStore(supabase)

registerGenesisServiceWorker().catch((error) => {
  console.error(
    'Genesis service worker registration error:',
    error
  )
})

import { GenesisModeProvider } from './contexts/GenesisModeContext.jsx'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <GenesisModeProvider>
      <App />
    </GenesisModeProvider>
  </React.StrictMode>,
)