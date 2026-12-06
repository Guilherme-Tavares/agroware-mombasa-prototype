import { createJSONStorage, type StateStorage } from 'zustand/middleware'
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
export function persistStorage<S>() {
  return createJSONStorage<S>(() => (hasIndexedDB ? idbStateStorage : localStorage))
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
