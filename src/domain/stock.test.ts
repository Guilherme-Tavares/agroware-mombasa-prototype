import { describe, expect, it } from 'vitest'
import { adjustStock, applicationStockMoves } from './stock'

describe('adjustStock', () => {
  const stocks = [
    { id: 's1', medicationId: 'm1', quantity: 100 },
    { id: 's2', medicationId: 'm1', quantity: 40, active: false },
    { id: 's3', medicationId: 'm2', quantity: 10 },
  ]

  it('soma a devolução só ao estoque ativo que casa', () => {
    const out = adjustStock(stocks, (s) => s.medicationId === 'm1', 12.5)
    expect(out.map((s) => s.quantity)).toEqual([112.5, 40, 10])
  })

  it('débito nunca deixa o saldo negativo', () => {
    expect(adjustStock(stocks, (s) => s.medicationId === 'm2', -25)[2].quantity).toBe(0)
  })

  it('delta zero devolve a mesma lista', () => {
    expect(adjustStock(stocks, () => true, 0)).toBe(stocks)
  })
})

describe('applicationStockMoves', () => {
  const app = { medicationId: 'm1', dose: 10, doseUnit: 'ml' as const }

  it('TU24: remover a aplicação devolve a dose ao estoque', () => {
    expect(applicationStockMoves(app, undefined)).toEqual([{ medicationId: 'm1', unit: 'ml', delta: 10 }])
  })

  it('corrigir a dose movimenta só a diferença', () => {
    expect(applicationStockMoves(app, { ...app, dose: 12 })).toEqual([{ medicationId: 'm1', unit: 'ml', delta: -2 }])
  })

  it('trocar o medicamento devolve um e debita o outro', () => {
    expect(applicationStockMoves(app, { ...app, medicationId: 'm2' })).toEqual([
      { medicationId: 'm1', unit: 'ml', delta: 10 },
      { medicationId: 'm2', unit: 'ml', delta: -10 },
    ])
  })

  it('sem mudança de dose, nenhum movimento', () => {
    expect(applicationStockMoves(app, { ...app })).toEqual([])
  })
})
