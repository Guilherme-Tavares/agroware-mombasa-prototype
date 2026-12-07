import { createJSONStorage, type PersistStorage, type StateStorage, type StorageValue } from 'zustand/middleware'
import { kvDelete, kvGet, kvSet } from '@/lib/idb'

// ──────────────────────────────────────────────────────────────────────────────
// Storage do `persist` do Zustand sobre IndexedDB (store `kv` de src/lib/idb.ts),
// um registro por store, com o estado serializado em JSON.
//
// Sem IndexedDB no navegador, usa o localStorage, para que o app continue
// utilizável. Já um erro de leitura com IndexedDB presente NÃO cai no
// localStorage: devolver "vazio" faria a próxima gravação apagar os dados reais.
// O erro sobe para o `persist` e vira falha de hidratação (ver abaixo).
// ──────────────────────────────────────────────────────────────────────────────

const hasIndexedDB = typeof indexedDB !== 'undefined'

const idbStateStorage: StateStorage = {
  getItem: (name) => kvGet(name),
  setItem: (name, value) => kvSet(name, value),
  removeItem: (name) => kvDelete(name),
}

/** Storage tipado para o `persist`; `S` é o estado gravado (já com `partialize`). */
export function persistStorage<S>(): PersistStorage<S> {
  const json = createJSONStorage<S>(() => (hasIndexedDB ? idbStateStorage : localStorage))!
  return coalescingWrites(json)
}

// ── Gravações agrupadas ──
// O `persist` grava o estado inteiro a cada `set`. Uma ação isolada da tela
// grava na hora, como antes. Quando muitas ações vêm em sequência (a rotina de
// demonstração faz milhares), as que chegam enquanto uma gravação está em curso
// só substituem o valor pendente: ao terminar, grava-se apenas o mais recente.
// Nenhum estado é perdido, porque cada valor é o estado completo; evita-se só
// serializar e gravar estados intermediários que já ficaram velhos.

const inFlight = new Map<string, Promise<void>>()

function coalescingWrites<S>(storage: PersistStorage<S>): PersistStorage<S> {
  const pending = new Map<string, StorageValue<S>>()

  async function flush(name: string): Promise<void> {
    try {
      while (pending.has(name)) {
        const value = pending.get(name)!
        pending.delete(name)
        await storage.setItem(name, value)
      }
    } finally {
      inFlight.delete(name)
    }
  }

  return {
    getItem: (name) => storage.getItem(name),
    setItem: (name, value) => {
      pending.set(name, value)
      let running = inFlight.get(name)
      if (!running) {
        running = flush(name)
        inFlight.set(name, running)
      }
      return running
    },
    removeItem: async (name) => {
      pending.delete(name)
      await inFlight.get(name)?.catch(() => undefined)
      return storage.removeItem(name)
    },
  }
}

/** Resolve quando todas as gravações pendentes dos stores terminaram. */
export async function persistWritesSettled(): Promise<void> {
  while (inFlight.size > 0) {
    await Promise.allSettled([...inFlight.values()])
  }
}

// ── Falhas de hidratação ──
// Se a leitura falhar, nenhuma tela pode gravar: o `persist` grava o estado
// inteiro a cada mudança e apagaria os dados salvos. A falha é registrada aqui e
// a tela de carregamento passa a mostrar o erro em vez de abrir o aplicativo.

let hydrationError: unknown = null
const errorListeners = new Set<() => void>()

export function reportHydrationError(error: unknown): void {
  hydrationError = error
  errorListeners.forEach((cb) => cb())
}

export function getHydrationError(): unknown {
  return hydrationError
}

export function onHydrationError(cb: () => void): () => void {
  errorListeners.add(cb)
  return () => errorListeners.delete(cb)
}

/** Opção `onRehydrateStorage` comum aos stores: só registra o erro, se houver. */
export function reportRehydrateErrors<S>(): (state: S) => (state?: S, error?: unknown) => void {
  return () => (_state, error) => {
    if (error) reportHydrationError(error)
  }
}
