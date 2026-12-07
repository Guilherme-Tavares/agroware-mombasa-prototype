import { RefreshCcw, X } from 'lucide-react'
import { useRegisterSW } from 'virtual:pwa-register/react'

// Aviso de nova versão do PWA (registerType 'prompt'). Um deploy novo só assume
// quando o usuário confirma, para não recarregar no meio de um cadastro. O app
// instalado costuma ficar aberto por dias, então a busca por atualização também
// roda periodicamente, e não só ao abrir.

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000

export default function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return
      setInterval(() => {
        if (navigator.onLine) registration.update().catch(() => {})
      }, UPDATE_CHECK_INTERVAL_MS)
    },
  })

  if (!needRefresh) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed z-50 left-4 right-4 bottom-20 lg:bottom-6 lg:left-auto lg:right-6 lg:w-96 flex items-center gap-3 rounded-2xl bg-gray-900 text-white shadow-lg px-4 py-3"
    >
      <p className="flex-1 text-body">Nova versão disponível</p>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-primary text-white text-button font-medium hover:bg-primary-dark transition-colors"
      >
        <RefreshCcw size={14} aria-hidden="true" />
        Atualizar
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label="Dispensar aviso de nova versão"
        className="flex items-center justify-center w-9 h-9 rounded-lg text-gray-300 hover:bg-white/10 transition-colors"
      >
        <X size={16} />
      </button>
    </div>
  )
}
