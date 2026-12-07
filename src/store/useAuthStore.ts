import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistStorage, reportRehydrateErrors } from '@/store/persistStorage'

// Sessão do dispositivo. A identidade (nome, conta) vive no usuário local do
// `useFarmStore` (`user`/`currentUserId`); aqui fica só se a sessão está aberta.

interface AuthState {
  isAuthenticated: boolean
  login: () => void
  logout: () => void
}

type PersistedAuthState = Pick<AuthState, 'isAuthenticated'>

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      isAuthenticated: false,
      login: () => set({ isAuthenticated: true }),
      logout: () => set({ isAuthenticated: false }),
    }),
    {
      name: 'agroware:auth',
      storage: persistStorage<PersistedAuthState>(),
      partialize: ({ isAuthenticated }) => ({ isAuthenticated }),
      // v2: nome e e-mail saem da sessão e passam ao usuário local.
      version: 2,
      migrate: (persistedState: unknown) => {
        const state = persistedState as { isAuthenticated?: boolean } | undefined
        return { isAuthenticated: Boolean(state?.isAuthenticated) }
      },
      onRehydrateStorage: reportRehydrateErrors<AuthState>(),
    },
  ),
)
