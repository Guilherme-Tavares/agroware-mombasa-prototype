import type { CashRegister, FinancialEntry } from '@/types/domain'
import { round2 } from '@/domain/weight'

// Saldo do caixa. Só lançamentos liquidados movem o caixa: entram os de
// entrada, saem os de saída. Estornos são lançamentos liquidados de tipo
// inverso, então já se compensam na soma. Cancelados e excluídos não contam.

type EntryRef = Pick<FinancialEntry, 'type' | 'status' | 'amount' | 'cashRegisterId' | 'active'>

function signed(entry: EntryRef): number {
  return entry.type === 'entrada' ? entry.amount : -entry.amount
}

/** Saldo calculado: saldo inicial + entradas liquidadas − saídas liquidadas no caixa. */
export function cashBalance(register: Pick<CashRegister, 'id' | 'openingBalance'>, entries: EntryRef[]): number {
  const moved = entries
    .filter((e) => e.cashRegisterId === register.id && e.status === 'liquidado' && e.active !== false)
    .reduce((sum, e) => sum + signed(e), 0)
  return round2(register.openingBalance + moved)
}

/** Previsão: saldo calculado somado aos lançamentos ainda pendentes da propriedade. */
export function projectedBalance(register: Pick<CashRegister, 'id' | 'openingBalance'>, entries: EntryRef[]): number {
  const pending = entries
    .filter((e) => e.status === 'pendente' && e.active !== false)
    .reduce((sum, e) => sum + signed(e), 0)
  return round2(cashBalance(register, entries) + pending)
}

/** Diferença do fechamento: conferido − calculado (negativo = falta dinheiro). */
export function closingDifference(calculated: number, counted: number): number {
  return round2(counted - calculated)
}
