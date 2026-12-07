import { describe, expect, it } from 'vitest'
import { bovineWeightCache, latestWeighing } from './weighing'

const bovine = { id: 'b1', currentWeight: 330, lastWeighDate: '2026-06-01', entryWeightKg: 220, entryDate: '2026-01-05' }
const w = (id: string, date: string, weightKg: number, extra: object = {}) => ({ id, bovineId: 'b1', date, weightKg, ...extra })

describe('latestWeighing', () => {
  it('escolhe a mais recente por data e, no mesmo dia, a última registrada', () => {
    const list = [
      w('a', '2026-03-01', 260),
      w('b', '2026-06-01', 330, { createdAt: '2026-06-01T08:00' }),
      w('c', '2026-06-01', 332, { createdAt: '2026-06-01T09:00' }),
      w('x', '2026-07-01', 999, { bovineId: 'outro' }),
    ]
    expect(latestWeighing(list, 'b1')?.id).toBe('c')
  })
})

describe('bovineWeightCache', () => {
  it('TU23: remover a pesagem mais recente volta o cache para a anterior', () => {
    const list = [w('a', '2026-03-01', 260), w('b', '2026-06-01', 330, { active: false })]
    expect(bovineWeightCache(list, bovine)).toEqual({ currentWeight: 260, lastWeighDate: '2026-03-01' })
  })

  it('corrigir o peso da mais recente atualiza o cache', () => {
    expect(bovineWeightCache([w('a', '2026-03-01', 260), w('b', '2026-06-01', 335)], bovine))
      .toEqual({ currentWeight: 335, lastWeighDate: '2026-06-01' })
  })

  it('sem pesagens ativas, volta ao peso de entrada', () => {
    expect(bovineWeightCache([w('a', '2026-03-01', 260, { active: false })], bovine))
      .toEqual({ currentWeight: 220, lastWeighDate: '2026-01-05' })
  })

  it('sem pesagens e sem entrada, mantém o cache do cadastro', () => {
    const semEntrada = { ...bovine, entryWeightKg: undefined, entryDate: undefined }
    expect(bovineWeightCache([], semEntrada)).toEqual({ currentWeight: 330, lastWeighDate: '2026-06-01' })
  })
})
