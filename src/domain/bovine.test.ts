import { describe, expect, it } from 'vitest'
import { countActiveHeads, deathBlockers, deathNote, isBovineActive } from '@/domain/bovine'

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

describe('óbito', () => {
  const ativo = { status: 'ativo' as const, active: true, entryDate: '2026-03-10' }

  it('TU40: registra só bovino ativo, na data entre a entrada e hoje, depois da última pesagem', () => {
    expect(deathBlockers(ativo, '2026-11-20', '2026-12-11', '2026-11-01')).toEqual([])
    expect(deathBlockers({ ...ativo, status: 'vendido' }, '2026-11-20', '2026-12-11')[0]).toMatch(/Só bovino ativo/)
    expect(deathBlockers(ativo, '2026-12-12', '2026-12-11')[0]).toMatch(/futura/)
    expect(deathBlockers(ativo, '2026-03-01', '2026-12-11')[0]).toMatch(/antes da entrada \(10\/03\/2026\)/)
    expect(deathBlockers(ativo, '2026-10-01', '2026-12-11', '2026-11-01')[0]).toMatch(/pesagem depois dessa data/)
  })

  it('exige data e recusa bovino removido', () => {
    expect(deathBlockers(ativo, '', '2026-12-11')).toEqual(['Informe a data do óbito.'])
    expect(deathBlockers({ ...ativo, active: false }, '2026-11-20', '2026-12-11')).toEqual(['O bovino foi removido.'])
  })

  it('a causa vai para as observações, que guardam o fim até 255 caracteres', () => {
    expect(deathNote(undefined, '2026-11-20', ' Picada de cobra ')).toBe('Óbito em 20/11/2026: Picada de cobra')
    expect(deathNote('Manso', '2026-11-20')).toBe('Manso · Óbito em 20/11/2026')
    const long = deathNote('x'.repeat(300), '2026-11-20', 'Acidente')
    expect(long).toHaveLength(255)
    expect(long.endsWith('Óbito em 20/11/2026: Acidente')).toBe(true)
  })
})
