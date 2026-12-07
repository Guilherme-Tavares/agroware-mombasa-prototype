import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, parseISO, startOfMonth, subMonths } from 'date-fns'
import type {
  Allocation,
  Bovine,
  CashRegister,
  Client,
  Expense,
  ExpenseCategory,
  Division,
  Feed,
  FeedStock,
  FeedTrough,
  Forage,
  Herd,
  HerdPurpose,
  Point,
  Medication,
  MedicationApplication,
  MedicationStock,
  Membership,
  PaymentMethod,
  SanitaryEvent,
  Season,
  SeasonPassage,
  SeasonType,
  Weighing,
} from '@/types/domain'
import type { DemoRun } from '@/types/demo'
import type { RefillInput, SaleDraftInput } from '@/store/useFarmStore'
import type { ManualEntryInput } from '@/domain/finance'
import { computeSaleTotals } from '@/domain/sale'
import { isBovineActive } from '@/domain/bovine'
import { passageGMD } from '@/domain/gmd'
import { interiorPoint, pointInPolygon } from '@/domain/geometry'
import { planRefill } from '@/domain/feedTrough'
import { supportCapacity, UA_WEIGHT_KG } from '@/domain/stocking'
import { createRng } from '@/demo/prng'
import type { DemoConfig, DemoFeedSpec, DemoMedicationSpec } from '@/demo/config'
import { isOpenInterval } from '@/domain/intervals'

// Planejamento da rotina de demonstração (Etapa 7a). Função pura: recebe o
// estado da propriedade ativa, a configuração e o dia da execução, e devolve a
// lista ordenada de operações que o executor aplica pelas MESMAS ações do store
// usadas pelas telas (cadastro, pertencimento, pesagem, lotação, aplicação,
// abastecimento...). Nada é gravado aqui.
//
// O peso de cada bovino segue uma trajetória simulada (ganho diário do rebanho
// na estação × fator individual). Pesagens amostram essa trajetória com o erro
// do método, e as passagens por temporada saem das médias dela: GMD das
// passagens e das pesagens ficam coerentes entre si.

export interface DemoSnapshot {
  propertyId: string
  divisions: Division[]
  forages: Forage[]
  herds: Herd[]
  bovines: Bovine[]
  memberships: Membership[]
  allocations: Allocation[]
  seasons: Season[]
  medications: Medication[]
  feeds: Feed[]
  feedStocks: FeedStock[]
  feedTroughs: FeedTrough[]
  demoRuns: DemoRun[]
  cashRegisters: CashRegister[]
  clients: Client[]
  expenseCategories: ExpenseCategory[]
}

export type DemoOp =
  | { kind: 'season'; date: string; season: Season }
  | { kind: 'herd'; date: string; herd: Herd }
  | { kind: 'medication'; date: string; medication: Medication }
  | { kind: 'feed'; date: string; feed: Feed }
  | { kind: 'trough'; date: string; trough: FeedTrough }
  | { kind: 'bovine'; date: string; bovine: Bovine; settleAcquisition?: boolean }
  | { kind: 'membership'; date: string; bovineId: string; herdId: string; entryWeightKg?: number }
  | { kind: 'medicationStock'; date: string; entry: MedicationStock }
  | { kind: 'feedStock'; date: string; entry: FeedStock }
  | { kind: 'weighing'; date: string; weighing: Weighing }
  | { kind: 'allocation'; date: string; allocation: Allocation }
  | { kind: 'application'; date: string; application: MedicationApplication }
  | { kind: 'refill'; date: string; input: RefillInput }
  | { kind: 'passage'; date: string; passage: SeasonPassage }
  | { kind: 'sanitaryEvent'; date: string; event: SanitaryEvent }
  // Etapa 7b: financeiro, venda e óbito.
  | { kind: 'client'; date: string; client: Client }
  | { kind: 'expenseCategory'; date: string; category: ExpenseCategory }
  /** Sem saldo informado, abre com o sugerido (conferido do último fechado), como na tela. */
  | { kind: 'cashOpen'; date: string; openingBalance?: number }
  /** Fecha o caixa aberto com conferido = calculado + diferença. */
  | { kind: 'cashClose'; date: string; difference: number }
  | { kind: 'expense'; date: string; expense: Expense; settle: boolean }
  | { kind: 'manualEntry'; date: string; input: ManualEntryInput; settle: boolean }
  | { kind: 'sale'; date: string; key: string; input: SaleDraftInput; confirm: boolean; settle: boolean }
  | { kind: 'saleSettlement'; date: string; saleKey: string; paymentMethod?: PaymentMethod }
  | { kind: 'death'; date: string; bovineId: string; cause: string }

export type DemoOpKind = DemoOp['kind']

export const DEMO_OP_KINDS: DemoOpKind[] = [
  'season', 'herd', 'bovine', 'membership', 'weighing', 'allocation', 'passage',
  'medication', 'medicationStock', 'application', 'sanitaryEvent', 'feed', 'feedStock', 'trough', 'refill',
  'client', 'expenseCategory', 'cashOpen', 'cashClose', 'expense', 'manualEntry', 'sale', 'saleSettlement', 'death',
]

/** Ordem de aplicação no mesmo dia: cadastros, depois entradas de estoque, depois movimentos. */
const PRIORITY: Record<DemoOpKind, number> = {
  cashOpen: -1,
  season: 0, herd: 0, medication: 0, feed: 0, trough: 0, client: 0, expenseCategory: 0,
  bovine: 1,
  manualEntry: 0.5,
  membership: 2, medicationStock: 2, feedStock: 2,
  weighing: 3, allocation: 3, application: 3, refill: 3, expense: 3, sale: 3, saleSettlement: 3, death: 3,
  passage: 4, sanitaryEvent: 4,
  cashClose: 9,
}

export interface DemoPlan {
  propertyId: string
  seed: number
  referenceDate: string
  /** Motivo pelo qual a rotina não pode rodar (lista de operações vazia). */
  blocked?: string
  ops: DemoOp[]
  counts: Record<DemoOpKind, number>
  warnings: string[]
  /** Período coberto pelo histórico gerado. */
  window: { from: string; to: string }
  herdNames: string[]
  pastureCount: number
  pastureAreaHa: number
  /** Bovinos ativos ao fim (criados − vendidos − óbitos), contando os já cadastrados. */
  activeBovinesAfter: number
}

export interface PlanOptions {
  /** Instante dos campos createdAt/updatedAt. */
  now?: string
  newId?: () => string
}

const iso = (date: Date) => format(date, 'yyyy-MM-dd')
const round1 = (v: number) => Math.round(v * 10) / 10
const roundTo = (v: number, step: number) => Math.round(v / step) * step
const ceilTo = (v: number, step: number) => Math.ceil(v / step) * step
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

interface SeasonRef { id: string; type: SeasonType; startDate: string; endDate: string }

/**
 * Posição do cocho: do ponto interno da divisão, 45% do caminho até o primeiro
 * vértice (perto da cerca, como na prática). Fica fora do centro, onde os mapas
 * desenham o rebanho; se o ponto cair fora (divisão côncava), usa o ponto interno.
 */
function troughSpot(polygon: Point[]): Point {
  const inner = interiorPoint(polygon)
  const corner = polygon[0]
  const spot = { x: inner.x + (corner.x - inner.x) * 0.45, y: inner.y + (corner.y - inner.y) * 0.45 }
  return pointInPolygon(spot, polygon) ? spot : inner
}

interface PlannedBovine {
  id: string
  entryWeight: number
  factor: number
  acquisitionValue?: number
  /** Dia (desde a formação do rebanho) em que saiu por venda ou óbito; dali em diante não há registros dele. */
  exitDay?: number
}

interface PlannedHerd {
  herd: Herd
  start: Date
  /** Ganho-base acumulado por dia desde a formação (índice 0 = dia da formação). */
  cumulative: number[]
  bovines: PlannedBovine[]
}

export function planDemo(
  snapshot: DemoSnapshot,
  config: DemoConfig,
  today: Date,
  options: PlanOptions = {},
): DemoPlan {
  const now = options.now ?? new Date().toISOString()
  const newId = options.newId ?? (() => crypto.randomUUID())
  const audit = { active: true, createdAt: now, updatedAt: now }
  const rng = createRng(config.seed)
  const pid = snapshot.propertyId
  const base = parseISO(iso(today))
  const todayStr = iso(base)
  const windowStart = subMonths(base, config.monthsBack)

  const ops: DemoOp[] = []
  const warnings: string[] = []
  const push = (op: DemoOp) => ops.push(op)

  const emptyPlan = (blocked?: string): DemoPlan => ({
    propertyId: pid, seed: config.seed, referenceDate: todayStr, blocked, ops: [],
    counts: countOps([]), warnings, window: { from: todayStr, to: todayStr },
    herdNames: [], pastureCount: 0, pastureAreaHa: 0, activeBovinesAfter: 0,
  })

  const previous = snapshot.demoRuns.find((r) => r.propertyId === pid)
  if (previous) {
    return emptyPlan(
      `A demonstração já foi gerada nesta propriedade (${format(parseISO(previous.referenceDate), 'dd/MM/yyyy')}). `
      + 'Rodar de novo duplicaria o histórico.',
    )
  }

  // ── Estado da propriedade ──
  const divisions = snapshot.divisions.filter((d) => d.farmId === pid && d.active !== false && d.status !== 'inactive')
  const pastures = divisions.filter((d) => d.type === 'pasto' && d.area > 0 && d.polygon.length >= 3)
  const forageName = (d: Division) => snapshot.forages.find((f) => f.id === d.forageId)?.name
  const capacityUa = (d: Division) => d.area * supportCapacity(d, forageName(d))
  const pastureAreaHa = pastures.reduce((sum, d) => sum + d.area, 0)
  if (pastures.length === 0) {
    warnings.push('Não há pastos demarcados: lotações, cochos e abastecimentos não serão criados. Demarque divisões do tipo pasto para completá-los.')
  }

  const existingHerds = snapshot.herds.filter((h) => h.farmId === pid && h.active !== false)
  const propertyBovines = snapshot.bovines.filter((b) => b.propertyId === pid && b.active !== false)
  const activeBovines = propertyBovines.filter(isBovineActive)
  const propertySeasons = snapshot.seasons.filter((s) => s.active !== false && (!s.propertyId || s.propertyId === pid))

  // ── Quantidades ──
  let newBovineCount = Math.max(0, config.targetBovines - activeBovines.length)
  if (pastures.length > 0) {
    const capacityHeads = Math.floor(
      (pastures.reduce((sum, d) => sum + capacityUa(d), 0) * config.maxOccupancy * UA_WEIGHT_KG) / config.referenceWeightKg,
    )
    const room = Math.max(0, capacityHeads - activeBovines.length)
    if (room < newBovineCount) {
      warnings.push(
        `Os pastos (${round1(pastureAreaHa)} ha) comportam cerca de ${capacityHeads} cabeças; `
        + `serão criados ${room} bovinos em vez de ${newBovineCount}.`,
      )
      newBovineCount = room
    }
  }
  let newHerdCount = Math.max(0, config.targetHerds - existingHerds.length)
  if (newHerdCount === 0 && newBovineCount > 0) {
    warnings.push(`A propriedade já tem ${existingHerds.length} rebanhos; nenhum rebanho nem bovino novo será criado.`)
    newBovineCount = 0
  }
  newHerdCount = Math.min(newHerdCount, Math.max(newBovineCount > 0 ? 1 : 0, Math.floor(newBovineCount / config.minHeadsPerHerd)))

  // Financeiro (7b): os caixas do histórico são abertos mês a mês, então a
  // rotina não gera financeiro numa propriedade que já tem caixa.
  const financeBlocked = snapshot.cashRegisters.some((r) => r.propertyId === pid && r.active !== false)
  if (financeBlocked) {
    warnings.push('A propriedade já tem caixa registrado: vendas, caixas, despesas e lançamentos de demonstração não serão gerados.')
  }

  // ── Temporadas (águas: out. a abr.; seca: mai. a set.) ──
  // Candidatas dos últimos anos, menos as que coincidem com temporadas já cadastradas.
  const seasonRefs: SeasonRef[] = propertySeasons.map((s) => ({ id: s.id, type: s.type, startDate: s.startDate, endDate: s.endDate }))
  const candidates: Season[] = []
  for (let y = base.getFullYear() - 4; y <= base.getFullYear(); y++) {
    const periods = [
      { type: 'seca' as const, startDate: `${y}-05-01`, endDate: `${y}-09-30`, name: `Seca ${y}` },
      { type: 'aguas' as const, startDate: `${y}-10-01`, endDate: `${y + 1}-04-30`, name: `Águas ${y}/${y + 1}` },
    ]
    for (const p of periods) {
      if (p.startDate > todayStr) continue
      const clash = seasonRefs.some((s) => s.startDate <= p.endDate && p.startDate <= s.endDate)
        || propertySeasons.some((s) => s.name.toLowerCase() === p.name.toLowerCase())
      if (!clash) candidates.push({ id: newId(), propertyId: pid, name: p.name, type: p.type, startDate: p.startDate, endDate: p.endDate, ...audit })
    }
  }

  // Formação dos rebanhos novos. A engorda entra no fim da N-ésima temporada
  // concluída para trás (N = 4 por padrão): assim o detalhe de cada rebanho de
  // engorda mostra ao menos N passagens, qualquer que seja o mês da execução.
  const completed = [...seasonRefs, ...candidates]
    .filter((s) => s.endDate < todayStr)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  const anchor = completed.at(-config.engordaCompletedSeasons)
  const purposes: HerdPurpose[] = Array.from({ length: newHerdCount }, (_, i) => (i % 2 === 0 ? 'engorda' : 'recria'))
  const formation = purposes.map((purpose) => (
    purpose === 'engorda' && anchor
      ? addDays(parseISO(anchor.endDate), -rng.int(...config.engordaEntryBeforeSeasonEndDays))
      : addDays(base, -rng.int(...config.herdAgeDays[purpose === 'engorda' ? 'engorda' : 'recria']))
  ))
  const historyStart = iso(formation.reduce((min, d) => (d < min ? d : min), windowStart))

  for (const season of candidates) {
    if (season.endDate < historyStart) continue
    seasonRefs.push(season)
    push({ kind: 'season', date: '0000-00-00', season })
  }
  seasonRefs.sort((a, b) => a.startDate.localeCompare(b.startDate))
  const seasonOn = (date: string): SeasonRef | undefined => {
    let found: SeasonRef | undefined
    for (const s of seasonRefs) if (s.startDate <= date && date <= s.endDate) found = s
    return found
  }

  // ── Rebanhos e bovinos ──
  const usedHerdNames = new Set(existingHerds.map((h) => h.name.toLowerCase()))
  const herdName = (purpose: HerdPurpose) => {
    const label = purpose === 'engorda' ? 'Engorda' : 'Recria'
    for (let i = 0; i < 26; i++) {
      const name = `${label} ${String.fromCharCode(65 + i)}`
      if (!usedHerdNames.has(name.toLowerCase())) {
        usedHerdNames.add(name.toLowerCase())
        return name
      }
    }
    return `${label} ${usedHerdNames.size + 1}`
  }

  const usedTags = new Set(propertyBovines.map((b) => b.earTag).filter(Boolean) as string[])
  const usedNames = new Set(propertyBovines.map((b) => b.name.toLowerCase()))
  const highestTag = Math.max(0, ...[...usedTags].map((t) => Number(t.replace(/\D/g, '')) || 0))
  let nextTag = Math.max(config.firstEarTag, highestTag + 1)
  // Brinco com quatro dígitos; nome pela categoria e número (ex.: "Boi 101", brinco 0101).
  const takeTag = (label: string) => {
    for (;;) {
      const n = nextTag++
      const tag = String(n).padStart(4, '0')
      const name = `${label} ${n}`
      if (!usedTags.has(tag) && !usedNames.has(name.toLowerCase())) {
        usedTags.add(tag)
        usedNames.add(name.toLowerCase())
        return { tag, name }
      }
    }
  }

  // Divide as cabeças entre os rebanhos novos, com alguma variação de tamanho.
  const weights = Array.from({ length: newHerdCount }, () => rng.float(0.8, 1.2))
  const weightSum = weights.reduce((a, b) => a + b, 0)
  const sizes = weights.map((w) => Math.floor((w / weightSum) * newBovineCount))
  for (let i = 0; sizes.reduce((a, b) => a + b, 0) < newBovineCount; i++) sizes[i % sizes.length]++

  // Vendidos e mortos saem antes de hoje: os rebanhos recebem essas cabeças a
  // mais, para a propriedade terminar com a meta de bovinos ativos.
  const engordaIndexes = purposes.flatMap((p, i) => (p === 'engorda' ? [i] : []))
  const recriaIndexes = purposes.flatMap((p, i) => (p === 'recria' ? [i] : []))
  // As vendas somam no máximo 30% das cabeças novas, para não pesar em pasto pequeno.
  const drawnSales = !financeBlocked && engordaIndexes.length > 0 ? rng.int(...config.sales.count) : 0
  const saleHeads = Array.from({ length: drawnSales }, () => rng.int(...config.sales.headsPerSale))
  const saleBudget = Math.floor(newBovineCount * 0.3)
  while (saleHeads.length > 0 && saleHeads.reduce((a, b) => a + b, 0) > saleBudget) {
    const i = saleHeads.indexOf(Math.max(...saleHeads))
    if (saleHeads[i] > 3) saleHeads[i]--
    else saleHeads.pop()
  }
  const saleCount = saleHeads.length
  saleHeads.forEach((heads, k) => { for (let j = 0; j < heads; j++) sizes[engordaIndexes[(k + j) % engordaIndexes.length]]++ })
  const deathPool = recriaIndexes.length > 0 ? recriaIndexes : engordaIndexes
  const deathCount = deathPool.length > 0 ? config.deaths.count : 0
  for (let k = 0; k < deathCount; k++) sizes[deathPool[k % deathPool.length]]++

  const planned: PlannedHerd[] = []
  for (let i = 0; i < newHerdCount; i++) {
    const purpose = purposes[i]
    const start = formation[i]
    const formedAt = iso(start)
    const herd: Herd = {
      id: newId(), farmId: pid, name: herdName(purpose), purpose, formedAt,
      targetExitWeightKg: config.targetExitWeightKg[purpose], targetGmdKg: config.targetGmdKg[purpose],
      ...audit,
    }
    push({ kind: 'herd', date: formedAt, herd })

    // Ganho-base diário: um valor por estação (instância), igual para o rebanho.
    // Média de dois sorteios: concentra perto do meio da faixa e evita extremos.
    const gmdBySeason = new Map<string, number>()
    const baseGmd = (date: string) => {
      const s = seasonOn(date)
      const key = s?.id ?? 'transicao'
      if (!gmdBySeason.has(key)) {
        const [min, max] = config.gmdBySeason[s?.type ?? 'transicao']
        gmdBySeason.set(key, (rng.float(min, max) + rng.float(min, max)) / 2)
      }
      return gmdBySeason.get(key)!
    }
    const days = differenceInCalendarDays(base, start)
    const cumulative = [0]
    for (let d = 0; d < days; d++) cumulative.push(cumulative[d] + baseGmd(iso(addDays(start, d))))

    const [wMin, wMax] = config.entryWeightKg
    // A engorda está há quase dois anos na propriedade: entrou como bezerro, mais leve.
    const entryRange: [number, number] = purpose === 'engorda' ? [wMin, wMin + 50] : [wMin + 20, wMax]
    const bovines: PlannedBovine[] = []
    for (let k = 0; k < sizes[i]; k++) {
      const male = rng.chance(config.maleShare)
      const category = male ? (purpose === 'engorda' ? 'boi' : 'garrote') : 'novilha'
      const { tag, name } = takeTag(category === 'boi' ? 'Boi' : category === 'garrote' ? 'Garrote' : 'Novilha')
      const breed = rng.weighted(config.breeds)
      const entryWeight = Math.round(rng.float(entryRange[0], entryRange[1]))
      const factor = clamp(rng.normal(1, config.individualGmdSd), 0.8, 1.2)
      const acquisitionValue = rng.chance(config.acquisitionShare)
        ? roundTo(entryWeight * rng.float(config.pricePerKg[0], config.pricePerKg[1]), 10)
        : undefined
      const bovine: Bovine = {
        id: newId(), propertyId: pid, name, earTag: tag,
        sex: male ? 'M' : 'F',
        category,
        breed, coatColor: rng.pick(config.coatColors[breed] ?? ['Branca']),
        birthDate: iso(addDays(start, -rng.int(240, 420))),
        currentWeight: entryWeight, lastWeighDate: formedAt,
        origin: 'comprado', provenance: rng.pick(config.provenances),
        entryDate: formedAt, entryWeightKg: entryWeight, acquisitionValue,
        status: 'ativo', ...audit,
      }
      push({ kind: 'bovine', date: formedAt, bovine, settleAcquisition: !financeBlocked && acquisitionValue != null })
      push({ kind: 'membership', date: formedAt, bovineId: bovine.id, herdId: herd.id, entryWeightKg: entryWeight })
      push({
        kind: 'weighing', date: formedAt,
        weighing: { id: newId(), bovineId: bovine.id, date: formedAt, weightKg: entryWeight, method: 'balanca', notes: 'Pesagem de entrada', ...audit },
      })
      bovines.push({ id: bovine.id, entryWeight, factor, acquisitionValue })
    }
    planned.push({ herd, start, cumulative, bovines })
  }

  const weightAt = (h: PlannedHerd, b: PlannedBovine, dayIndex: number) =>
    b.entryWeight + b.factor * h.cumulative[clamp(dayIndex, 0, h.cumulative.length - 1)]
  /** Ainda na propriedade no dia (vendido ou morto sai no próprio dia da baixa). */
  const present = (b: PlannedBovine, dayIndex: number) => b.exitDay === undefined || dayIndex < b.exitDay
  const presentOn = (h: PlannedHerd, dayIndex: number) => h.bovines.filter((b) => present(b, dayIndex))
  const averageOf = (h: PlannedHerd, group: PlannedBovine[], dayIndex: number) =>
    group.reduce((sum, b) => sum + weightAt(h, b, dayIndex), 0) / Math.max(1, group.length)
  const herdAverage = (h: PlannedHerd, dayIndex: number) => averageOf(h, presentOn(h, dayIndex), dayIndex)
  const indexOf = (h: PlannedHerd, date: Date) => differenceInCalendarDays(date, h.start)

  // ── Saídas (7b): vendas de engorda no peso de abate e óbitos ──
  // Decididas antes de pesagens, passagens, lotações e aplicações, que deixam
  // de existir para o bovino a partir do dia da baixa.
  interface PlannedSale { key: string; date: Date; items: { bovineId: string; weightKg: number }[]; herdBovines: PlannedBovine[] }
  const plannedSales: PlannedSale[] = []
  const engordaHerds = planned.filter((h) => h.herd.purpose === 'engorda')
  if (saleCount > 0) {
    const [nearest, farthest] = config.sales.daysBack
    for (let k = 0; k < saleCount; k++) {
      const t = saleCount === 1 ? 1 : k / (saleCount - 1)
      const back = clamp(Math.round(farthest - t * (farthest - nearest)) + rng.int(-6, 6), nearest, farthest)
      const date = addDays(base, -back)
      const [minW, maxW] = config.sales.weightKg
      const candidates = engordaHerds.flatMap((h) => {
        const day = indexOf(h, date)
        if (day < 60) return []
        return presentOn(h, day)
          .map((b) => ({ h, b, w: weightAt(h, b, day) }))
          .filter((c) => c.w >= minW && c.w <= maxW)
      }).sort((a, b) => b.w - a.w)
      const chosen = candidates.slice(0, saleHeads[k])
      if (chosen.length < 3) {
        warnings.push(`Venda de ${format(date, 'dd/MM/yyyy')} não gerada: poucos bovinos de engorda entre ${minW} e ${maxW} kg.`)
        continue
      }
      for (const c of chosen) c.b.exitDay = indexOf(c.h, date)
      plannedSales.push({
        key: `sale-${k}`, date,
        items: chosen.map((c) => ({ bovineId: c.b.id, weightKg: Math.round(c.w) })),
        herdBovines: chosen.map((c) => c.b),
      })
    }
  }

  const plannedDeaths: { date: Date; bovineId: string; cause: string }[] = []
  {
    const pool = planned.filter((h) => (recriaIndexes.length > 0 ? h.herd.purpose === 'recria' : h.herd.purpose === 'engorda'))
    for (let k = 0; k < deathCount && pool.length > 0; k++) {
      const h = pool[k % pool.length]
      const lifetime = h.cumulative.length - 1
      if (lifetime < 60) continue
      // Uma morte no meio da vida do rebanho, outra mais recente.
      const day = clamp(Math.round(lifetime * (k % 2 === 0 ? 0.45 : 0.85)) + rng.int(-10, 10), 30, lifetime - 10)
      const alive = h.bovines.filter((b) => present(b, day))
      if (alive.length === 0) continue
      const b = rng.pick(alive)
      b.exitDay = day
      plannedDeaths.push({ date: addDays(h.start, day), bovineId: b.id, cause: config.deaths.causes[k % config.deaths.causes.length] })
    }
  }

  // ── Pesagens: o rebanho todo no mesmo dia, a cada 30 a 60 dias ──
  for (const h of planned) {
    const total = h.cumulative.length - 1
    const sessions: number[] = []
    for (let d = rng.int(...config.weighingIntervalDays); d <= total; d += rng.int(...config.weighingIntervalDays)) sessions.push(d)
    const last = sessions.at(-1) ?? 0
    if (total - last > 45) {
      const extra = total - rng.int(3, 20)
      if (extra - last >= 15) sessions.push(extra)
    }
    for (const d of sessions) {
      const date = iso(addDays(h.start, d))
      const scale = rng.chance(config.scaleShare)
      for (const b of presentOn(h, d)) {
        const real = weightAt(h, b, d)
        const weightKg = scale
          ? Math.round(real * (1 + rng.normal(0, 0.005)))
          : roundTo(real * (1 + rng.normal(0, 0.03)), 5)
        push({
          kind: 'weighing', date,
          weighing: { id: newId(), bovineId: b.id, date, weightKg, method: scale ? 'balanca' : 'visual', ...audit },
        })
      }
    }
  }

  // ── Passagens por temporada concluída ──
  for (const h of planned) {
    for (const s of seasonRefs) {
      if (s.endDate >= todayStr) continue
      const start = s.startDate > h.herd.formedAt ? parseISO(s.startDate) : h.start
      const end = parseISO(s.endDate)
      const days = differenceInCalendarDays(end, start)
      if (days < config.minPassageDays) continue
      // O mesmo grupo no começo e no fim: quem ficou até o fim da temporada.
      const group = presentOn(h, indexOf(h, end))
      if (group.length === 0) continue
      const initialWeight = round1(averageOf(h, group, indexOf(h, start)))
      const finalWeight = round1(averageOf(h, group, indexOf(h, end)))
      const gmd = passageGMD(initialWeight, finalWeight, days)
      if (gmd === null) continue
      push({
        kind: 'passage', date: s.endDate,
        passage: { id: newId(), herdId: h.herd.id, seasonId: s.id, initialWeight, finalWeight, headCount: group.length, days, gmd, ...audit },
      })
    }
  }

  // ── Lotações: rotação entre os pastos, levando o rebanho ao pasto mais folgado ──
  if (pastures.length > 0) {
    const moves: { date: Date; herd: PlannedHerd }[] = []
    for (const h of planned) {
      for (let t = h.start; t <= base; t = addDays(t, rng.int(...config.rotationDays))) moves.push({ date: t, herd: h })
    }
    moves.sort((a, b) => a.date.getTime() - b.date.getTime())
    const current = new Map<string, string>()
    const ua = (h: PlannedHerd, date: Date) => (presentOn(h, indexOf(h, date)).length * herdAverage(h, indexOf(h, date))) / UA_WEIGHT_KG
    for (const { date, herd: h } of moves) {
      const here = current.get(h.herd.id)
      const options = pastures.filter((d) => d.id !== here)
      if (options.length === 0) continue
      const load = (div: Division) => planned
        .filter((o) => o !== h && current.get(o.herd.id) === div.id)
        .reduce((sum, o) => sum + ua(o, date), 0)
      const ranked = options
        .map((div) => ({ div, ratio: (load(div) + ua(h, date)) / Math.max(0.01, capacityUa(div)), tie: rng.next() }))
        .sort((a, b) => a.ratio - b.ratio || a.tie - b.tie)
      const target = ranked[0].div
      current.set(h.herd.id, target.id)
      const startDate = iso(date)
      push({
        kind: 'allocation', date: startDate,
        allocation: { id: newId(), herdId: h.herd.id, divisionId: target.id, startDate, headCount: presentOn(h, indexOf(h, date)).length, ...audit },
      })
    }

    // Rebanhos já cadastrados e sem lotação aberta vão para o pasto mais folgado hoje.
    for (const herd of existingHerds) {
      const open = snapshot.allocations.some((a) => a.herdId === herd.id && isOpenInterval(a))
      if (open) continue
      const heads = activeBovines.filter((b) => b.herdId === herd.id).length
      const load = (div: Division) => planned
        .filter((o) => current.get(o.herd.id) === div.id)
        .reduce((sum, o) => sum + ua(o, base), 0)
      const target = [...pastures].sort((a, b) => load(a) / capacityUa(a) - load(b) / capacityUa(b))[0]
      push({
        kind: 'allocation', date: todayStr,
        allocation: { id: newId(), herdId: herd.id, divisionId: target.id, startDate: todayStr, headCount: heads, ...audit },
      })
    }
  }

  // Bovinos já cadastrados com rebanho e sem pertencimento aberto ganham o vínculo.
  for (const b of activeBovines) {
    if (!b.herdId) continue
    const open = snapshot.memberships.some((m) => m.bovineId === b.id && !m.endDate && m.active !== false)
    if (open) continue
    const startDate = [b.entryDate, b.createdAt?.slice(0, 10), todayStr].find((d) => d && d <= todayStr) ?? todayStr
    push({ kind: 'membership', date: startDate, bovineId: b.id, herdId: b.herdId, entryWeightKg: b.entryWeightKg })
  }

  // ── Sanidade ──
  const medicationIds = new Map<string, string>()
  const medicationSpec = new Map<string, DemoMedicationSpec>()
  for (const spec of config.medications) {
    medicationSpec.set(spec.key, spec)
    const existing = snapshot.medications.find(
      (m) => m.propertyId === pid && m.active !== false && m.commercialName.toLowerCase() === spec.commercialName.toLowerCase(),
    )
    if (existing) {
      medicationIds.set(spec.key, existing.id)
      continue
    }
    const medication: Medication = {
      id: newId(), propertyId: pid, commercialName: spec.commercialName, activeIngredient: spec.activeIngredient,
      type: spec.type, route: spec.route, withdrawalDays: spec.withdrawalDays || undefined, ...audit,
    }
    medicationIds.set(spec.key, medication.id)
    push({ kind: 'medication', date: '0000-00-00', medication })
  }
  const doseFor = (spec: DemoMedicationSpec, weightKg: number) =>
    'fixedMl' in spec.dose ? spec.dose.fixedMl : round1(weightKg * spec.dose.mlPerKg)
  const usage = new Map<string, { date: string; ml: number }[]>()
  const apply = (key: string, h: PlannedHerd, b: PlannedBovine, date: Date, reason: string) => {
    const spec = medicationSpec.get(key)
    const medicationId = medicationIds.get(key)
    if (!spec || !medicationId) return
    if (!present(b, indexOf(h, date))) return
    const dateStr = iso(date)
    const dose = doseFor(spec, weightAt(h, b, indexOf(h, date)))
    push({
      kind: 'application', date: dateStr,
      application: { id: newId(), bovineId: b.id, medicationId, appliedAt: `${dateStr}T00:00:00`, dose, doseUnit: 'ml', reason, ...audit },
    })
    if (!usage.has(key)) usage.set(key, [])
    usage.get(key)!.push({ date: dateStr, ml: dose })
  }

  for (const h of planned) {
    const entry = addDays(h.start, 1)
    if (entry <= base) for (const b of h.bovines) apply(config.entryTreatment, h, b, entry, 'Vermifugação de entrada')
  }
  for (let y = windowStart.getFullYear(); y <= base.getFullYear(); y++) {
    for (const c of config.campaigns) {
      const date = new Date(y, c.month - 1, c.day)
      if (date < windowStart || date >= base) continue
      for (const h of planned) {
        if (addDays(h.start, 1) >= date) continue
        for (const b of h.bovines) for (const key of c.medications) apply(key, h, b, date, c.reason)
      }
    }
  }
  const treatment = config.individualTreatment
  const withBovines = planned.filter((h) => h.bovines.length > 0)
  for (let i = 0; i < treatment.past && withBovines.length > 0; i++) {
    const h = rng.pick(withBovines)
    const lifetime = h.cumulative.length - 1
    if (lifetime < 50) continue
    apply(treatment.medication, h, rng.pick(h.bovines), addDays(h.start, rng.int(2, lifetime - 40)), rng.pick(treatment.reasons))
  }
  const fattening = withBovines.filter((h) => h.herd.purpose === 'engorda')
  const recentlyTreated: string[] = []
  for (let i = 0; i < treatment.recent && fattening.length > 0; i++) {
    const h = rng.pick(fattening)
    const alive = presentOn(h, indexOf(h, base))
    if (alive.length === 0) continue
    const b = rng.pick(alive)
    apply(treatment.medication, h, b, addDays(base, -rng.int(5, 20)), rng.pick(treatment.reasons))
    recentlyTreated.push(b.id)
  }

  // Compras de medicamento: uma antes de cada lote de uso (usos a até 60 dias do primeiro).
  for (const [key, uses] of usage) {
    const spec = medicationSpec.get(key)!
    const medicationId = medicationIds.get(key)!
    const sorted = [...uses].sort((a, b) => a.date.localeCompare(b.date))
    const low = key === config.lowStockMedication
    let batchStart = 0
    for (let i = 1; i <= sorted.length; i++) {
      if (i < sorted.length && differenceInCalendarDays(parseISO(sorted[i].date), parseISO(sorted[batchStart].date)) <= 60) continue
      const need = sorted.slice(batchStart, i).reduce((sum, u) => sum + u.ml, 0)
      const quantity = low ? ceilTo(need, 50) : ceilTo(need * 1.15, 500)
      const entryDate = iso(addDays(parseISO(sorted[batchStart].date), -7))
      push({
        kind: 'medicationStock', date: entryDate,
        entry: {
          id: newId(), propertyId: pid, medicationId, quantity, unit: 'ml', entryDate, minimumStock: spec.minimumStockMl,
          batchNumber: `L${entryDate.slice(2, 4)}${String(rng.int(100, 999))}`,
          expiryDate: iso(addDays(parseISO(entryDate), 720)), ...audit,
        },
      })
      batchStart = i
    }
  }

  // Eventos sanitários futuros, pendentes.
  config.upcomingEvents.forEach((e, i) => {
    const target = planned[i % Math.max(1, planned.length)]
    const scheduledDate = iso(addDays(base, rng.int(...e.inDays)))
    push({
      kind: 'sanitaryEvent', date: todayStr,
      event: {
        id: newId(), propertyId: pid, type: e.type, scheduledDate, status: 'pendente',
        medicationId: e.medication ? medicationIds.get(e.medication) : undefined,
        herdId: target?.herd.id, ...audit,
      },
    })
  })

  // ── Alimentação: alimentos, cochos nos pastos e abastecimentos semanais ──
  const feedIds = new Map<string, string>()
  const feedSpec = new Map<string, DemoFeedSpec>()
  for (const spec of config.feeds) {
    feedSpec.set(spec.key, spec)
    const existing = snapshot.feeds.find(
      (f) => (!f.propertyId || f.propertyId === pid) && f.active !== false && f.name.toLowerCase() === spec.name.toLowerCase(),
    )
    if (existing) {
      feedIds.set(spec.key, existing.id)
      continue
    }
    const feed: Feed = { id: newId(), propertyId: pid, name: spec.name, type: spec.type, proteinPercentage: spec.proteinPercentage, ...audit }
    feedIds.set(spec.key, feed.id)
    push({ kind: 'feed', date: '0000-00-00', feed })
  }

  const divisionIds = new Set(divisions.map((d) => d.id))
  const existingTroughs = snapshot.feedTroughs.filter((t) => divisionIds.has(t.divisionId) && t.active !== false)
  const usedIdentifiers = new Set(existingTroughs.map((t) => t.identifier.toLowerCase()))
  let troughNumber = 1
  const troughIdentifier = () => {
    for (;;) {
      const id = `C${troughNumber++}`
      if (!usedIdentifiers.has(id.toLowerCase())) {
        usedIdentifiers.add(id.toLowerCase())
        return id
      }
    }
  }
  const feedUsage = new Map<string, { date: string; kg: number }[]>()
  const troughDivisions = pastures.filter((d) => !existingTroughs.some((t) => t.divisionId === d.id)).slice(0, config.maxTroughs)
  troughDivisions.forEach((division, index) => {
    const spec = feedSpec.get(config.troughFeedCycle[index % config.troughFeedCycle.length])!
    const feedId = feedIds.get(spec.key)!
    const capacity = rng.pick(spec.capacityKg)
    const rate = round1(rng.float(...spec.consumptionKgPerDay))
    const step = capacity >= 300 ? 10 : 5
    const fill = () => Math.min(capacity, roundTo(capacity * rng.float(0.85, 1), step))

    // Datas, de trás para a frente: o primeiro cocho termina em faixa crítica hoje.
    const lastTotal = fill()
    const critical = index === 0
    const lastOffset = critical
      ? Math.ceil((lastTotal - capacity * 0.15) / rate)
      : rng.int(0, 3)
    const dates: Date[] = [addDays(base, -lastOffset)]
    for (;;) {
      const prev = addDays(dates[0], -rng.int(...config.refillIntervalDays))
      if (differenceInCalendarDays(base, prev) > config.refillHistoryDays) break
      dates.unshift(prev)
    }

    const polygonPoint = troughSpot(division.polygon)
    const geoPoint = division.geoPolygon && division.geoPolygon.length >= 3
      ? troughSpot(division.geoPolygon.map((g) => ({ x: g.lng, y: g.lat })))
      : undefined
    const trough: FeedTrough = {
      id: newId(), divisionId: division.id, identifier: troughIdentifier(), capacity,
      material: rng.pick(config.troughMaterials), covered: rng.chance(0.5),
      position: polygonPoint, geoPosition: geoPoint ? { lat: geoPoint.y, lng: geoPoint.x } : undefined,
      currentAmount: 0, currentFeedId: feedId, consumptionRate: rate, lastRefillDate: '', ...audit,
    }
    push({ kind: 'trough', date: iso(dates[0]), trough })

    // Simula o cocho com as funções do domínio para saber o que cada abastecimento debita.
    let state = { currentAmount: 0, capacity, consumptionRate: rate, lastRefillDate: '' }
    dates.forEach((d, i) => {
      const date = iso(d)
      const totalKg = i === dates.length - 1 ? lastTotal : fill()
      const { addedKg } = planRefill(state, totalKg, date)
      push({ kind: 'refill', date, input: { troughId: trough.id, feedId, date, totalKg, consumptionRate: rate } })
      if (!feedUsage.has(spec.key)) feedUsage.set(spec.key, [])
      feedUsage.get(spec.key)!.push({ date, kg: addedKg })
      state = { ...state, currentAmount: totalKg, lastRefillDate: date }
    })
  })

  // Compras de alimento: sempre que o saldo simulado não cobre o abastecimento,
  // compra o consumo previsto dos 30 dias seguintes (com folga).
  for (const [key, uses] of feedUsage) {
    const spec = feedSpec.get(key)!
    const feedId = feedIds.get(key)!
    let stock = snapshot.feedStocks
      .filter((s) => s.propertyId === pid && s.feedId === feedId && s.unit === 'kg' && s.active !== false)
      .reduce((sum, s) => sum + s.quantity, 0)
    const sorted = [...uses].sort((a, b) => a.date.localeCompare(b.date))
    sorted.forEach((u, i) => {
      if (stock < u.kg + spec.minimumStockKg) {
        const horizon = iso(addDays(parseISO(u.date), 30))
        const need = sorted.slice(i).filter((x) => x.date < horizon).reduce((sum, x) => sum + x.kg, 0)
        const quantity = ceilTo(Math.max(need, u.kg) * 1.2 + spec.minimumStockKg, 50)
        push({
          kind: 'feedStock', date: u.date,
          entry: { id: newId(), propertyId: pid, feedId, quantity, unit: 'kg', entryDate: u.date, minimumStock: spec.minimumStockKg, ...audit },
        })
        stock += quantity
      }
      stock -= u.kg
    })
  }

  // ── Vendas, óbitos e financeiro (Etapa 7b) ──
  for (const d of plannedDeaths) {
    push({ kind: 'death', date: iso(d.date), bovineId: d.bovineId, cause: d.cause })
  }

  if (!financeBlocked) {
    const fin = config.finance
    const money = (v: number) => Math.round(v * 100) / 100

    // Catálogos: reaproveita pelo nome o que já existe.
    const categoryIds = new Map<string, string>()
    for (const spec of fin.categories) {
      const existing = snapshot.expenseCategories.find(
        (c) => c.propertyId === pid && c.active !== false && c.name.toLowerCase() === spec.name.toLowerCase(),
      )
      if (existing) { categoryIds.set(spec.key, existing.id); continue }
      const category: ExpenseCategory = { id: newId(), propertyId: pid, name: spec.name, group: spec.group, ...audit }
      categoryIds.set(spec.key, category.id)
      push({ kind: 'expenseCategory', date: '0000-00-00', category })
    }
    const clientIds = new Map<string, string>()
    for (const spec of fin.clients) {
      const existing = snapshot.clients.find(
        (c) => c.propertyId === pid && c.active !== false && c.name.toLowerCase() === spec.name.toLowerCase(),
      )
      if (existing) { clientIds.set(spec.key, existing.id); continue }
      const client: Client = { id: newId(), propertyId: pid, name: spec.name, personType: spec.personType, ...audit }
      clientIds.set(spec.key, client.id)
      push({ kind: 'client', date: '0000-00-00', client })
    }

    // Movimento liquidado por mês (AAAA-MM), para o planejamento dos aportes.
    const flow = new Map<string, { in: number; out: number }>()
    const move = (date: string, amount: number, type: 'in' | 'out') => {
      const m = date.slice(0, 7)
      const f = flow.get(m) ?? { in: 0, out: 0 }
      f[type] += amount
      flow.set(m, f)
    }

    const addExpense = (date: string, category: string, description: string, amount: number, settle = true) => {
      const expense: Expense = {
        id: newId(), propertyId: pid, categoryId: categoryIds.get(category)!, description: description.slice(0, 150),
        amount: money(amount), date, ...audit,
      }
      push({ kind: 'expense', date, expense, settle })
      if (settle) move(date, expense.amount, 'out')
    }

    // Compras dos insumos que a rotina já deu entrada no estoque.
    for (const op of ops) {
      if (op.kind === 'medicationStock') {
        const key = [...medicationIds].find(([, id]) => id === op.entry.medicationId)?.[0]
        const spec = key ? medicationSpec.get(key) : undefined
        const price = key ? fin.medicationPricePerMl[key] : undefined
        if (spec && price) addExpense(op.date, fin.medicationCategory, `Compra de ${spec.commercialName} (${number(op.entry.quantity)} ml)`, op.entry.quantity * price)
      } else if (op.kind === 'feedStock') {
        const key = [...feedIds].find(([, id]) => id === op.entry.feedId)?.[0]
        const spec = key ? feedSpec.get(key) : undefined
        const price = key ? fin.feedPricePerKg[key] : undefined
        if (spec && price) addExpense(op.date, fin.feedCategory, `Compra de ${spec.name} (${number(op.entry.quantity)} kg)`, op.entry.quantity * price)
      } else if (op.kind === 'bovine' && op.settleAcquisition && op.bovine.acquisitionValue) {
        move(op.date, op.bovine.acquisitionValue, 'out')
      }
    }

    // Meses do histórico: do primeiro registro até o mês corrente.
    const firstDate = ops.filter((o) => o.date !== '0000-00-00').reduce((min, o) => (o.date < min ? o.date : min), todayStr)
    const months: Date[] = []
    for (let m = startOfMonth(parseISO(firstDate)); m <= base; m = addMonths(m, 1)) months.push(m)

    // Despesas recorrentes.
    months.forEach((m, index) => {
      for (const r of fin.recurring) {
        if (r.month && m.getMonth() + 1 !== r.month) continue
        if (r.everyMonths && index % r.everyMonths !== 1 % r.everyMonths) continue
        const day = Math.min(r.day, endOfMonth(m).getDate())
        const date = iso(new Date(m.getFullYear(), m.getMonth(), day))
        if (date > todayStr || date < firstDate) continue
        addExpense(date, r.category, `${r.description} · ${format(m, 'MM/yyyy')}`, rng.float(...r.amount))
      }
    })

    // Vendas confirmadas. Da mais recente para a mais antiga: a prazo a receber,
    // a prazo vencida (o vencido da demonstração), a prazo recebida, e à vista.
    const sc = config.sales
    const newestFirst = [...plannedSales].sort((a, b) => b.date.getTime() - a.date.getTime())
    newestFirst.forEach((sale, rank) => {
      const date = iso(sale.date)
      const toOther = rank === 1 && sc.otherClients.length > 0
      const clientId = clientIds.get(toOther ? rng.pick(sc.otherClients) : rng.pick(sc.slaughterhouseClients))!
      const pricePerArroba = roundTo(rng.float(...sc.pricePerArroba), 0.5)
      const term = rank <= 2
      const dueDate = term ? iso(addDays(sale.date, rng.int(...sc.termDays))) : undefined
      const paymentMethod: PaymentMethod = term ? 'boleto' : rng.pick(sc.paymentMethods.filter((m) => m !== 'boleto'))
      const total = computeSaleTotals(sale.items, pricePerArroba).totalValue
      push({
        kind: 'sale', date, key: sale.key, confirm: true, settle: !term,
        input: {
          clientId, date, pricePerArroba, items: sale.items, paymentMethod, dueDate,
          gtaNumber: String(rng.int(100000, 999999)),
          notes: `Venda de ${sale.items.length} bovinos de engorda (demonstração)`,
        },
      })
      if (!term) move(date, total, 'in')
      // A recebida liquida no vencimento; a vencida e a do prazo em curso ficam pendentes.
      if (rank === 2 && dueDate && dueDate <= todayStr) {
        push({ kind: 'saleSettlement', date: dueDate, saleKey: sale.key, paymentMethod: 'boleto' })
        move(dueDate, total, 'in')
      }
    })

    // Rascunho de hoje: os mais pesados da engorda, com um animal em carência
    // (se houver) para o alerta aparecer.
    {
      const today = engordaHerds.flatMap((h) => presentOn(h, indexOf(h, base)).map((b) => ({ h, b, w: weightAt(h, b, indexOf(h, base)) })))
      const inWithdrawal = today.filter((c) => recentlyTreated.includes(c.b.id))
      const heaviest = today.filter((c) => !recentlyTreated.includes(c.b.id)).sort((a, b) => b.w - a.w)
      const heads = rng.int(...sc.draftHeads)
      const chosen = [...inWithdrawal.slice(0, 1), ...heaviest].slice(0, heads)
      if (chosen.length > 0) {
        push({
          kind: 'sale', date: todayStr, key: 'draft', confirm: false, settle: false,
          input: {
            clientId: clientIds.get(sc.slaughterhouseClients[0])!, date: todayStr,
            pricePerArroba: roundTo(rng.float(...sc.pricePerArroba), 0.5),
            items: chosen.map((c) => ({ bovineId: c.b.id, weightKg: roundTo(c.w, 5) })),
            paymentMethod: 'pix',
            notes: 'Rascunho: conferir pesos na balança antes de confirmar',
          },
        })
      }
    }

    // Lançamento manual pendente, a vencer.
    push({
      kind: 'manualEntry', date: todayStr, settle: false,
      input: {
        type: 'saida', description: fin.pendingManual.description, amount: money(rng.float(...fin.pendingManual.amount)),
        accrualDate: todayStr, dueDate: iso(addDays(base, rng.int(...fin.pendingManual.dueInDays))), paymentMethod: 'pix',
      },
    })

    // Caixas mensais: abre no dia 1 (o primeiro com o saldo inicial), fecha no
    // último dia com o conferido; o do mês corrente fica aberto. Antes de cada
    // mês, um aporte do proprietário se as saídas previstas passarem do saldo.
    const diffMonths = new Map<number, number>()
    fin.closingDifferences.forEach((d, i) => diffMonths.set(months.length - 2 - i * 3, d))
    let balance = fin.initialCashBalance
    months.forEach((m, index) => {
      const open = iso(index === 0 ? parseISO(firstDate) : m)
      push(index === 0 ? { kind: 'cashOpen', date: open, openingBalance: fin.initialCashBalance } : { kind: 'cashOpen', date: open })
      const f = flow.get(format(m, 'yyyy-MM')) ?? { in: 0, out: 0 }
      if (balance - f.out < fin.minCashBalance) {
        const amount = ceilTo(fin.minCashBalance + f.out - balance, fin.contributionStep)
        push({
          kind: 'manualEntry', date: open, settle: true,
          input: { type: 'entrada', description: 'Aporte de capital do proprietário', amount, accrualDate: open, paymentMethod: 'transferencia' },
        })
        balance += amount
      }
      balance += f.in - f.out
      if (index < months.length - 1) {
        const difference = diffMonths.get(index) ?? 0
        push({ kind: 'cashClose', date: iso(endOfMonth(m)), difference })
        balance += difference
      }
    })
  }

  // ── Ordenação: por data, prioridade do tipo e ordem de criação ──
  const ordered = ops
    .map((op, seq) => ({ op, seq }))
    .sort((a, b) => a.op.date.localeCompare(b.op.date) || PRIORITY[a.op.kind] - PRIORITY[b.op.kind] || a.seq - b.seq)
    .map((x) => x.op)

  const dated = ordered.filter((op) => op.date !== '0000-00-00')
  return {
    propertyId: pid,
    seed: config.seed,
    referenceDate: todayStr,
    ops: ordered,
    counts: countOps(ordered),
    warnings,
    window: { from: dated[0]?.date ?? todayStr, to: todayStr },
    herdNames: planned.map((h) => h.herd.name),
    pastureCount: pastures.length,
    pastureAreaHa: round1(pastureAreaHa),
    activeBovinesAfter: activeBovines.length + planned.reduce((sum, h) => sum + h.bovines.filter((b) => b.exitDay === undefined).length, 0),
  }
}

const number = (n: number) => n.toLocaleString('pt-BR')

function countOps(ops: DemoOp[]): Record<DemoOpKind, number> {
  const counts = Object.fromEntries(DEMO_OP_KINDS.map((k) => [k, 0])) as Record<DemoOpKind, number>
  for (const op of ops) counts[op.kind]++
  return counts
}
