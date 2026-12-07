import type { Bovine, Weighing } from '@/types/domain'

// Cache de peso do bovino (peso_atual_kg, data_ultima_pesagem): vem da pesagem
// ativa mais recente. Corrigir ou remover pesagens recalcula o cache por aqui.

type WeighingRef = Pick<Weighing, 'bovineId' | 'date' | 'weightKg' | 'active' | 'createdAt'>
type BovineRef = Pick<Bovine, 'id' | 'currentWeight' | 'lastWeighDate' | 'entryWeightKg' | 'entryDate'>

export interface WeightCache {
  currentWeight: number
  lastWeighDate: string
}

/** A pesagem ativa mais recente do bovino (por data; no mesmo dia, a última registrada). */
export function latestWeighing<T extends WeighingRef>(weighings: T[], bovineId: string): T | undefined {
  let latest: T | undefined
  for (const w of weighings) {
    if (w.bovineId !== bovineId || w.active === false) continue
    if (!latest || w.date > latest.date || (w.date === latest.date && (w.createdAt ?? '') >= (latest.createdAt ?? ''))) {
      latest = w
    }
  }
  return latest
}

/**
 * Cache de peso do bovino a partir das pesagens. Sem nenhuma pesagem ativa,
 * volta ao peso e à data de entrada; sem eles, mantém o cache atual (o peso
 * informado no cadastro do bovino).
 */
export function bovineWeightCache(weighings: WeighingRef[], bovine: BovineRef): WeightCache {
  const latest = latestWeighing(weighings, bovine.id)
  if (latest) return { currentWeight: latest.weightKg, lastWeighDate: latest.date }
  if (bovine.entryWeightKg != null && bovine.entryWeightKg > 0 && bovine.entryDate) {
    return { currentWeight: bovine.entryWeightKg, lastWeighDate: bovine.entryDate }
  }
  return { currentWeight: bovine.currentWeight, lastWeighDate: bovine.lastWeighDate }
}
