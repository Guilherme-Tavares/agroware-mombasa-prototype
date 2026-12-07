import { round2 } from '@/domain/weight'
import type { MedicationApplication } from '@/types/domain'

// Movimentos de estoque. O estoque é um saldo por (propriedade, insumo): só o
// registro ativo recebe entradas e débitos. O saldo nunca fica negativo.
//
// Desfazer uma operação devolve ao estoque o que ela debitou: a dose da
// aplicação, os kg adicionados no abastecimento. Limitação conhecida: se o
// débito original foi limitado a zero (estoque menor que a dose), a devolução
// repõe a dose inteira.

interface StockRef {
  quantity: number
  active?: boolean
}

/** Soma `delta` (negativo debita) aos estoques ativos que casam com `match`. */
export function adjustStock<S extends StockRef>(stocks: S[], match: (s: S) => boolean, delta: number): S[] {
  if (delta === 0) return stocks
  return stocks.map((s) =>
    s.active !== false && match(s) ? { ...s, quantity: Math.max(0, round2(s.quantity + delta)) } : s,
  )
}

export interface MedicationStockMove {
  medicationId: string
  unit: string
  /** Positivo devolve ao estoque; negativo debita. */
  delta: number
}

type ApplicationRef = Pick<MedicationApplication, 'medicationId' | 'dose' | 'doseUnit'>

/**
 * Movimentos de estoque para trocar a aplicação `before` por `after`: devolve
 * a dose antiga e debita a nova. Sem `after`, é a remoção; sem `before`, o
 * registro. Movimentos do mesmo medicamento e unidade se compensam.
 */
export function applicationStockMoves(before?: ApplicationRef, after?: ApplicationRef): MedicationStockMove[] {
  const moves = new Map<string, MedicationStockMove>()
  const add = (a: ApplicationRef, sign: 1 | -1) => {
    const key = `${a.medicationId}|${a.doseUnit}`
    const m = moves.get(key) ?? { medicationId: a.medicationId, unit: a.doseUnit, delta: 0 }
    m.delta = round2(m.delta + sign * a.dose)
    moves.set(key, m)
  }
  if (before) add(before, 1)
  if (after) add(after, -1)
  return [...moves.values()].filter((m) => m.delta !== 0)
}
