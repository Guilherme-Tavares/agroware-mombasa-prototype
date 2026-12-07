import { describe, expect, it } from 'vitest'
import {
  autonomyDays,
  estimatedRemainingKg,
  fillPercentage,
  planRefill,
  troughLevel,
  troughStatus,
} from '@/domain/feedTrough'

// Datas locais (sem fuso UTC), como no app.
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 10, 0)

describe('autonomia do cocho (RF77)', () => {
  it('TU13: restante 300 kg, taxa 50 kg/dia dá 6 dias', () => {
    expect(autonomyDays(300, 50)).toBe(6)
  })

  it('TU14: taxa 0 não tem previsão (null)', () => {
    expect(autonomyDays(300, 0)).toBeNull()
  })

  it('taxa negativa também não tem previsão', () => {
    expect(autonomyDays(300, -10)).toBeNull()
  })

  it('arredonda para baixo os dias inteiros e nunca fica negativo', () => {
    expect(autonomyDays(320, 50)).toBe(6)
    expect(autonomyDays(0, 50)).toBe(0)
    expect(autonomyDays(-20, 50)).toBe(0)
  })
})

describe('nível estimado pelo consumo desde o último abastecimento', () => {
  const trough = { currentAmount: 500, capacity: 1000, consumptionRate: 50, lastRefillDate: '2026-12-01' }

  it('desconta o consumo de cada dia corrido', () => {
    expect(estimatedRemainingKg(500, 50, '2026-12-01', day(2026, 12, 5))).toBe(300)
  })

  it('não fica abaixo de zero', () => {
    expect(estimatedRemainingKg(500, 50, '2026-12-01', day(2027, 1, 30))).toBe(0)
  })

  it('sem data de abastecimento ou sem taxa, mantém o que havia', () => {
    expect(estimatedRemainingKg(500, 50, undefined, day(2026, 12, 5))).toBe(500)
    expect(estimatedRemainingKg(500, 0, '2026-12-01', day(2026, 12, 5))).toBe(500)
  })

  it('consulta antes da data do abastecimento não soma consumo', () => {
    expect(estimatedRemainingKg(500, 50, '2026-12-01', day(2026, 11, 28))).toBe(500)
  })

  it('troughStatus: restante, percentual, faixa, autonomia e data de esgotamento', () => {
    const s = troughStatus(trough, day(2026, 12, 5))
    expect(s).toEqual({
      remainingKg: 300, percentage: 30, level: 'warning', autonomyDays: 6, exhaustionDate: '2026-12-11',
    })
  })

  it('data de esgotamento conta da data do abastecimento e não muda com o dia da consulta', () => {
    expect(troughStatus(trough, day(2026, 12, 2)).exhaustionDate).toBe('2026-12-11')
    expect(troughStatus(trough, day(2026, 12, 20)).exhaustionDate).toBe('2026-12-11')
    expect(troughStatus(trough, day(2026, 12, 20)).level).toBe('alert')
  })

  it('troughStatus sem taxa de consumo: sem autonomia nem data de esgotamento', () => {
    const s = troughStatus({ ...trough, consumptionRate: 0 }, day(2026, 12, 5))
    expect(s.remainingKg).toBe(500)
    expect(s.autonomyDays).toBeNull()
    expect(s.exhaustionDate).toBeNull()
  })

  it('planRefill: debita do estoque só o que foi colocado', () => {
    expect(planRefill(trough, 800, '2026-12-05')).toEqual({ previousRemainingKg: 300, addedKg: 500 })
  })

  it('planRefill: completar abaixo do que restava não debita nada', () => {
    expect(planRefill(trough, 200, '2026-12-05').addedKg).toBe(0)
  })
})

describe('percentual e faixa do cocho', () => {
  it('percentual fica entre 0 e 100', () => {
    expect(fillPercentage(250, 1000)).toBe(25)
    expect(fillPercentage(1200, 1000)).toBe(100)
    expect(fillPercentage(-5, 1000)).toBe(0)
    expect(fillPercentage(100, 0)).toBe(0)
  })

  it('faixas: acima de 50% ok; acima de 20% atenção; até 20% crítico', () => {
    expect(troughLevel(50.1)).toBe('ok')
    expect(troughLevel(50)).toBe('warning')
    expect(troughLevel(20.1)).toBe('warning')
    expect(troughLevel(20)).toBe('alert')
  })
})
