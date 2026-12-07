import { describe, expect, it } from 'vitest'
import type { FinancialEntry } from '@/types/domain'
import { cashFlowByOrigin, expenseOutflowByCategory, monthlyCashFlow, monthsBetween, pendingInPeriod } from './cashFlow'

const e = (id: string, over: Partial<FinancialEntry>): FinancialEntry => ({
  id, propertyId: 'p1', userId: 'u1', type: 'entrada', origin: 'manual', description: id, amount: 100,
  accrualDate: '2026-10-01', status: 'liquidado', settledAt: '2026-10-01', active: true, ...over,
})

const entries = [
  e('venda', { origin: 'venda', amount: 10200, settledAt: '2026-10-15' }),
  e('sal', { type: 'saida', origin: 'despesa', expenseId: 'd1', amount: 300, settledAt: '2026-10-20' }),
  e('vacina', { type: 'saida', origin: 'despesa', expenseId: 'd2', amount: 500, settledAt: '2026-11-03' }),
  e('estorno-sal', { type: 'entrada', origin: 'estorno', reversedEntryId: 'sal', amount: 300, settledAt: '2026-11-05' }),
  e('pendente', { type: 'saida', origin: 'despesa', status: 'pendente', settledAt: undefined, dueDate: '2026-12-10', amount: 800 }),
  e('cancelado', { status: 'cancelado', amount: 999 }),
  e('fora', { amount: 50, settledAt: '2026-09-30' }),
]

describe('fluxo de caixa', () => {
  it('lista os meses do período, atravessando o ano', () => {
    expect(monthsBetween('2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })

  it('TU35: entradas, saídas, saldo e acumulado por mês, só com o liquidado', () => {
    expect(monthlyCashFlow(entries, '2026-10-01', '2026-12-31')).toEqual([
      { month: '2026-10', inflow: 10200, outflow: 300, net: 9900, cumulative: 9900 },
      { month: '2026-11', inflow: 300, outflow: 500, net: -200, cumulative: 9700 },
      { month: '2026-12', inflow: 0, outflow: 0, net: 0, cumulative: 9700 },
    ])
  })

  it('por origem, com o estorno à parte', () => {
    expect(cashFlowByOrigin(entries, '2026-10-01', '2026-12-31')).toEqual([
      { origin: 'venda', inflow: 10200, outflow: 0 },
      { origin: 'despesa', inflow: 0, outflow: 800 },
      { origin: 'estorno', inflow: 300, outflow: 0 },
    ])
  })

  it('por categoria, o estorno abate da categoria da despesa estornada', () => {
    const expenses = [{ id: 'd1', categoryId: 'c-sal' }, { id: 'd2', categoryId: 'c-vac' }]
    const categories = [{ id: 'c-sal', name: 'Insumo alimentício' }, { id: 'c-vac', name: 'Sanidade' }]
    expect(expenseOutflowByCategory(entries, expenses, categories, '2026-10-01', '2026-12-31')).toEqual([
      { categoryId: 'c-vac', name: 'Sanidade', amount: 500 },
    ])
  })

  it('pendentes do período pelo vencimento', () => {
    expect(pendingInPeriod(entries, '2026-12-01', '2026-12-31')).toEqual({ receivable: 0, payable: 800 })
  })
})
