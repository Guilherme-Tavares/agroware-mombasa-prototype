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

// ─── Abertura, fechamento e reabertura (RF79) ──────────────────────────────────

type RegisterRef = Pick<CashRegister, 'id' | 'propertyId' | 'code' | 'status' | 'openedAt' | 'closedAt' | 'countedClosingBalance' | 'calculatedClosingBalance' | 'active'>

function ofProperty<R extends RegisterRef>(registers: R[], propertyId: string): R[] {
  return registers.filter((r) => r.propertyId === propertyId && r.active !== false)
}

/** Caixas da propriedade, do mais recente para o mais antigo (pela abertura). */
export function registersNewestFirst<R extends RegisterRef>(registers: R[], propertyId: string): R[] {
  return [...ofProperty(registers, propertyId)].sort((a, b) => b.openedAt.localeCompare(a.openedAt) || b.code.localeCompare(a.code))
}

/** Saldo inicial sugerido: o conferido do último caixa fechado (ou o calculado, ou zero). */
export function defaultOpeningBalance(registers: RegisterRef[], propertyId: string): number {
  const last = registersNewestFirst(registers, propertyId).find((r) => r.status === 'fechado')
  return last?.countedClosingBalance ?? last?.calculatedClosingBalance ?? 0
}

/** No máximo um caixa aberto por propriedade. */
export function openCashBlockers(registers: RegisterRef[], propertyId: string): string[] {
  const open = ofProperty(registers, propertyId).find((r) => r.status === 'aberto')
  return open ? [`O caixa ${open.code} já está aberto. Feche-o antes de abrir outro.`] : []
}

export interface CloseSummary {
  calculated: number
  counted: number
  difference: number
}

/** Fechamento: saldo calculado pelos lançamentos, conferido informado e diferença. */
export function closeSummary(
  register: Pick<CashRegister, 'id' | 'openingBalance'>,
  entries: Pick<FinancialEntry, 'type' | 'status' | 'amount' | 'cashRegisterId' | 'active'>[],
  counted: number,
): CloseSummary {
  const calculated = cashBalance(register, entries)
  return { calculated, counted: round2(counted), difference: closingDifference(calculated, counted) }
}

/**
 * Reabrir: só o caixa fechado mais recente da propriedade, e só se nenhum
 * outro estiver aberto (a reabertura não pode criar dois caixas abertos).
 */
export function reopenBlockers(register: RegisterRef, registers: RegisterRef[]): string[] {
  if (register.status !== 'fechado') return ['O caixa não está fechado.']
  const list = registersNewestFirst(registers, register.propertyId)
  const open = list.find((r) => r.status === 'aberto')
  if (open) return [`Feche o caixa ${open.code} antes de reabrir outro.`]
  if (list[0]?.id !== register.id) return ['Só o caixa mais recente pode ser reaberto.']
  return []
}
