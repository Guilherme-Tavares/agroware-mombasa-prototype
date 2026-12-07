import { describe, expect, it } from 'vitest'
import type { FinancialEntryStatus, FinancialEntryType } from '@/types/domain'
import { cashBalance, closeSummary, closingDifference, defaultOpeningBalance, openCashBlockers, projectedBalance, reopenBlockers } from '@/domain/cash'

const entry = (type: FinancialEntryType, amount: number, status: FinancialEntryStatus, cashRegisterId?: string, active = true) =>
  ({ type, amount, status, cashRegisterId, active })

const register = { id: 'cx1', openingBalance: 1000 }

describe('saldo do caixa', () => {
  const entries = [
    entry('entrada', 5000, 'liquidado', 'cx1'),
    entry('saida', 1200, 'liquidado', 'cx1'),
    entry('entrada', 800, 'pendente'),
  ]

  it('TU18: inicial 1.000 + entradas liquidadas 5.000 − saídas liquidadas 1.200 = 4.800 (pendente fora)', () => {
    expect(cashBalance(register, entries)).toBe(4800)
  })

  it('previsão soma o pendente ao saldo calculado', () => {
    expect(projectedBalance(register, entries)).toBe(5600)
  })

  it('ignora cancelados, excluídos e lançamentos de outro caixa', () => {
    expect(cashBalance(register, [
      ...entries,
      entry('entrada', 300, 'cancelado', 'cx1'),
      entry('entrada', 300, 'liquidado', 'cx1', false),
      entry('entrada', 300, 'liquidado', 'cx2'),
    ])).toBe(4800)
  })

  it('estorno (lançamento inverso liquidado) compensa o original', () => {
    expect(cashBalance(register, [
      entry('entrada', 5000, 'liquidado', 'cx1'),
      entry('saida', 5000, 'liquidado', 'cx1'),
    ])).toBe(1000)
  })

  it('soma de centavos não acumula erro de ponto flutuante', () => {
    expect(cashBalance({ id: 'cx1', openingBalance: 0.1 }, [entry('entrada', 0.2, 'liquidado', 'cx1')])).toBe(0.3)
  })
})

describe('diferença do fechamento', () => {
  it('conferido − calculado: negativo é falta, positivo é sobra', () => {
    expect(closingDifference(4800, 4750)).toBe(-50)
    expect(closingDifference(4800, 4800.1)).toBe(0.1)
    expect(closingDifference(4800, 4800)).toBe(0)
  })
})

describe('abertura, fechamento e reabertura', () => {
  const reg = (id: string, code: string, openedAt: string, status: 'aberto' | 'fechado', counted?: number) =>
    ({ id, propertyId: 'p1', code, openedAt, status, countedClosingBalance: counted, active: true })
  const regs = [reg('a', 'CX-2026-0001', '2026-11-01T08:00:00', 'fechado', 1500), reg('b', 'CX-2026-0002', '2026-11-20T08:00:00', 'fechado', 2300)]

  it('saldo inicial sugerido é o conferido do último caixa fechado', () => {
    expect(defaultOpeningBalance(regs, 'p1')).toBe(2300)
    expect(defaultOpeningBalance([], 'p1')).toBe(0)
  })

  it('só um caixa aberto por propriedade', () => {
    expect(openCashBlockers(regs, 'p1')).toEqual([])
    expect(openCashBlockers([...regs, reg('c', 'CX-2026-0003', '2026-12-01T08:00:00', 'aberto')], 'p1')[0]).toMatch(/CX-2026-0003/)
  })

  it('TU30: fechamento com calculado 4.800 e conferido 4.750 registra diferença de −50', () => {
    const entries = [
      entry('entrada', 5000, 'liquidado', 'cx1'),
      entry('saida', 1200, 'liquidado', 'cx1'),
      entry('entrada', 800, 'pendente'),
    ]
    expect(closeSummary(register, entries, 4750)).toEqual({ calculated: 4800, counted: 4750, difference: -50 })
  })

  it('TU31: só o caixa fechado mais recente pode ser reaberto, e com nenhum aberto', () => {
    expect(reopenBlockers(regs[1], regs)).toEqual([])
    expect(reopenBlockers(regs[0], regs)[0]).toMatch(/mais recente/)
    const withOpen = [...regs, reg('c', 'CX-2026-0003', '2026-12-01T08:00:00', 'aberto')]
    expect(reopenBlockers(regs[1], withOpen)[0]).toMatch(/Feche o caixa CX-2026-0003/)
  })
})
