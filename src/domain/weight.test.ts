import { describe, expect, it } from 'vitest'
import { KG_PER_ARROBA, arrobaToKg, kgToArroba, round2 } from '@/domain/weight'

describe('peso e arroba', () => {
  it('arroba é kg de peso vivo ÷ 30', () => {
    expect(KG_PER_ARROBA).toBe(30)
    expect(kgToArroba(1020)).toBe(34)
    expect(arrobaToKg(34)).toBe(1020)
  })

  it('ida e volta preserva o peso', () => {
    expect(arrobaToKg(kgToArroba(487))).toBeCloseTo(487, 10)
  })

  it('round2 arredonda meio centavo para cima, apesar do ponto flutuante', () => {
    expect(round2(1.005)).toBe(1.01)
    expect(round2(16.666666)).toBe(16.67)
    expect(round2(-0.125)).toBe(-0.12)
  })
})
