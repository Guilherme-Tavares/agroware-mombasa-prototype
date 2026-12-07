import { describe, expect, it } from 'vitest'
import { cancelSaleEffects, computeSaleTotals, confirmSaleEffects, validateSaleConfirmation } from '@/domain/sale'

describe('totais da venda', () => {
  it('TU17: itens de 500 kg e 520 kg a R$ 300/@ dão 1.020 kg, 34,00 @ e R$ 10.200,00', () => {
    const t = computeSaleTotals([{ bovineId: 'a', weightKg: 500 }, { bovineId: 'b', weightKg: 520 }], 300)
    expect(t.totalWeightKg).toBe(1020)
    expect(t.totalArrobas).toBe(34)
    expect(t.totalValue).toBe(10200)
    expect(t.items.map((i) => [i.arrobas, i.itemValue])).toEqual([[16.67, 5000], [17.33, 5200]])
  })

  it('total sai do peso total, sem acumular centavos dos itens arredondados', () => {
    const items = [1, 2, 3].map((i) => ({ bovineId: String(i), weightKg: 301 }))
    const t = computeSaleTotals(items, 310)
    expect(t.items[0].itemValue).toBe(3110.33)
    expect(t.totalValue).toBe(9331) // 903 kg ÷ 30 × 310; a soma dos itens daria 9330,99
  })

  it('venda sem itens tem totais zerados', () => {
    expect(computeSaleTotals([], 300)).toEqual({ items: [], totalWeightKg: 0, totalArrobas: 0, totalValue: 0 })
  })
})

describe('validação da confirmação', () => {
  const bovines = [
    { id: 'a', name: 'Brinco 101', status: 'ativo' as const, active: true },
    { id: 'b', name: 'Brinco 102', status: 'vendido' as const, active: true },
    { id: 'c', name: 'Brinco 103', status: 'ativo' as const, active: false },
  ]
  const base = { clientId: 'cli', date: '2026-12-06', pricePerArroba: 300 }

  it('venda completa e válida não tem erros', () => {
    expect(validateSaleConfirmation({ ...base, items: [{ bovineId: 'a', weightKg: 480 }] }, bovines)).toEqual([])
  })

  it('aponta cliente, data, preço e itens ausentes', () => {
    expect(validateSaleConfirmation({ pricePerArroba: 0, items: [] }, bovines)).toEqual([
      'Selecione o cliente.', 'Informe a data da venda.', 'Informe o preço da arroba.', 'Inclua ao menos um bovino.',
    ])
  })

  it('recusa bovino repetido, já vendido, excluído, desconhecido ou sem peso', () => {
    const errors = validateSaleConfirmation({
      ...base,
      items: [
        { bovineId: 'a', weightKg: 480 }, { bovineId: 'a', weightKg: 480 },
        { bovineId: 'b', weightKg: 450 }, { bovineId: 'c', weightKg: 450 },
        { bovineId: 'x', weightKg: 450 }, { bovineId: 'a', weightKg: 0 },
      ],
    }, bovines)
    expect(errors).toContain('Brinco 101 aparece mais de uma vez.')
    expect(errors).toContain('Brinco 102 não está ativo na propriedade.')
    expect(errors).toContain('Brinco 103 não está ativo na propriedade.')
    expect(errors).toContain('Bovino não está ativo na propriedade.')
    expect(errors).toContain('Peso inválido para Brinco 101.')
  })
})

describe('efeitos de confirmar e cancelar', () => {
  const items = [{ bovineId: 'a' }, { bovineId: 'b' }]

  it('confirmar baixa os bovinos, encerra pertencimentos abertos e marca o lote vendido', () => {
    const effects = confirmSaleEffects({ date: '2026-12-06', saleLotId: 'lote1' }, items, [
      { id: 'm1', bovineId: 'a', active: true },
      { id: 'm2', bovineId: 'a', endDate: '2026-06-01', active: true },
      { id: 'm3', bovineId: 'b', active: false },
      { id: 'm4', bovineId: 'z', active: true },
    ])
    expect(effects.bovines).toEqual([
      { id: 'a', status: 'vendido', exitDate: '2026-12-06', leaveHerd: true },
      { id: 'b', status: 'vendido', exitDate: '2026-12-06', leaveHerd: true },
    ])
    expect(effects.closeMemberships).toEqual([{ id: 'm1', endDate: '2026-12-06' }])
    expect(effects.saleLot).toEqual({ id: 'lote1', status: 'vendido' })
  })

  it('venda sem lote não mexe em lote', () => {
    expect(confirmSaleEffects({ date: '2026-12-06' }, items, []).saleLot).toBeUndefined()
  })

  it('cancelar devolve os bovinos a ativo e o lote a disponível', () => {
    const effects = cancelSaleEffects({ saleLotId: 'lote1' }, items)
    expect(effects.bovines.every((b) => b.status === 'ativo' && b.exitDate === undefined && !b.leaveHerd)).toBe(true)
    expect(effects.closeMemberships).toEqual([])
    expect(effects.saleLot).toEqual({ id: 'lote1', status: 'disponivel' })
  })
})
