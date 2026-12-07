import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { FeedTrough } from '@/types/domain'
import { round2 } from '@/domain/weight'

// Autonomia do cocho (RF77). O cocho guarda o que tinha no último
// abastecimento e a taxa de consumo; o nível de um dia qualquer é estimado
// descontando o consumo de cada dia corrido desde então.

export type TroughLevel = 'ok' | 'warning' | 'alert'

/** Acima disso, nível ok; até `TROUGH_CRITICAL_PCT`, atenção; abaixo, crítico. */
export const TROUGH_WARNING_PCT = 50
export const TROUGH_CRITICAL_PCT = 20

/** Percentual da capacidade ocupado (0 a 100). */
export function fillPercentage(amountKg: number, capacityKg: number): number {
  if (capacityKg <= 0) return 0
  return Math.min(100, Math.max(0, (amountKg / capacityKg) * 100))
}

/** Faixa de nível: ok (> 50%), atenção (> 20%) ou crítico (≤ 20%). */
export function troughLevel(percentage: number): TroughLevel {
  if (percentage > TROUGH_WARNING_PCT) return 'ok'
  if (percentage > TROUGH_CRITICAL_PCT) return 'warning'
  return 'alert'
}

/** Dias inteiros até esgotar: restante ÷ taxa. Sem taxa de consumo, não há previsão (`null`). */
export function autonomyDays(remainingKg: number, consumptionKgPerDay: number): number | null {
  if (!(consumptionKgPerDay > 0)) return null
  return Math.max(0, Math.floor(remainingKg / consumptionKgPerDay))
}

/** kg estimados no cocho na data `at`, partindo do que havia em `refillDate`. */
export function estimatedRemainingKg(
  amountAtRefillKg: number,
  consumptionKgPerDay: number,
  refillDate: string | undefined,
  at: Date,
): number {
  if (!refillDate || consumptionKgPerDay <= 0) return amountAtRefillKg
  const elapsed = Math.max(0, differenceInCalendarDays(at, parseISO(refillDate)))
  return round2(Math.max(0, amountAtRefillKg - consumptionKgPerDay * elapsed))
}

export interface TroughStatus {
  remainingKg: number
  percentage: number
  level: TroughLevel
  /** Dias até esgotar, a partir de `at`; null sem taxa de consumo. */
  autonomyDays: number | null
  /** Data prevista (AAAA-MM-DD) em que esgota ou esgotou; null sem taxa de consumo. */
  exhaustionDate: string | null
}

type TroughRef = Pick<FeedTrough, 'currentAmount' | 'capacity' | 'consumptionRate' | 'lastRefillDate'>

/** Situação do cocho na data `at`. */
export function troughStatus(trough: TroughRef, at: Date): TroughStatus {
  const rate = trough.consumptionRate
  const remainingKg = estimatedRemainingKg(trough.currentAmount, rate, trough.lastRefillDate, at)
  const percentage = fillPercentage(remainingKg, trough.capacity)
  let exhaustionDate: string | null = null
  if (rate > 0) {
    const base = trough.lastRefillDate ? parseISO(trough.lastRefillDate) : at
    const amount = trough.lastRefillDate ? trough.currentAmount : remainingKg
    exhaustionDate = format(addDays(base, Math.floor(amount / rate)), 'yyyy-MM-dd')
  }
  return {
    remainingKg,
    percentage,
    level: troughLevel(percentage),
    autonomyDays: autonomyDays(remainingKg, rate),
    exhaustionDate,
  }
}

export interface RefillPlan {
  /** kg que restavam no cocho na data do abastecimento. */
  previousRemainingKg: number
  /** kg efetivamente colocados (a debitar do estoque). */
  addedKg: number
}

/** O que um abastecimento até `newTotalKg`, na data `date`, representa. */
export function planRefill(trough: TroughRef, newTotalKg: number, date: string): RefillPlan {
  const previousRemainingKg = estimatedRemainingKg(
    trough.currentAmount, trough.consumptionRate, trough.lastRefillDate, parseISO(date),
  )
  return { previousRemainingKg, addedKg: round2(Math.max(0, newTotalKg - previousRemainingKg)) }
}
