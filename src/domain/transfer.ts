import type { Bovine, BovineTransfer, Herd, Membership } from '@/types/domain'
import { isOpenInterval, type IntervalPatch } from '@/domain/intervals'
import { formatDate } from '@/utils/format'

// Transferência de bovino entre propriedades do mesmo usuário (RF33, RF65).
// Ao transferir, o bovino passa à propriedade de destino, sai do rebanho e o
// pertencimento aberto na origem é encerrado na data da transferência.
//
// Desfazer (remover) segue a regra dos vínculos (src/domain/intervals.ts): o
// bovino volta à origem e o pertencimento que a transferência encerrou reabre,
// se o rebanho ainda existe. Só a transferência mais recente do bovino pode ser
// desfeita, e só enquanto ele está na propriedade de destino, ativo e sem
// rebanho lá (o que veio depois teria de ser desfeito antes).

type TransferRef = Pick<BovineTransfer, 'id' | 'bovineId' | 'originPropertyId' | 'destinationPropertyId' | 'date' | 'active' | 'createdAt'>
type BovineRef = Pick<Bovine, 'id' | 'propertyId' | 'status' | 'active'>
type MembershipRef = Pick<Membership, 'id' | 'bovineId' | 'herdId' | 'startDate' | 'endDate' | 'active' | 'createdAt'>
type HerdRef = Pick<Herd, 'id' | 'farmId' | 'active'>

export interface TransferReversal {
  errors: string[]
  /** Propriedade e rebanho que o bovino recupera. */
  bovine?: { propertyId: string; herdId?: string }
  memberships: IntervalPatch[]
}

/** A transferência ativa mais recente do bovino. */
export function latestTransfer<T extends TransferRef>(transfers: T[], bovineId: string): T | undefined {
  return transfers
    .filter((t) => t.bovineId === bovineId && t.active !== false)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
    .at(-1)
}

/** O pertencimento na origem que a transferência encerrou. */
function closedMembership(
  transfer: TransferRef, memberships: MembershipRef[], herds: HerdRef[],
): MembershipRef | undefined {
  return memberships
    .filter((m) => m.bovineId === transfer.bovineId && m.active !== false && m.endDate === transfer.date)
    .filter((m) => herds.find((h) => h.id === m.herdId)?.farmId === transfer.originPropertyId)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .at(-1)
}

/** Por que a transferência não pode ser desfeita agora (lista vazia: pode). */
export function transferReversalBlockers(
  transfer: TransferRef, transfers: TransferRef[], bovine: BovineRef | undefined, memberships: MembershipRef[],
): string[] {
  if (!bovine || bovine.active === false) return ['O bovino desta transferência foi removido.']
  if (latestTransfer(transfers, transfer.bovineId)?.id !== transfer.id) {
    return ['Só a transferência mais recente do bovino pode ser desfeita ou corrigida.']
  }
  if (bovine.status !== 'ativo') return ['O bovino já saiu da propriedade de destino (venda, óbito ou transferência).']
  if (bovine.propertyId !== transfer.destinationPropertyId) return ['O bovino não está mais na propriedade de destino.']
  if (memberships.some((m) => m.bovineId === bovine.id && isOpenInterval(m) && m.startDate >= transfer.date)) {
    return ['O bovino já entrou num rebanho no destino. Retire-o do rebanho antes de desfazer a transferência.']
  }
  return []
}

/** Efeitos de remover a transferência. */
export function reverseTransferEffects(
  transfer: TransferRef,
  transfers: TransferRef[],
  bovine: BovineRef | undefined,
  memberships: MembershipRef[],
  herds: HerdRef[],
): TransferReversal {
  const errors = transferReversalBlockers(transfer, transfers, bovine, memberships)
  if (errors.length > 0) return { errors, memberships: [] }
  const closed = closedMembership(transfer, memberships, herds)
  const herdAlive = closed && herds.find((h) => h.id === closed.herdId)?.active !== false
  return {
    errors: [],
    bovine: { propertyId: transfer.originPropertyId, herdId: herdAlive ? closed!.herdId : undefined },
    memberships: herdAlive ? [{ id: closed!.id, endDate: null }] : [],
  }
}

/**
 * Efeitos de corrigir a data da transferência: o pertencimento que ela
 * encerrou acompanha a nova data. O destino não se corrige: desfaz-se a
 * transferência e registra-se outra.
 */
export function editTransferDateEffects(
  transfer: TransferRef,
  newDate: string,
  transfers: TransferRef[],
  bovine: BovineRef | undefined,
  memberships: MembershipRef[],
  herds: HerdRef[],
): { errors: string[]; memberships: IntervalPatch[] } {
  if (!newDate) return { errors: ['Informe a data da transferência.'], memberships: [] }
  if (newDate === transfer.date) return { errors: [], memberships: [] }
  if (latestTransfer(transfers, transfer.bovineId)?.id !== transfer.id) {
    return { errors: ['Só a data da transferência mais recente do bovino pode ser corrigida.'], memberships: [] }
  }
  const previous = transfers
    .filter((t) => t.bovineId === transfer.bovineId && t.active !== false && t.id !== transfer.id)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1)
  if (previous && newDate < previous.date) {
    return { errors: [`A data não pode ser anterior à transferência anterior (${formatDate(previous.date)}).`], memberships: [] }
  }
  if (bovine && memberships.some((m) => m.bovineId === bovine.id && m.active !== false && m.herdId && m.startDate > transfer.date && m.startDate < newDate)) {
    return { errors: ['O bovino já tem vínculo no destino antes da nova data.'], memberships: [] }
  }
  const closed = closedMembership(transfer, memberships, herds)
  if (!closed) return { errors: [], memberships: [] }
  if (newDate < closed.startDate) {
    return { errors: [`A data não pode ser anterior à entrada no rebanho de origem (${formatDate(closed.startDate)}).`], memberships: [] }
  }
  return { errors: [], memberships: [{ id: closed.id, endDate: newDate }] }
}
