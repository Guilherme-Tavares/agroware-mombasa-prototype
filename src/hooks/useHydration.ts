import { useSyncExternalStore } from 'react'
import { useFarmStore } from '@/store/useFarmStore'
import { useAuthStore } from '@/store/useAuthStore'
import { useUIStore } from '@/store/useUIStore'
import { getHydrationError, onHydrationError } from '@/store/persistStorage'

// Estado da leitura dos dados persistidos (IndexedDB é assíncrono). Enquanto
// não termina, o app mostra a tela de carregamento: nenhuma tela pode renderizar
// "vazio" nem gravar, porque o `persist` gravaria por cima dos dados salvos.

const persistedStores = [useFarmStore, useAuthStore, useUIStore]

export type HydrationStatus = 'loading' | 'ready' | 'error'

function getStatus(): HydrationStatus {
  if (getHydrationError()) return 'error'
  return persistedStores.every((s) => s.persist.hasHydrated()) ? 'ready' : 'loading'
}

function subscribe(onChange: () => void): () => void {
  const unsubs = [
    ...persistedStores.map((s) => s.persist.onFinishHydration(onChange)),
    onHydrationError(onChange),
  ]
  return () => unsubs.forEach((u) => u())
}

export function useHydrationStatus(): HydrationStatus {
  return useSyncExternalStore(subscribe, getStatus)
}

/** Executa `cb` uma vez, assim que o store da propriedade terminar de hidratar. */
export function afterFarmHydration(cb: () => void): void {
  if (useFarmStore.persist.hasHydrated()) {
    cb()
    return
  }
  const unsub = useFarmStore.persist.onFinishHydration(() => {
    unsub()
    cb()
  })
}
