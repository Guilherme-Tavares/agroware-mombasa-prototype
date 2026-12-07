import type { Expense, ExpenseCategory, FinancialEntry, FinancialEntryOrigin } from '@/types/domain'
import { round2 } from '@/domain/weight'

// Fluxo de caixa (RF83), pelo regime de caixa: conta o que foi liquidado, na
// data da liquidação. Estornos entram com o próprio tipo (o estorno de uma
// venda é uma saída) e, por origem, aparecem como `estorno`; por categoria de
// despesa, o estorno abate da categoria da despesa estornada. Pendentes ficam
// fora do realizado e aparecem à parte, pelo vencimento.

type EntryRef = Pick<FinancialEntry, 'id' | 'type' | 'origin' | 'status' | 'amount' | 'settledAt' | 'dueDate' | 'accrualDate' | 'expenseId' | 'reversedEntryId' | 'active'>

function settledIn(e: EntryRef, from: string, to: string): boolean {
  return e.active !== false && e.status === 'liquidado' && !!e.settledAt && e.settledAt >= from && e.settledAt <= to
}

export interface MonthFlow {
  /** AAAA-MM */
  month: string
  inflow: number
  outflow: number
  net: number
  /** Saldo acumulado desde o primeiro mês do período. */
  cumulative: number
}

/** Meses do período (inclusive), em AAAA-MM. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7))
  const endY = Number(to.slice(0, 4))
  const endM = Number(to.slice(5, 7))
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

/** Entradas, saídas e saldo por mês, com os meses sem movimento zerados. */
export function monthlyCashFlow(entries: EntryRef[], from: string, to: string): MonthFlow[] {
  const byMonth = new Map(monthsBetween(from, to).map((m) => [m, { inflow: 0, outflow: 0 }]))
  for (const e of entries) {
    if (!settledIn(e, from, to)) continue
    const slot = byMonth.get(e.settledAt!.slice(0, 7))
    if (!slot) continue
    if (e.type === 'entrada') slot.inflow += e.amount
    else slot.outflow += e.amount
  }
  let cumulative = 0
  return [...byMonth.entries()].map(([month, v]) => {
    const net = v.inflow - v.outflow
    cumulative += net
    return { month, inflow: round2(v.inflow), outflow: round2(v.outflow), net: round2(net), cumulative: round2(cumulative) }
  })
}

export interface OriginFlow {
  origin: FinancialEntryOrigin
  inflow: number
  outflow: number
}

/** Realizado por origem (venda, despesa, aquisição, manual, estorno). */
export function cashFlowByOrigin(entries: EntryRef[], from: string, to: string): OriginFlow[] {
  const map = new Map<FinancialEntryOrigin, OriginFlow>()
  for (const e of entries) {
    if (!settledIn(e, from, to)) continue
    const row = map.get(e.origin) ?? { origin: e.origin, inflow: 0, outflow: 0 }
    if (e.type === 'entrada') row.inflow += e.amount
    else row.outflow += e.amount
    map.set(e.origin, row)
  }
  return [...map.values()]
    .map((r) => ({ ...r, inflow: round2(r.inflow), outflow: round2(r.outflow) }))
    .sort((a, b) => (b.inflow + b.outflow) - (a.inflow + a.outflow))
}

export interface CategoryFlow {
  categoryId: string
  name: string
  amount: number
}

/** Saídas de despesa por categoria, já descontados os estornos dessas despesas. */
export function expenseOutflowByCategory(
  entries: EntryRef[], expenses: Pick<Expense, 'id' | 'categoryId'>[], categories: Pick<ExpenseCategory, 'id' | 'name'>[],
  from: string, to: string,
): CategoryFlow[] {
  const byId = new Map(entries.map((e) => [e.id, e]))
  const categoryOf = (expenseId?: string) => expenses.find((x) => x.id === expenseId)?.categoryId
  const totals = new Map<string, number>()
  for (const e of entries) {
    if (!settledIn(e, from, to)) continue
    if (e.origin === 'despesa') {
      const c = categoryOf(e.expenseId)
      if (c) totals.set(c, (totals.get(c) ?? 0) + e.amount)
    } else if (e.origin === 'estorno' && e.reversedEntryId) {
      const original = byId.get(e.reversedEntryId)
      if (original?.origin !== 'despesa') continue
      const c = categoryOf(original.expenseId)
      if (c) totals.set(c, (totals.get(c) ?? 0) - e.amount)
    }
  }
  return [...totals.entries()]
    .map(([categoryId, amount]) => ({ categoryId, name: categories.find((c) => c.id === categoryId)?.name ?? 'Categoria', amount: round2(amount) }))
    .filter((r) => r.amount !== 0)
    .sort((a, b) => b.amount - a.amount)
}

export interface PendingSummary {
  receivable: number
  payable: number
}

/** A receber e a pagar ainda pendentes, com vencimento no período. */
export function pendingInPeriod(entries: EntryRef[], from: string, to: string): PendingSummary {
  let receivable = 0
  let payable = 0
  for (const e of entries) {
    if (e.active === false || e.status !== 'pendente') continue
    const due = e.dueDate ?? e.accrualDate
    if (due < from || due > to) continue
    if (e.type === 'entrada') receivable += e.amount
    else payable += e.amount
  }
  return { receivable: round2(receivable), payable: round2(payable) }
}
