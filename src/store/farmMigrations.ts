import { parseISO } from 'date-fns'
import type {
  Bovine,
  BovineStatus,
  Client,
  FeedTrough,
  FeedTroughRefill,
  Sale,
  SaleItem,
  SaleLotBovine,
} from '@/types/domain'
import { estimatedRemainingKg } from '@/domain/feedTrough'
import { computeSaleTotals } from '@/domain/sale'
import { nextDocumentCode } from '@/domain/documentCode'
import { kgToArroba, round2 } from '@/domain/weight'

// Passos de migração do estado persistido de `useFarmStore`. Cada passo leva o
// estado da versão anterior à seguinte sem descartar dado do usuário; o que
// não tem correspondência direta é reconstruído com a melhor informação
// disponível e documentado aqui.

/** Forma gravada até a v2: abastecimentos dentro do cocho, sem id. */
interface LegacyRefill {
  date: string
  amount: number
  feedId: string
  consumptionRate?: number
  remainingKg?: number
  depleted?: boolean
}
type LegacyTrough = FeedTrough & { refillHistory?: LegacyRefill[] }
type LegacyBovine = Omit<Bovine, 'status'> & { status?: BovineStatus }
type LegacySale = Omit<Sale, 'clientId' | 'userId' | 'code' | 'status'> &
  Partial<Pick<Sale, 'clientId' | 'userId' | 'code' | 'status'>> & { buyer?: string }

/** Coleções que a v3 lê ou cria; o restante do estado passa intacto. */
export interface FarmStateV3Slice {
  currentUserId?: string | null
  feedTroughs?: LegacyTrough[]
  feedTroughRefills?: FeedTroughRefill[]
  bovines?: LegacyBovine[]
  saleLotBovines?: SaleLotBovine[]
  sales?: LegacySale[]
  saleItems?: SaleItem[]
  clients?: Client[]
}

/**
 * v2 → v3 (modelo v2.6):
 * - abastecimentos saem de `FeedTrough.refillHistory` para a coleção
 *   `feedTroughRefills`, com id; o que restava em cada um é estimado pelo
 *   consumo até o abastecimento seguinte;
 * - bovino ganha `status`: os inativados por venda passam a `vendido` (ativos
 *   no sentido de exclusão lógica), os demais a `ativo`;
 * - venda ganha cliente (criado a partir do antigo campo `buyer`), código,
 *   status `confirmada` e itens (um por bovino do lote, com o peso atual).
 */
export function migrateToV3<S extends FarmStateV3Slice>(state: S): S {
  const now = new Date().toISOString()

  // Abastecimentos
  const refills: FeedTroughRefill[] = [...(state.feedTroughRefills ?? [])]
  for (const trough of state.feedTroughs ?? []) {
    const history = [...(trough.refillHistory ?? [])].sort((a, b) => a.date.localeCompare(b.date))
    history.forEach((r, i) => {
      const next = history[i + 1]
      const rate = r.consumptionRate ?? trough.consumptionRate
      const remainingKg = next
        ? Math.min(r.amount, r.remainingKg ?? estimatedRemainingKg(r.amount, rate, r.date, parseISO(next.date)))
        : r.amount
      refills.push({
        id: crypto.randomUUID(),
        troughId: trough.id,
        feedId: r.feedId,
        date: r.date,
        initialKg: r.amount,
        remainingKg,
        consumptionRate: r.consumptionRate,
        depleted: r.depleted ?? (next !== undefined && remainingKg === 0),
        active: true,
        createdAt: now,
        updatedAt: now,
      })
    })
    delete trough.refillHistory
  }
  state.feedTroughRefills = refills

  // Bovinos vendidos: os do lote de cada venda antiga.
  const legacySales = (state.sales ?? []).filter((s) => !s.code)
  const soldOn = new Map<string, string>()
  for (const sale of legacySales) {
    if (!sale.saleLotId) continue
    for (const link of state.saleLotBovines ?? []) {
      if (link.saleLotId === sale.saleLotId && link.active !== false) soldOn.set(link.bovineId, sale.date)
    }
  }
  for (const bovine of state.bovines ?? []) {
    if (bovine.status) continue
    const saleDate = soldOn.get(bovine.id)
    if (saleDate && bovine.active === false) {
      bovine.status = 'vendido'
      bovine.exitDate = saleDate
      bovine.active = true
      bovine.herdId = undefined
    } else {
      bovine.status = 'ativo'
    }
  }

  // Vendas
  const clients: Client[] = [...(state.clients ?? [])]
  const saleItems: SaleItem[] = [...(state.saleItems ?? [])]
  const codesByProperty = new Map<string, string[]>()
  for (const sale of state.sales ?? []) {
    if (sale.code) codesByProperty.set(sale.propertyId, [...(codesByProperty.get(sale.propertyId) ?? []), sale.code])
  }
  const sortedLegacy = [...legacySales].sort((a, b) => a.date.localeCompare(b.date))
  for (const sale of sortedLegacy) {
    const name = sale.buyer?.trim() || 'Comprador não informado'
    let client = clients.find(
      (c) => c.propertyId === sale.propertyId && c.name.toLowerCase() === name.toLowerCase(),
    )
    if (!client) {
      client = { id: crypto.randomUUID(), propertyId: sale.propertyId, name, active: true, createdAt: now, updatedAt: now }
      clients.push(client)
    }

    const codes = codesByProperty.get(sale.propertyId) ?? []
    const code = nextDocumentCode('VND', Number(sale.date.slice(0, 4)), codes)
    codesByProperty.set(sale.propertyId, [...codes, code])

    const bovineIds = (state.saleLotBovines ?? [])
      .filter((l) => l.saleLotId === sale.saleLotId && l.active !== false)
      .map((l) => l.bovineId)
    const inputs = bovineIds.map((id) => ({
      bovineId: id,
      weightKg: state.bovines?.find((b) => b.id === id)?.currentWeight ?? 0,
    })).filter((i) => i.weightKg > 0)
    const totals = computeSaleTotals(inputs, sale.pricePerArroba ?? 0)
    for (const item of totals.items) {
      saleItems.push({
        id: crypto.randomUUID(), saleId: sale.id, bovineId: item.bovineId, weightKg: item.weightKg,
        arrobas: item.arrobas, itemValue: item.itemValue, active: true, createdAt: now, updatedAt: now,
      })
    }

    sale.clientId = client.id
    sale.userId = state.currentUserId ?? ''
    sale.code = code
    sale.status = 'confirmada'
    // Arrobas do total gravado na venda, não dos pesos atuais dos itens.
    sale.totalArrobas = sale.totalWeightKg != null ? round2(kgToArroba(sale.totalWeightKg)) : undefined
    delete sale.buyer
  }
  state.clients = clients
  state.saleItems = saleItems

  return state
}

/**
 * v5 (Etapa 4): lotação encerrada deixa de usar `active: false`. Até a v4,
 * encerrar uma lotação marcava `active: false` junto da data de fim; agora
 * `active` é só a exclusão lógica e "aberta" é não ter data de fim. Como não
 * havia remoção de lotação antes da v5, toda lotação inativa com data de fim
 * era só encerrada e volta a ativa.
 */
export function migrateToV5<S extends { allocations?: { active?: boolean; endDate?: string }[] }>(state: S): S {
  if (!state.allocations) return state
  return {
    ...state,
    allocations: state.allocations.map((a) => (a.active === false && a.endDate ? { ...a, active: true } : a)),
  }
}
