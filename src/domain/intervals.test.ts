import { describe, expect, it } from 'vitest'
import {
  applyIntervalPatches, editIntervalEffects, isOpenInterval, openInterval, removeIntervalEffects,
  type IntervalRecord,
} from './intervals'

// Sequência típica de um rebanho: A (jan–mar) encerrado por B (mar–jun),
// encerrado por C (jun, aberto).
const A: IntervalRecord = { id: 'A', startDate: '2026-01-10', endDate: '2026-03-01', active: true }
const B: IntervalRecord = { id: 'B', startDate: '2026-03-01', endDate: '2026-06-15', active: true }
const C: IntervalRecord = { id: 'C', startDate: '2026-06-15', active: true }
const chain = [A, B, C]

describe('isOpenInterval / openInterval', () => {
  it('aberto é ativo e sem data de fim; encerrado continua ativo', () => {
    expect(isOpenInterval(C)).toBe(true)
    expect(isOpenInterval(B)).toBe(false)
    expect(isOpenInterval({ ...C, active: false })).toBe(false)
    expect(openInterval(chain)?.id).toBe('C')
  })
})

describe('removeIntervalEffects', () => {
  it('TU21: remover o vínculo aberto reabre o anterior que ele encerrou', () => {
    expect(removeIntervalEffects(chain, C)).toEqual([{ id: 'B', endDate: null }])
  })

  it('remover um vínculo do meio estende o anterior até o fim do removido', () => {
    expect(removeIntervalEffects(chain, B)).toEqual([{ id: 'A', endDate: '2026-06-15' }])
  })

  it('o primeiro vínculo não tem anterior: nada a ajustar', () => {
    expect(removeIntervalEffects(chain, A)).toEqual([])
  })

  it('anterior encerrado por outro motivo (retirada) não reabre', () => {
    const P = { id: 'P', startDate: '2026-01-01', endDate: '2026-02-01', active: true }
    const R = { id: 'R', startDate: '2026-02-10', active: true }
    expect(removeIntervalEffects([P, R], R)).toEqual([])
  })

  it('ignora vínculos já removidos (exclusão lógica)', () => {
    expect(removeIntervalEffects([{ ...B, active: false }, C], C)).toEqual([])
  })
})

describe('editIntervalEffects', () => {
  it('TU22: mudar o início do vínculo aberto move o fim do anterior', () => {
    const r = editIntervalEffects(chain, C, { startDate: '2026-06-20' })
    expect(r.errors).toEqual([])
    expect(r.patches).toEqual([
      { id: 'C', startDate: '2026-06-20', endDate: null },
      { id: 'B', endDate: '2026-06-20' },
    ])
  })

  it('mudar o fim de um encerrado move o início do seguinte', () => {
    const r = editIntervalEffects(chain, A, { startDate: '2026-01-10', endDate: '2026-02-20' })
    expect(r.errors).toEqual([])
    expect(r.patches).toContainEqual({ id: 'B', startDate: '2026-02-20' })
  })

  it('recusa fim antes do início', () => {
    expect(editIntervalEffects(chain, B, { startDate: '2026-03-01', endDate: '2026-02-01' }).errors).toHaveLength(1)
  })

  it('recusa início antes do início do anterior', () => {
    expect(editIntervalEffects(chain, B, { startDate: '2026-01-01', endDate: '2026-06-15' }).errors[0]).toMatch(/anterior/)
  })

  it('recusa reabrir um vínculo encerrado por outro', () => {
    expect(editIntervalEffects(chain, B, { startDate: '2026-03-01', endDate: '' }).errors[0]).toMatch(/aberto/)
  })

  it('recusa sobreposição com vínculo não ligado', () => {
    const P = { id: 'P', startDate: '2026-01-01', endDate: '2026-02-01', active: true }
    const R = { id: 'R', startDate: '2026-02-10', active: true }
    const r = editIntervalEffects([P, R], R, { startDate: '2026-01-20' })
    expect(r.errors[0]).toMatch(/sobrepõe/)
    expect(r.patches).toEqual([])
  })

  it('fim igual ao início do seguinte não é sobreposição', () => {
    const P = { id: 'P', startDate: '2026-01-01', endDate: '2026-02-01', active: true }
    const R = { id: 'R', startDate: '2026-02-10', active: true }
    expect(editIntervalEffects([P, R], P, { startDate: '2026-01-01', endDate: '2026-02-10' }).errors).toEqual([])
  })
})

describe('applyIntervalPatches', () => {
  it('aplica início, fim e reabertura (null vira sem fim)', () => {
    const out = applyIntervalPatches(chain, [{ id: 'B', endDate: null }, { id: 'C', startDate: '2026-07-01' }], 'agora')
    expect(out[1]).toMatchObject({ id: 'B', endDate: undefined, updatedAt: 'agora' })
    expect(out[2]).toMatchObject({ id: 'C', startDate: '2026-07-01' })
    expect(out[0]).toBe(A)
  })
})
