import { Outlet, Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/store/useAuthStore'
import { useFarmStore } from '@/store/useFarmStore'
import Header from './Header'
import Sidebar from './Sidebar'
import MobileBottomNav from './MobileBottomNav'
import AnimatedOutlet from './AnimatedOutlet'

// Rotas acessíveis antes de existir propriedade: o primeiro acesso segue
// conta local → propriedade → painel, e perfil e configurações (onde fica
// "Apagar dados do dispositivo") nunca ficam inacessíveis.
const ROUTES_WITHOUT_PROPERTY = ['/properties/new', '/profile', '/settings']

export function ProtectedRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const hasUser = useFarmStore((s) => s.user !== null)
  const hasProperty = useFarmStore((s) => s.farm !== null)
  const { pathname } = useLocation()

  if (!isAuthenticated || !hasUser) return <Navigate to="/login" replace />
  if (!hasProperty && !ROUTES_WITHOUT_PROPERTY.includes(pathname)) {
    return <Navigate to="/properties/new" replace />
  }
  return <Outlet />
}

export default function AppShell() {
  return (
    <div className="flex h-svh bg-gray-50 overflow-hidden">
      <Sidebar />

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header />

        <main className="flex-1 overflow-y-auto" id="main-content">
          <div className="p-4 lg:p-6 pb-20 lg:pb-6">
            <AnimatedOutlet />
          </div>
        </main>
      </div>

      <MobileBottomNav />
    </div>
  )
}
