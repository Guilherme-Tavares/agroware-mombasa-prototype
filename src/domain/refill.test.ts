import { describe, expect, it } from 'vitest'
import type { FeedTroughRefill } from '@/types/domain'
import { editRefillEffects, removeRefillEffects, troughRefillChain } from './refill'

// Cocho de 500 kg, consumo de 50 kg/dia. Três abastecimentos:
//  R1 01/11: enche até 400 (cocho vazio, coloca 400 de f1)
//  R2 05/11: restavam 200, enche até 450 (coloca 250 de f2)
//  R3 09/11: restavam 250, enche até 500 (coloca 250 de f1), o mais recente
const trough = { capacity: 500, consumptionRate: 50 }
const refill = (id: string, date: string, initialKg: number, addedKg: number, remainingKg: number, feedId = 'f1'): FeedTroughRefill => ({
  id, troughId: 't1', feedId, date, initialKg, remainingKg, addedKg, consumptionRate: 50, depleted: remainingKg === 0, active: true,
})
const R1 = refill('R1', '2026-11-01', 400, 400, 200)
const R2 = refill('R2', '2026-11-05', 450, 250, 250, 'f2')
const R3 = refill('R3', '2026-11-09', 500, 250, 500)
const all = [R3, R1, R2, { ...refill('X', '2026-11-03', 100, 100, 100), troughId: 'outro' }]

describe('troughRefillChain', () => {
  it('ordena os abastecimentos ativos do cocho por data', () => {
    expect(troughRefillChain(all, 't1').map((r) => r.id)).toEqual(['R1', 'R2', 'R3'])
    expect(troughRefillChain([...all, { ...R2, id: 'R2b', active: false }], 't1')).toHaveLength(3)
  })
})

describe('removeRefillEffects', () => {
  it('TU25: remover o mais recente devolve o alimento e reabre o anterior como estado do cocho', () => {
    const fx = removeRefillEffects(all, R3, trough)
    expect(fx.stockMoves).toEqual([{ feedId: 'f1', deltaKg: 250 }])
    expect(fx.patches).toEqual([{ id: 'R2', changes: { remainingKg: 450, depleted: false } }])
    expect(fx.trough).toEqual({ currentAmount: 450, lastRefillDate: '2026-11-05', currentFeedId: 'f2', consumptionRate: 50 })
  })

  it('remover um do meio fecha o anterior na data do seguinte e recalcula o que o seguinte colocou', () => {
    const fx = removeRefillEffects(all, R2, trough)
    // R1 em 09/11: 400 - 8 × 50 = 0 (esgotado); R3 passa a ter colocado 500.
    expect(fx.patches).toEqual([
      { id: 'R1', changes: { remainingKg: 0, depleted: true } },
      { id: 'R3', changes: { addedKg: 500 } },
    ])
    expect(fx.stockMoves).toEqual([{ feedId: 'f2', deltaKg: 250 }, { feedId: 'f1', deltaKg: -250 }])
    expect(fx.trough).toBeUndefined()
  })

  it('remover o primeiro devolve o que ele colocou e não mexe no seguinte', () => {
    const fx = removeRefillEffects(all, R1, trough)
    expect(fx.stockMoves).toEqual([{ feedId: 'f1', deltaKg: 400 }])
    expect(fx.patches).toEqual([])
  })

  it('remover o único abastecimento volta o cocho ao saldo de antes dele', () => {
    const only = refill('U', '2026-11-01', 400, 300, 400)
    expect(removeRefillEffects([only], only, trough).trough).toEqual({ currentAmount: 100, lastRefillDate: '2026-11-01' })
  })

  it('registro migrado sem kg adicionados não move estoque', () => {
    const legacy = { ...R3, addedKg: undefined }
    expect(removeRefillEffects([R1, R2, legacy], legacy, trough).stockMoves).toEqual([])
  })
})

describe('editRefillEffects', () => {
  it('TU26: corrigir a quantidade do mais recente movimenta só a diferença e renova o cocho', () => {
    const fx = editRefillEffects(all, R3, { date: R3.date, initialKg: 450, feedId: 'f1', consumptionRate: 50 }, trough)
    expect(fx.errors).toEqual([])
    expect(fx.stockMoves).toEqual([{ feedId: 'f1', deltaKg: 50 }])
    expect(fx.trough).toMatchObject({ currentAmount: 450, lastRefillDate: '2026-11-09' })
    expect(fx.patches.at(-1)).toEqual({
      id: 'R3', changes: { date: '2026-11-09', initialKg: 450, feedId: 'f1', consumptionRate: 50, addedKg: 200, remainingKg: 450, depleted: false },
    })
  })

  it('mudar a data de um do meio ajusta o anterior, ele mesmo e o seguinte', () => {
    const fx = editRefillEffects(all, R2, { date: '2026-11-07', initialKg: 450, feedId: 'f2', consumptionRate: 50 }, trough)
    expect(fx.errors).toEqual([])
    expect(fx.patches).toContainEqual({ id: 'R1', changes: { remainingKg: 100, depleted: false } })
    expect(fx.patches).toContainEqual({ id: 'R3', changes: { addedKg: 150 } })
    expect(fx.patches.find((p) => p.id === 'R2')?.changes).toMatchObject({ addedKg: 350, remainingKg: 350 })
    expect(fx.stockMoves).toEqual([{ feedId: 'f1', deltaKg: 100 }, { feedId: 'f2', deltaKg: -100 }])
  })

  it('trocar o alimento devolve um e debita o outro', () => {
    const fx = editRefillEffects(all, R3, { date: R3.date, initialKg: 500, feedId: 'f2', consumptionRate: 50 }, trough)
    expect(fx.stockMoves).toEqual([{ feedId: 'f1', deltaKg: 250 }, { feedId: 'f2', deltaKg: -250 }])
    expect(fx.trough?.currentFeedId).toBe('f2')
  })

  it('recusa data fora do intervalo entre os vizinhos e quantidade acima da capacidade', () => {
    expect(editRefillEffects(all, R2, { date: '2026-10-30', initialKg: 450, feedId: 'f2' }, trough).errors[0]).toMatch(/anterior/)
    expect(editRefillEffects(all, R2, { date: '2026-11-10', initialKg: 450, feedId: 'f2' }, trough).errors[0]).toMatch(/seguinte/)
    expect(editRefillEffects(all, R3, { date: R3.date, initialKg: 600, feedId: 'f1' }, trough).errors[0]).toMatch(/capacidade/)
  })

  it('o primeiro mantém o saldo de antes dele ao mudar a quantidade', () => {
    const fx = editRefillEffects(all, R1, { date: R1.date, initialKg: 300, feedId: 'f1', consumptionRate: 50 }, trough)
    // Antes de R1 havia 0; agora coloca 300. Em 05/11 restavam 100, então R2 colocou 350.
    expect(fx.patches.find((p) => p.id === 'R1')?.changes).toMatchObject({ addedKg: 300, remainingKg: 100 })
    expect(fx.patches).toContainEqual({ id: 'R2', changes: { addedKg: 350 } })
    expect(fx.stockMoves).toEqual([{ feedId: 'f2', deltaKg: -100 }, { feedId: 'f1', deltaKg: 100 }])
  })
})
