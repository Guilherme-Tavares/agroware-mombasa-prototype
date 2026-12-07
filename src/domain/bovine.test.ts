import { describe, expect, it } from 'vitest'
import { countActiveHeads, isBovineActive } from '@/domain/bovine'

describe('bovino ativo', () => {
  it('conta só quem está ativo e não foi excluído', () => {
    expect(isBovineActive({ status: 'ativo', active: true })).toBe(true)
    expect(isBovineActive({ status: 'vendido', active: true })).toBe(false)
    expect(isBovineActive({ status: 'obito', active: true })).toBe(false)
    expect(isBovineActive({ status: 'ativo', active: false })).toBe(false)
  })

  it('cabeças ativas de um rebanho', () => {
    const bovines = [
      { herdId: 'r1', status: 'ativo' as const, active: true },
      { herdId: 'r1', status: 'ativo' as const, active: true },
      { herdId: 'r1', status: 'vendido' as const, active: true },
      { herdId: 'r1', status: 'ativo' as const, active: false },
      { herdId: 'r2', status: 'ativo' as const, active: true },
    ]
    expect(countActiveHeads(bovines, 'r1')).toBe(2)
    expect(countActiveHeads(bovines, 'r3')).toBe(0)
  })
})
