import { describe, expect, it } from 'vitest'
import {
  REFERENCE_CAPACITY_UA_HA,
  calculateStockingRate,
  divisionStockingRate,
  forageGroup,
  getStockingStatus,
  supportCapacity,
  weightToUA,
} from '@/domain/stocking'

describe('lotação (UA/ha)', () => {
  it('TU04: 20 cab. × 360 kg em 8 ha dão 16 UA e 2,00 UA/ha', () => {
    expect(20 * weightToUA(360)).toBe(16)
    expect(calculateStockingRate(20, 360, 8)).toBe(2)
  })

  it('área zero ou negativa não divide: devolve 0', () => {
    expect(calculateStockingRate(20, 360, 0)).toBe(0)
    expect(divisionStockingRate([{ headCount: 20, averageWeightKg: 360 }], -1)).toBe(0)
  })

  it('divisão com duas lotações soma as UA', () => {
    const rate = divisionStockingRate([
      { headCount: 20, averageWeightKg: 360 },
      { headCount: 10, averageWeightKg: 450 },
    ], 13)
    expect(rate).toBe(2) // (16 + 10) UA ÷ 13 ha
  })
})

describe('capacidade de suporte e situação', () => {
  it('reconhece o grupo da forrageira pelo nome', () => {
    expect(forageGroup('Capim Mombaça')).toBe('mombaca')
    expect(forageGroup('MOMBACA')).toBe('mombaca')
    expect(forageGroup('Urochloa brizantha')).toBe('brachiaria')
    expect(forageGroup('Tifton 85')).toBe('other')
    expect(forageGroup(undefined)).toBe('other')
  })

  it('capacidade informada pelo produtor prevalece sobre a referência', () => {
    expect(supportCapacity({ supportCapacityUaHa: 4.2 }, 'Mombaça')).toBe(4.2)
    expect(supportCapacity({ supportCapacityUaHa: 0 }, 'Mombaça')).toBe(REFERENCE_CAPACITY_UA_HA.mombaca)
    expect(supportCapacity({}, 'Brachiaria')).toBe(REFERENCE_CAPACITY_UA_HA.brachiaria)
  })

  it('situação: até 100% ok, até 125% atenção, acima alerta', () => {
    expect(getStockingStatus(3, 3)).toBe('ok')
    expect(getStockingStatus(3.75, 3)).toBe('warning')
    expect(getStockingStatus(3.76, 3)).toBe('alert')
    expect(getStockingStatus(5, 0)).toBe('ok')
  })
})
