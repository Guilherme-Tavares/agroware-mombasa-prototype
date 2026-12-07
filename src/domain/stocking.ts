import type { Division } from '@/types/domain'

// Taxa de lotação em UA/ha. 1 UA (unidade animal) = 450 kg de peso vivo.

export const UA_WEIGHT_KG = 450

export function weightToUA(weightKg: number): number {
  return weightKg / UA_WEIGHT_KG
}

/** UA/ha de uma lotação: cabeças × peso médio, convertidos em UA, sobre a área. */
export function calculateStockingRate(headCount: number, averageWeightKg: number, areaHa: number): number {
  if (areaHa <= 0) return 0
  return (headCount * weightToUA(averageWeightKg)) / areaHa
}

/** UA/ha de uma divisão com uma ou mais lotações abertas. */
export function divisionStockingRate(
  loads: { headCount: number; averageWeightKg: number }[],
  areaHa: number,
): number {
  if (areaHa <= 0) return 0
  const ua = loads.reduce((sum, l) => sum + l.headCount * weightToUA(l.averageWeightKg), 0)
  return ua / areaHa
}

export type ForageGroup = 'mombaca' | 'brachiaria' | 'other'

/** Capacidade de referência por grupo de forrageira, em UA/ha. */
export const REFERENCE_CAPACITY_UA_HA: Record<ForageGroup, number> = {
  mombaca: 3.0,
  brachiaria: 1.5,
  other: 2.0,
}

export function forageGroup(forageName?: string): ForageGroup {
  const n = (forageName ?? '').toLowerCase()
  if (n.includes('mombaça') || n.includes('mombaca')) return 'mombaca'
  if (n.includes('brachiaria') || n.includes('urochloa')) return 'brachiaria'
  return 'other'
}

/**
 * Capacidade de suporte da divisão, em UA/ha: a informada pelo produtor ou,
 * sem ela, a referência da forrageira plantada.
 */
export function supportCapacity(division: Pick<Division, 'supportCapacityUaHa'>, forageName?: string): number {
  return division.supportCapacityUaHa && division.supportCapacityUaHa > 0
    ? division.supportCapacityUaHa
    : REFERENCE_CAPACITY_UA_HA[forageGroup(forageName)]
}

/** Até 100% da capacidade, ok; até 125%, atenção; acima, alerta. */
export function getStockingStatus(current: number, capacity: number): 'ok' | 'warning' | 'alert' {
  const ratio = capacity > 0 ? current / capacity : 0
  if (ratio <= 1.0) return 'ok'
  if (ratio <= 1.25) return 'warning'
  return 'alert'
}
