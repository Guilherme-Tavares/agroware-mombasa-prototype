import type { Bovine } from '@/types/domain'

// Ciclo de vida do bovino. `status` diz se ele ainda está na propriedade
// (ativo) ou saiu (vendido, óbito, transferido); `active` é só a exclusão
// lógica do registro. Um bovino conta no rebanho quando as duas coisas valem.

export function isBovineActive(bovine: Pick<Bovine, 'active' | 'status'>): boolean {
  return bovine.active !== false && bovine.status === 'ativo'
}

/**
 * Cabeças ativas de um rebanho. Fonte única do número de cabeças usado na
 * lotação (RF26, `numero_cabecas`) e nas estatísticas de rebanho.
 */
export function countActiveHeads(bovines: Pick<Bovine, 'herdId' | 'active' | 'status'>[], herdId: string): number {
  return bovines.filter((b) => b.herdId === herdId && isBovineActive(b)).length
}
