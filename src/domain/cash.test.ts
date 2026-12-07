import { describe, expect, it } from 'vitest'
import type { FinancialEntryStatus, FinancialEntryType } from '@/types/domain'
import { cashBalance, closingDifference, projectedBalance } from '@/domain/cash'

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
