import { parseISO } from 'date-fns'
import type { FeedTrough, FeedTroughRefill } from '@/types/domain'
import { estimatedRemainingKg } from '@/domain/feedTrough'
import { round2 } from '@/domain/weight'
import { formatDate } from '@/utils/format'

// Correção e remoção de abastecimentos de cocho (Etapa 4).
//
// Os abastecimentos de um cocho formam uma sequência: cada um registra o total
// no cocho logo depois (`initialKg`) e o que foi colocado (`addedKg`, debitado
// do estoque). O seguinte fecha o anterior com o que restava, estimado pelo
// consumo diário. Mexer num abastecimento afeta só os vizinhos:
//  - o anterior passa a fechar na data do abastecimento mudado (ou, se este
//    foi removido, na do seguinte);
//  - o seguinte recalcula o que foi colocado, porque o cocho tinha outro saldo;
//  - o estoque recebe a diferença do que foi colocado, alimento a alimento;
//  - se o mudado é o mais recente, o cache do cocho é refeito a partir dele (ou
//    do anterior, se foi removido).
// Sem anterior, o primeiro abastecimento mantém o saldo de antes dele
// (`initialKg - addedKg`). Registros migrados sem `addedKg` não movem estoque.

type TroughRef = Pick<FeedTrough, 'capacity' | 'consumptionRate'>
type TroughCache = Partial<Pick<FeedTrough, 'currentAmount' | 'lastRefillDate' | 'currentFeedId' | 'consumptionRate'>>

export interface RefillChange {
  date: string
  initialKg: number
  feedId: string
  consumptionRate?: number
}

export interface FeedStockMove {
  feedId: string
  /** kg a somar ao estoque (negativo debita). */
  deltaKg: number
}

export interface RefillEffects {
  errors: string[]
  /** Mudanças nos abastecimentos, inclusive no próprio editado. */
  patches: { id: string; changes: Partial<FeedTroughRefill> }[]
  stockMoves: FeedStockMove[]
  /** Novo cache do cocho, quando o abastecimento mais recente mudou. */
  trough?: TroughCache
}

/** Abastecimentos ativos do cocho, do mais antigo ao mais recente. */
export function troughRefillChain<T extends Pick<FeedTroughRefill, 'troughId' | 'date' | 'active' | 'createdAt'>>(
  refills: T[], troughId: string,
): T[] {
  return refills
    .filter((r) => r.troughId === troughId && r.active !== false)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
}

type RefillLike = Pick<FeedTroughRefill, 'date' | 'initialKg' | 'consumptionRate'>

/** kg que restavam de `r` na data `date`, limitado ao total dele. */
function remainingAt(r: RefillLike, date: string, trough: TroughRef): number {
  const rate = r.consumptionRate ?? trough.consumptionRate
  return Math.min(r.initialKg, estimatedRemainingKg(r.initialKg, rate, r.date, parseISO(date)))
}

/** Saldo do cocho logo antes de `r`, conforme registrado. */
function levelBefore(r: Pick<FeedTroughRefill, 'initialKg' | 'addedKg'>): number | undefined {
  return r.addedKg != null ? Math.max(0, round2(r.initialKg - r.addedKg)) : undefined
}

function cacheFrom(r: Pick<FeedTroughRefill, 'initialKg' | 'date' | 'feedId' | 'consumptionRate'>, trough: TroughRef): TroughCache {
  return {
    currentAmount: r.initialKg,
    lastRefillDate: r.date,
    currentFeedId: r.feedId,
    consumptionRate: r.consumptionRate ?? trough.consumptionRate,
  }
}

function mergeMoves(moves: FeedStockMove[]): FeedStockMove[] {
  const byFeed = new Map<string, number>()
  for (const m of moves) byFeed.set(m.feedId, round2((byFeed.get(m.feedId) ?? 0) + m.deltaKg))
  return [...byFeed].filter(([, d]) => d !== 0).map(([feedId, deltaKg]) => ({ feedId, deltaKg }))
}

/** O seguinte recalcula o que foi colocado, dado o saldo que restava antes dele. */
function recomputeNext(
  next: FeedTroughRefill, remainingBefore: number, patches: RefillEffects['patches'], moves: FeedStockMove[],
): void {
  if (next.addedKg == null) return
  const added = round2(Math.max(0, next.initialKg - remainingBefore))
  if (added === next.addedKg) return
  patches.push({ id: next.id, changes: { addedKg: added } })
  moves.push({ feedId: next.feedId, deltaKg: -(added - next.addedKg) })
}

/** Efeitos de remover o abastecimento `removed`. */
export function removeRefillEffects(
  refills: FeedTroughRefill[], removed: FeedTroughRefill, trough: TroughRef,
): RefillEffects {
  const chain = troughRefillChain(refills, removed.troughId)
  const i = chain.findIndex((r) => r.id === removed.id)
  const previous = i > 0 ? chain[i - 1] : undefined
  const next = i >= 0 ? chain[i + 1] : undefined
  const patches: RefillEffects['patches'] = []
  const moves: FeedStockMove[] = []
  if (removed.addedKg != null) moves.push({ feedId: removed.feedId, deltaKg: removed.addedKg })

  if (next) {
    if (previous) {
      const rem = remainingAt(previous, next.date, trough)
      patches.push({ id: previous.id, changes: { remainingKg: rem, depleted: rem === 0 } })
      recomputeNext(next, rem, patches, moves)
    }
    return { errors: [], patches, stockMoves: mergeMoves(moves) }
  }

  // Era o mais recente: o anterior volta a ser o estado atual do cocho.
  if (previous) {
    patches.push({ id: previous.id, changes: { remainingKg: previous.initialKg, depleted: false } })
    return { errors: [], patches, stockMoves: mergeMoves(moves), trough: cacheFrom(previous, trough) }
  }
  return {
    errors: [],
    patches,
    stockMoves: mergeMoves(moves),
    trough: { currentAmount: levelBefore(removed) ?? 0, lastRefillDate: removed.date },
  }
}

/** Efeitos de corrigir o abastecimento `original` para `change`. */
export function editRefillEffects(
  refills: FeedTroughRefill[], original: FeedTroughRefill, change: RefillChange, trough: TroughRef,
): RefillEffects {
  const chain = troughRefillChain(refills, original.troughId)
  const i = chain.findIndex((r) => r.id === original.id)
  const previous = i > 0 ? chain[i - 1] : undefined
  const next = i >= 0 ? chain[i + 1] : undefined

  const errors: string[] = []
  if (!change.date) errors.push('Informe a data do abastecimento.')
  if (!change.feedId) errors.push('Informe o alimento.')
  if (!(change.initialKg > 0)) errors.push('A quantidade no cocho deve ser maior que zero.')
  else if (change.initialKg > trough.capacity) errors.push(`A quantidade passa da capacidade do cocho (${trough.capacity} kg).`)
  if (change.consumptionRate != null && change.consumptionRate < 0) errors.push('O consumo não pode ser negativo.')
  if (change.date && previous && change.date < previous.date) {
    errors.push(`A data não pode ser anterior à do abastecimento anterior (${formatDate(previous.date)}).`)
  }
  if (change.date && next && change.date > next.date) {
    errors.push(`A data não pode passar da do abastecimento seguinte (${formatDate(next.date)}).`)
  }
  if (errors.length > 0) return { errors, patches: [], stockMoves: [] }

  const updated = { ...original, ...change }
  const patches: RefillEffects['patches'] = []
  const moves: FeedStockMove[] = []

  let added: number | undefined
  if (previous) {
    const rem = remainingAt(previous, updated.date, trough)
    patches.push({ id: previous.id, changes: { remainingKg: rem, depleted: rem === 0 } })
    added = round2(Math.max(0, updated.initialKg - rem))
  } else {
    const before = levelBefore(original)
    added = before != null ? round2(Math.max(0, updated.initialKg - before)) : undefined
  }

  const self: Partial<FeedTroughRefill> = {
    date: updated.date,
    initialKg: updated.initialKg,
    feedId: updated.feedId,
    consumptionRate: updated.consumptionRate,
    addedKg: added,
  }
  let troughCache: TroughCache | undefined
  if (next) {
    const rem = remainingAt(updated, next.date, trough)
    self.remainingKg = rem
    self.depleted = rem === 0
    recomputeNext(next, rem, patches, moves)
  } else {
    self.remainingKg = updated.initialKg
    self.depleted = false
    troughCache = cacheFrom(updated, trough)
  }
  patches.push({ id: original.id, changes: self })

  if (original.addedKg != null) {
    moves.push({ feedId: original.feedId, deltaKg: original.addedKg })
    if (added != null) moves.push({ feedId: updated.feedId, deltaKg: -added })
  }
  return { errors: [], patches, stockMoves: mergeMoves(moves), trough: troughCache }
}
