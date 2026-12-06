import type { ReactNode } from 'react'
import { AlertTriangle, Loader2, RefreshCcw } from 'lucide-react'
import AgrowareLogo from '@/assets/logo/AgrowareLogo.tsx'
import { useHydrationStatus } from '@/hooks/useHydration'

// Segura o aplicativo até os dados do dispositivo serem lidos do IndexedDB.
// Em caso de falha de leitura, não abre o app (qualquer gravação apagaria os
// dados salvos): mostra o erro e oferece recarregar.

export default function HydrationGate({ children }: { children: ReactNode }) {
  const status = useHydrationStatus()

  if (status === 'ready') return <>{children}</>

  return (
    <div className="min-h-svh flex flex-col items-center justify-center gap-6 p-6 bg-gray-50">
      <AgrowareLogo size={56} />
      {status === 'loading' ? (
        <div role="status" aria-live="polite" className="flex items-center gap-2 text-caption text-gray-400">
          <Loader2 className="animate-spin text-primary" size={18} />
          Carregando dados do dispositivo…
        </div>
      ) : (
        <div role="alert" className="max-w-sm text-center flex flex-col items-center gap-3">
          <div className="flex items-center gap-2 text-alert-dark">
            <AlertTriangle size={18} />
            <span className="text-body font-medium">Não foi possível ler os dados deste dispositivo</span>
          </div>
          <p className="text-caption text-gray-500">
            Nada foi apagado. Recarregue a página; se o problema continuar, verifique se o
            navegador está com o armazenamento do site bloqueado.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="flex items-center justify-center gap-2 h-11 px-5 rounded-input bg-primary text-white font-medium hover:bg-primary-dark transition-colors"
          >
            <RefreshCcw size={16} />
            Recarregar
          </button>
        </div>
      )}
    </div>
  )
}
