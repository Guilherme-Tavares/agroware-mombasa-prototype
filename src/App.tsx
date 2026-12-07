import { useEffect } from 'react'
import { RouterProvider } from 'react-router-dom'
import { router } from './routes.tsx'
import { ToastContainer } from '@/components/ui/Toast.tsx'
import ErrorBoundary from '@/components/ErrorBoundary.tsx'
import HydrationGate from '@/components/layout/HydrationGate.tsx'
import UpdatePrompt from '@/components/layout/UpdatePrompt.tsx'
import { useFarmStore } from '@/store/useFarmStore'

// Só monta depois da hidratação (HydrationGate): o reconcile grava no store, e
// uma gravação antes da leitura do IndexedDB apagaria os dados salvos.
function AppContent() {
  // Reconcilia as notificações derivadas dos dados ao iniciar e quando muda a
  // propriedade ativa ou o usuário corrente (RF67).
  const reconcileNotifications = useFarmStore((s) => s.reconcileNotifications)
  const activePropertyId = useFarmStore((s) => s.activePropertyId)
  const currentUserId = useFarmStore((s) => s.currentUserId)
  useEffect(() => {
    reconcileNotifications()
  }, [reconcileNotifications, activePropertyId, currentUserId])

  return (
    <>
      <RouterProvider router={router} />
      <ToastContainer />
      <UpdatePrompt />
    </>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <HydrationGate>
        <AppContent />
      </HydrationGate>
    </ErrorBoundary>
  )
}
