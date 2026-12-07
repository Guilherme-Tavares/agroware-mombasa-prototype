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

// ─── Óbito (escopo v2.6: "o óbito é registrado na consulta do bovino") ─────────

const br = (iso: string) => iso.split('-').reverse().join('/')

/**
 * O que impede registrar o óbito na data informada. `lastWeighingDate` é a
 * pesagem ativa mais recente: um animal não pode ser pesado depois de morto.
 */
export function deathBlockers(
  bovine: Pick<Bovine, 'active' | 'status' | 'entryDate'>,
  date: string,
  today: string,
  lastWeighingDate?: string,
): string[] {
  if (bovine.active === false) return ['O bovino foi removido.']
  if (bovine.status !== 'ativo') return ['Só bovino ativo pode ter o óbito registrado.']
  if (!date) return ['Informe a data do óbito.']
  const errors: string[] = []
  if (date > today) errors.push('A data do óbito não pode ser futura.')
  if (bovine.entryDate && date < bovine.entryDate) errors.push(`A data do óbito não pode ser antes da entrada (${br(bovine.entryDate)}).`)
  if (lastWeighingDate && lastWeighingDate > date) errors.push(`Há pesagem depois dessa data (${br(lastWeighingDate)}).`)
  return errors
}

/** Observação acrescentada ao bovino (até 255 caracteres, mantendo o fim). */
export function deathNote(notes: string | undefined, date: string, cause?: string): string {
  const record = `Óbito em ${br(date)}${cause?.trim() ? `: ${cause.trim()}` : ''}`
  return [notes, record].filter(Boolean).join(' · ').slice(-255)
}
