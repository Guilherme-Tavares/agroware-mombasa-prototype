import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type {
  User,
  UserConfig,
  UserProperty,
  Invitation,
  AccessLevel,
  Farm,
  Division,
  Forage,
  ForagePlanting,
  Herd,
  Bovine,
  BovinePhoto,
  Season,
  Weighing,
  Medication,
  MedicationStock,
  MedicationApplication,
  SanitaryEvent,
  Feed,
  FeedStock,
  Allocation,
  Membership,
  SeasonPassage,
  FeedTrough,
  BovineTransfer,
  Task,
  ExpenseCategory,
  Expense,
  SaleLot,
  SaleLotBovine,
  Sale,
  Notification,
  NotificationUser,
  FeedTroughRefill,
  Client,
  SaleItem,
  CashRegister,
  FinancialEntry,
  PaymentMethod,
} from '@/types/domain'
import type { DemoRun } from '@/types/demo'
import { FORAGE_SPECIES } from '@/data/forageSpecies'
import { planRefill, troughStatus } from '@/domain/feedTrough'
import { deathBlockers, deathNote, isBovineActive } from '@/domain/bovine'
import {
  cancelSaleEffects, computeSaleTotals, confirmSaleEffects, draftSaleCode, validateSaleConfirmation,
} from '@/domain/sale'
import type { SaleEffects } from '@/domain/sale'
import { nextDocumentCode } from '@/domain/documentCode'
import { withdrawalEndDate, withdrawalUntil } from '@/domain/withdrawal'
import { closeSummary, openCashBlockers, reopenBlockers } from '@/domain/cash'
import {
  applyUndo, buildReversal, isOverdue, openRegisterOf, reverseBlockers, saleEntry, settleBlockers, settlePatch,
  syncLinkedEntry, undoEntryEffects, validateManualEntry,
  type LinkContext, type LinkedEntryTarget, type ManualEntryInput,
} from '@/domain/finance'
import { round2 } from '@/domain/weight'
import { adjustStock, applicationStockMoves } from '@/domain/stock'
import { bovineWeightCache } from '@/domain/weighing'
import { editRefillEffects, removeRefillEffects, type RefillChange, type RefillEffects } from '@/domain/refill'
import {
  applyIntervalPatches, editIntervalEffects, isOpenInterval, openInterval, removeIntervalEffects,
} from '@/domain/intervals'
import { editTransferDateEffects, reverseTransferEffects } from '@/domain/transfer'
import { passageGMD } from '@/domain/gmd'
import { formatCurrency, formatDate } from '@/utils/format'
import { persistStorage, reportRehydrateErrors } from '@/store/persistStorage'
import { migrateToV3, migrateToV5 } from '@/store/farmMigrations'
import type { NotificationSeverity } from '@/types/domain'
import { todayISO } from '@/utils/dates'
import { businessDate, businessNow } from '@/store/businessClock'
import { differenceInCalendarDays, parseISO } from 'date-fns'

// ── Movimentos de estoque ──
// Estoque é único por (propriedade, insumo) e só o registro ativo se move
// (src/domain/stock.ts). Para medicamento, só move quando a unidade do estoque
// coincide com a da dose (evita somar grandezas incompatíveis). Para alimento,
// o abastecimento é em kg, então só move estoques em kg. Delta negativo debita.

function moveMedicationStock(
  stocks: MedicationStock[], medicationId: string, propertyId: string, delta: number, unit: string,
): MedicationStock[] {
  return adjustStock(stocks, (s) => s.medicationId === medicationId && s.propertyId === propertyId && s.unit === unit, delta)
}

function moveFeedStock(stocks: FeedStock[], feedId: string, propertyId: string, deltaKg: number): FeedStock[] {
  return adjustStock(stocks, (s) => s.feedId === feedId && s.propertyId === propertyId && s.unit === 'kg', deltaKg)
}

/** Propriedade de um cocho, pela divisão em que está. */
function troughPropertyId(state: Pick<FarmState, 'feedTroughs' | 'divisions' | 'activePropertyId'>, troughId: string): string | null {
  const trough = state.feedTroughs.find((t) => t.id === troughId)
  const division = trough ? state.divisions.find((d) => d.id === trough.divisionId) : undefined
  return division?.farmId ?? state.activePropertyId
}

/** Rebanho do bovino (cache) a partir do pertencimento aberto; só para bovino ativo. */
function refreshHerdCache(bovines: Bovine[], memberships: Membership[], bovineId: string, now: string): Bovine[] {
  return bovines.map((b) => {
    if (b.id !== bovineId) return b
    const open = b.status === 'ativo' ? openInterval(memberships.filter((m) => m.bovineId === bovineId)) : undefined
    return open?.herdId === b.herdId ? b : { ...b, herdId: open?.herdId, updatedAt: now }
  })
}

/** Marca o registro como removido (exclusão lógica). */
function markRemoved<T extends { id: string }>(list: T[], id: string, now: string): T[] {
  return list.map((x) => (x.id === id ? { ...x, active: false, updatedAt: now } : x))
}

// ── Derivação de notificações (RF67) ──
// As notificações são derivadas dos dados. Cada condição vigente tem uma chave
// estável (tipo + referência); o reconcile materializa uma `notificacao` por
// condição sem duplicar enquanto a condição persiste, e marca como resolvida
// aquela cuja condição deixou de valer.

const WEIGH_LATE_DAYS = 45
const EVENT_SOON_DAYS = 14
const EXPIRY_SOON_DAYS = 30

interface DerivedCondition {
  type: string
  referenceType: string
  referenceId: string
  title: string
  message: string
  severity: NotificationSeverity
  /** Propriedade alvo (convites apontam para a propriedade convidada). */
  propertyId: string
}

// Dias de calendário no fuso do aparelho (ler 'AAAA-MM-DD' com `new Date` daria UTC).
function daysFromToday(dateStr: string): number {
  return differenceInCalendarDays(new Date(), parseISO(dateStr.slice(0, 10)))
}
function daysUntil(dateStr: string): number {
  return differenceInCalendarDays(parseISO(dateStr.slice(0, 10)), new Date())
}

function deriveConditions(state: FarmState): DerivedCondition[] {
  const propertyId = state.activePropertyId
  const out: DerivedCondition[] = []
  if (!propertyId) return out

  const divIds = new Set(state.divisions.filter((d) => d.farmId === propertyId).map((d) => d.id))

  // Cocho crítico (nível estimado ≤ 20%)
  const today = new Date()
  state.feedTroughs.filter((t) => divIds.has(t.divisionId) && t.active !== false).forEach((t) => {
    const { level, remainingKg, percentage } = troughStatus(t, today)
    if (level === 'alert') out.push({
      type: 'cocho_critico', referenceType: 'feedTrough', referenceId: t.id, propertyId,
      title: `Cocho ${t.identifier} crítico`,
      message: `Restam cerca de ${Math.round(remainingKg)} kg de ${t.capacity} kg (${Math.round(percentage)}%).`,
      severity: 'critico',
    })
  })

  // Estoque baixo (medicamento e alimento)
  state.medicationStocks.filter((s) => s.propertyId === propertyId && s.active !== false).forEach((s) => {
    if (s.quantity <= s.minimumStock) {
      const med = state.medications.find((m) => m.id === s.medicationId)
      out.push({
        type: 'estoque_baixo', referenceType: 'medicationStock', referenceId: s.id, propertyId,
        title: `Estoque baixo — ${med?.commercialName ?? 'medicamento'}`,
        message: `${s.quantity} ${s.unit} abaixo do mínimo de ${s.minimumStock}.`,
        severity: 'atencao',
      })
    }
  })
  state.feedStocks.filter((s) => s.propertyId === propertyId && s.active !== false).forEach((s) => {
    if (s.quantity <= s.minimumStock) {
      const feed = state.feeds.find((f) => f.id === s.feedId)
      out.push({
        type: 'estoque_baixo', referenceType: 'feedStock', referenceId: s.id, propertyId,
        title: `Estoque baixo — ${feed?.name ?? 'alimento'}`,
        message: `${s.quantity} ${s.unit} abaixo do mínimo de ${s.minimumStock}.`,
        severity: 'atencao',
      })
    }
  })

  // Pesagem atrasada por rebanho
  state.herds.filter((h) => h.farmId === propertyId && h.active !== false).forEach((h) => {
    const members = state.bovines.filter((b) => b.herdId === h.id && isBovineActive(b))
    const latest = members.reduce((mx, b) => (b.lastWeighDate > mx ? b.lastWeighDate : mx), '')
    if (!latest) return
    const days = daysFromToday(latest)
    if (days >= WEIGH_LATE_DAYS) out.push({
      type: 'pesagem_atrasada', referenceType: 'herd', referenceId: h.id, propertyId,
      title: `Pesagem atrasada — ${h.name}`,
      message: `Último registro há ${days} dias.`,
      severity: 'atencao',
    })
  })

  // Evento sanitário próximo (pendente, ≤ 14 dias)
  state.sanitaryEvents.filter((e) => e.propertyId === propertyId && e.status === 'pendente' && e.active !== false).forEach((e) => {
    const d = daysUntil(e.scheduledDate)
    if (d >= 0 && d <= EVENT_SOON_DAYS) out.push({
      type: 'evento_proximo', referenceType: 'sanitaryEvent', referenceId: e.id, propertyId,
      title: `${e.type} em breve`,
      message: `Programado para ${formatDate(e.scheduledDate)} (${d} dia${d !== 1 ? 's' : ''}).`,
      severity: 'informativo',
    })
  })

  // Lançamento vencido (Etapa 5)
  const todayStr = todayISO()
  state.financialEntries.filter((e) => e.propertyId === propertyId && isOverdue(e, todayStr)).forEach((e) => {
    out.push({
      type: 'lancamento_vencido', referenceType: 'financialEntry', referenceId: e.id, propertyId,
      title: `${e.type === 'entrada' ? 'Recebimento' : 'Pagamento'} vencido`,
      message: `${e.description}: ${formatCurrency(e.amount)}, venceu em ${formatDate(e.dueDate!)}.`,
      severity: 'atencao',
    })
  })

  // Validade de medicamento ou alimento em até 30 dias (ou já vencida), com saldo
  const expiry = (referenceType: string, id: string, name: string, expiryDate: string) => {
    const d = daysUntil(expiryDate)
    if (d > EXPIRY_SOON_DAYS) return
    out.push({
      type: 'validade_proxima', referenceType, referenceId: id, propertyId,
      title: `Validade ${d < 0 ? 'vencida' : 'próxima'} · ${name}`,
      message: d < 0 ? `Venceu em ${formatDate(expiryDate)}.` : `Vence em ${formatDate(expiryDate)} (${d} dia${d !== 1 ? 's' : ''}).`,
      severity: d < 0 ? 'critico' : 'atencao',
    })
  }
  state.medicationStocks.filter((s) => s.propertyId === propertyId && s.active !== false && s.expiryDate && s.quantity > 0).forEach((s) => {
    expiry('medicationStock', s.id, state.medications.find((m) => m.id === s.medicationId)?.commercialName ?? 'medicamento', s.expiryDate!)
  })
  state.feedStocks.filter((s) => s.propertyId === propertyId && s.active !== false && s.expiryDate && s.quantity > 0).forEach((s) => {
    expiry('feedStock', s.id, state.feeds.find((f) => f.id === s.feedId)?.name ?? 'alimento', s.expiryDate!)
  })

  // Venda em rascunho com bovino em carência na data da venda
  state.sales.filter((v) => v.propertyId === propertyId && v.status === 'rascunho' && v.active !== false).forEach((v) => {
    const n = state.saleItems
      .filter((i) => i.saleId === v.id && i.active !== false)
      .filter((i) => withdrawalUntil(state.medicationApplications, i.bovineId, v.date)).length
    if (n > 0) out.push({
      type: 'venda_carencia', referenceType: 'sale', referenceId: v.id, propertyId,
      title: 'Venda em rascunho com animal em carência',
      message: `${n} bovino${n !== 1 ? 's' : ''} em carência na data da venda (${formatDate(v.date)}).`,
      severity: 'atencao',
    })
  })

  // Convite pendente para o usuário corrente
  state.invitations.filter((i) => i.invitedUserId === state.currentUserId && i.status === 'pendente').forEach((i) => {
    out.push({
      type: 'convite', referenceType: 'invitation', referenceId: i.id, propertyId: i.propertyId,
      title: 'Novo convite', message: 'Você tem um convite pendente para uma propriedade.',
      severity: 'informativo',
    })
  })

  return out
}

interface FarmState {
  // Conta e acesso
  user: User | null
  /** Usuário que está operando a sessão (base do modelo de níveis de acesso). */
  currentUserId: string | null
  users: User[]
  userConfig: UserConfig | null
  userProperties: UserProperty[]
  invitations: Invitation[]

  // Propriedade ativa e catálogo de propriedades
  farm: Farm | null
  farms: Farm[]
  activePropertyId: string | null

  // Pastagem
  divisions: Division[]
  forages: Forage[]
  foragePlantings: ForagePlanting[]
  feedTroughs: FeedTrough[]
  feedTroughRefills: FeedTroughRefill[]

  // Rebanho e animais
  herds: Herd[]
  bovines: Bovine[]
  bovinePhotos: BovinePhoto[]
  seasons: Season[]
  weighings: Weighing[]

  // Sanidade
  medications: Medication[]
  medicationStocks: MedicationStock[]
  medicationApplications: MedicationApplication[]
  sanitaryEvents: SanitaryEvent[]

  // Alimentação
  feeds: Feed[]
  feedStocks: FeedStock[]

  // Operações
  allocations: Allocation[]
  memberships: Membership[]
  seasonPassages: SeasonPassage[]
  bovineTransfers: BovineTransfer[]

  // Agenda
  tasks: Task[]

  // Financeiro
  expenseCategories: ExpenseCategory[]
  expenses: Expense[]
  clients: Client[]
  saleLots: SaleLot[]
  saleLotBovines: SaleLotBovine[]
  sales: Sale[]
  saleItems: SaleItem[]
  cashRegisters: CashRegister[]
  financialEntries: FinancialEntry[]

  // Notificações
  notifications: Notification[]
  notificationUsers: NotificationUser[]

  // Ferramentas de demonstração (fora do DDL)
  demoRuns: DemoRun[]

  // ── Ações ──
  /** Cria a conta local do dispositivo (modo local do TCC II, escopo §6.5). */
  registerLocalUser: (name: string) => void
  setActiveProperty: (propertyId: string) => void
  updateCurrentUser: (updates: Partial<User>) => void
  updateUserConfig: (updates: Partial<UserConfig>) => void
  // Multiusuário (RF08–RF11)
  inviteUser: (invitation: Invitation) => void
  cancelInvitation: (invitationId: string) => void
  respondInvitation: (invitationId: string, accept: boolean) => void
  updateAccessLevel: (userPropertyId: string, level: AccessLevel) => void
  removeUserAccess: (userPropertyId: string) => void
  transferOwnership: (propertyId: string, newOwnerId: string) => void
  updateFarm: (updates: Partial<Farm>) => void
  /** Com `finance`, mantém o lançamento de aquisição (valor de aquisição) em sincronia. Devolve os erros. */
  addBovine: (bovine: Bovine, opts?: { finance?: FinanceOptions }) => string[]
  updateBovine: (id: string, updates: Partial<Bovine>, opts?: { finance?: FinanceOptions }) => string[]
  /** Óbito: situação `obito`, data de baixa, sai do rebanho e encerra o pertencimento aberto. */
  registerDeath: (id: string, input: { date: string; cause?: string }) => string[]
  /** Desfaz o óbito registrado por engano: volta a ativo, sem reabrir o pertencimento (como no cancelamento da venda). */
  undoDeath: (id: string) => string[]
  allocateHerd: (allocation: Allocation) => void
  deallocateHerd: (herdId: string) => void
  refillFeedTrough: (input: RefillInput) => void
  updateDivision: (id: string, updates: Partial<Division>) => void
  updateHerd: (id: string, updates: Partial<Herd>) => void
  addProperty: (farm: Farm) => void
  updateProperty: (id: string, updates: Partial<Farm>) => void
  addHerd: (herd: Herd) => void
  addDivision: (division: Division) => void
  addForagePlanting: (planting: ForagePlanting) => void
  addSeason: (season: Season) => void
  updateSeason: (id: string, updates: Partial<Season>) => void
  // Cadastros — catálogos e agenda (RF18–RF23)
  addFeedTrough: (trough: FeedTrough) => void
  updateFeedTrough: (id: string, updates: Partial<FeedTrough>) => void
  addMedication: (medication: Medication) => void
  updateMedication: (id: string, updates: Partial<Medication>) => void
  addFeed: (feed: Feed) => void
  updateFeed: (id: string, updates: Partial<Feed>) => void
  addExpenseCategory: (category: ExpenseCategory) => void
  updateExpenseCategory: (id: string, updates: Partial<ExpenseCategory>) => void
  updateForagePlanting: (id: string, updates: Partial<ForagePlanting>) => void
  addSanitaryEvent: (event: SanitaryEvent) => void
  updateSanitaryEvent: (id: string, updates: Partial<SanitaryEvent>) => void
  addTask: (task: Task) => void
  updateTask: (id: string, updates: Partial<Task>) => void
  // Operações (RF24–RF33) — Slice 1: estoques, pesagem, GMD
  addMedicationStock: (entry: MedicationStock) => void
  addFeedStock: (entry: FeedStock) => void
  addWeighing: (weighing: Weighing) => void
  addSeasonPassage: (passage: SeasonPassage) => void
  // Operações — Slice 2: consumo e débito de estoque
  applyMedication: (application: MedicationApplication) => void
  executeSanitaryEvent: (eventId: string, application?: MedicationApplication) => void
  // Operações — Slice 3: movimentação de animais
  setBovineMembership: (bovineId: string, herdId: string | null, opts: { startDate: string; entryWeightKg?: number }) => void
  transferBovine: (transfer: BovineTransfer) => void
  // Correção e remoção dos registros de operação (Etapa 4). A remoção é
  // lógica e desfaz os efeitos; as que podem ser recusadas devolvem os erros.
  updateWeighing: (id: string, changes: WeighingChange) => void
  removeWeighing: (id: string) => void
  updateMedicationApplication: (id: string, changes: ApplicationChange) => void
  removeMedicationApplication: (id: string) => void
  updateFeedTroughRefill: (id: string, change: RefillChange) => string[]
  removeFeedTroughRefill: (id: string) => void
  updateAllocation: (id: string, changes: AllocationChange) => string[]
  removeAllocation: (id: string) => void
  updateMembership: (id: string, changes: MembershipChange) => string[]
  removeMembership: (id: string) => void
  updateSeasonPassage: (id: string, changes: PassageChange) => string[]
  removeSeasonPassage: (id: string) => void
  updateBovineTransfer: (id: string, changes: TransferChange) => string[]
  removeBovineTransfer: (id: string) => string[]
  updateMedicationStock: (id: string, changes: Partial<MedicationStock>) => void
  removeMedicationStock: (id: string) => void
  updateFeedStock: (id: string, changes: Partial<FeedStock>) => void
  removeFeedStock: (id: string) => void
  // Financeiro (RF39–RF41)
  // Notificações (RF67)
  reconcileNotifications: () => void
  markNotificationRead: (notificationId: string) => void
  markNotificationDismissed: (notificationId: string) => void
  markAllNotificationsRead: () => void
  /** Despesa e lançamento de saída vinculado (Etapa 5). Devolve os erros; com erro, nada é gravado. */
  addExpense: (expense: Expense, opts?: FinanceOptions) => string[]
  updateExpense: (id: string, updates: Partial<Expense>, opts?: FinanceOptions) => string[]
  addClient: (client: Client) => void
  updateClient: (id: string, updates: Partial<Client>) => void
  addSaleLot: (lot: SaleLot, bovineIds: string[]) => void
  updateSaleLot: (id: string, updates: Partial<SaleLot>) => void
  // Venda (RF41, RF62): rascunho editável; confirmada só se cancela.
  saveSaleDraft: (input: SaleDraftInput) => SaleResult
  removeSaleDraft: (id: string) => string[]
  confirmSale: (id: string, opts: FinanceOptions) => SaleResult
  cancelSale: (id: string, reason: string) => string[]
  // Caixa (RF79) e lançamentos (RF80)
  openCashRegister: (input: { openingBalance: number; notes?: string }) => { ok: true; register: CashRegister } | { ok: false; errors: string[] }
  closeCashRegister: (id: string, counted: number, notes?: string) => string[]
  reopenCashRegister: (id: string, reason: string) => string[]
  addManualEntry: (input: ManualEntryInput, opts: FinanceOptions) => string[]
  updateManualEntry: (id: string, input: ManualEntryInput) => string[]
  settleEntry: (id: string, input: { date: string; paymentMethod?: PaymentMethod }) => string[]
  reverseEntry: (id: string) => string[]
  cancelEntry: (id: string) => string[]
  /** Registra (ou atualiza, pelo id) uma execução da rotina de demonstração. */
  recordDemoRun: (run: DemoRun) => void
  removeDivisionFromMap: (divisionId: string) => void
  removeHerdFromMap: (herdId: string) => void
  removeTroughFromMap: (troughId: string) => void
  removeFarmFromMap: () => void
}

/** Abastecimento: encher o cocho até `totalKg` na data `date`. */
export interface RefillInput {
  troughId: string
  feedId: string
  date: string
  totalKg: number
  consumptionRate?: number
}

export interface SaleDraftInput {
  /** Rascunho a atualizar; ausente, cria um. */
  id?: string
  clientId: string
  saleLotId?: string
  date: string
  pricePerArroba?: number
  items: { bovineId: string; weightKg: number }[]
  paymentMethod?: PaymentMethod
  /** Só na venda a prazo. */
  dueDate?: string
  gtaNumber?: string
  notes?: string
}

export type SaleResult = { ok: true; sale: Sale } | { ok: false; errors: string[] }

/** "Já paga" ou "receber agora": liquida no caixa aberto. */
export interface FinanceOptions {
  settleNow?: boolean
}

// Campos corrigíveis de cada registro de operação. O vínculo principal (o
// bovino da pesagem, o rebanho da lotação) não muda: para isso, remove-se o
// registro e registra-se outro.
export type WeighingChange = Partial<Pick<Weighing, 'date' | 'weightKg' | 'method' | 'carcassWeightKg' | 'yieldPercentage' | 'notes'>>
export type ApplicationChange = Partial<Pick<MedicationApplication, 'medicationId' | 'appliedAt' | 'dose' | 'doseUnit' | 'route' | 'reason' | 'notes'>>
export type AllocationChange = Pick<Allocation, 'startDate'> & Partial<Pick<Allocation, 'divisionId' | 'headCount'>> & { endDate?: string | null }
export type MembershipChange = Pick<Membership, 'startDate'> & Partial<Pick<Membership, 'entryWeightKg'>> & { endDate?: string | null }
export type PassageChange = Pick<SeasonPassage, 'initialWeight' | 'finalWeight' | 'days'> & Partial<Pick<SeasonPassage, 'headCount'>>
export type TransferChange = Pick<BovineTransfer, 'date'> & Partial<Pick<BovineTransfer, 'reason'>>

/** Aplica ao estado as mudanças descritas por `confirmSaleEffects`/`cancelSaleEffects`. */
function applySaleEffects(state: FarmState, effects: SaleEffects, now: string): Partial<FarmState> {
  const byBovine = new Map(effects.bovines.map((e) => [e.id, e]))
  const closeById = new Map(effects.closeMemberships.map((c) => [c.id, c.endDate]))
  return {
    bovines: state.bovines.map((b) => {
      const e = byBovine.get(b.id)
      if (!e) return b
      return { ...b, status: e.status, exitDate: e.exitDate, herdId: e.leaveHerd ? undefined : b.herdId, updatedAt: now }
    }),
    memberships: state.memberships.map((m) =>
      closeById.has(m.id) ? { ...m, endDate: closeById.get(m.id), updatedAt: now } : m,
    ),
    saleLots: effects.saleLot
      ? state.saleLots.map((l) => (l.id === effects.saleLot!.id ? { ...l, status: effects.saleLot!.status, updatedAt: now } : l))
      : state.saleLots,
  }
}

// ── Financeiro (Etapa 5) ──

const ORIGIN_UNDO_HINT: Record<string, string> = {
  venda: 'Este lançamento é de uma venda: para desfazê-lo, cancele a venda.',
  despesa: 'Este lançamento é de uma despesa: corrija ou remova a despesa.',
  aquisicao_bovino: 'Este lançamento é da aquisição de um bovino: corrija o valor de aquisição no cadastro do bovino.',
  manual: '',
  estorno: 'Um estorno não pode ser estornado.',
}

/** Contexto para as regras de lançamento: usuário, hoje, ids e caixa aberto. */
function financeCtx(state: FarmState, propertyId: string, link: LinkContext['link'], settleNow: boolean): LinkContext {
  return {
    id: crypto.randomUUID(),
    nextId: () => crypto.randomUUID(),
    userId: state.currentUserId ?? '',
    date: businessDate(),
    now: businessNow(),
    propertyId,
    link,
    open: openRegisterOf(state.cashRegisters, propertyId),
    settleNow,
  }
}

/** Lançamento que a despesa deve ter (nenhum, se removida). */
function expenseTarget(e: Expense): LinkedEntryTarget | null {
  if (e.active === false) return null
  return { type: 'saida', origin: 'despesa', description: e.description, amount: e.amount, accrualDate: e.date, dueDate: e.date }
}

/** Lançamento da aquisição do bovino (nenhum, sem valor ou removido). */
function acquisitionTarget(b: Bovine): LinkedEntryTarget | null {
  if (b.active === false || !(Number(b.acquisitionValue) > 0)) return null
  return {
    type: 'saida', origin: 'aquisicao_bovino',
    description: `Aquisição de ${b.name}${b.earTag ? ` · ${b.earTag}` : ''}`,
    amount: b.acquisitionValue!, accrualDate: b.entryDate ?? businessDate(), dueDate: b.entryDate ?? businessDate(),
  }
}

/** Refaz o cache de peso do bovino pelas pesagens (src/domain/weighing.ts). */
function refreshWeightCache(bovines: Bovine[], weighings: Weighing[], bovineId: string | undefined, now: string): Bovine[] {
  if (!bovineId) return bovines
  return bovines.map((b) => {
    if (b.id !== bovineId) return b
    const cache = bovineWeightCache(weighings, b)
    return cache.currentWeight === b.currentWeight && cache.lastWeighDate === b.lastWeighDate
      ? b
      : { ...b, ...cache, updatedAt: now }
  })
}

/** Aplica ao estoque de medicamento os movimentos de uma aplicação corrigida ou removida. */
function applyApplicationMoves(
  state: Pick<FarmState, 'medications' | 'medicationStocks'>, moves: ReturnType<typeof applicationStockMoves>,
): MedicationStock[] {
  return moves.reduce((stocks, m) => {
    const propertyId = state.medications.find((x) => x.id === m.medicationId)?.propertyId
    return propertyId ? moveMedicationStock(stocks, m.medicationId, propertyId, m.delta, m.unit) : stocks
  }, state.medicationStocks)
}

/** Aplica os efeitos de corrigir ou remover um abastecimento (src/domain/refill.ts). */
function applyRefillEffects(
  state: FarmState, troughId: string, fx: RefillEffects, now: string,
): Pick<FarmState, 'feedTroughRefills' | 'feedTroughs' | 'feedStocks'> {
  const patches = new Map(fx.patches.map((p) => [p.id, p.changes]))
  const propertyId = troughPropertyId(state, troughId)
  return {
    feedTroughRefills: state.feedTroughRefills.map((r) =>
      patches.has(r.id) ? { ...r, ...patches.get(r.id), updatedAt: now } : r,
    ),
    feedTroughs: fx.trough
      ? state.feedTroughs.map((t) => (t.id === troughId ? { ...t, ...fx.trough, updatedAt: now } : t))
      : state.feedTroughs,
    feedStocks: propertyId
      ? fx.stockMoves.reduce((stocks, m) => moveFeedStock(stocks, m.feedId, propertyId, m.deltaKg), state.feedStocks)
      : state.feedStocks,
  }
}

/**
 * Completa a aplicação com o que o store sabe: o usuário que aplicou e o fim
 * da carência, calculado pela carência do medicamento.
 */
function withApplicationDefaults(
  application: MedicationApplication, medication: Medication | undefined, userId: string | null,
): MedicationApplication {
  return {
    ...application,
    userId: application.userId ?? userId ?? undefined,
    route: application.route ?? medication?.route,
    withdrawalEndDate: application.withdrawalEndDate ?? withdrawalEndDate(application.appliedAt, medication?.withdrawalDays),
  }
}

const emptyState = {
  user: null,
  currentUserId: null,
  users: [],
  userConfig: null,
  userProperties: [],
  invitations: [],
  farm: null,
  farms: [],
  activePropertyId: null,
  divisions: [],
  forages: FORAGE_SPECIES,
  foragePlantings: [],
  feedTroughs: [],
  feedTroughRefills: [],
  herds: [],
  bovines: [],
  bovinePhotos: [],
  seasons: [],
  weighings: [],
  medications: [],
  medicationStocks: [],
  medicationApplications: [],
  sanitaryEvents: [],
  feeds: [],
  feedStocks: [],
  allocations: [],
  memberships: [],
  seasonPassages: [],
  bovineTransfers: [],
  tasks: [],
  expenseCategories: [],
  expenses: [],
  clients: [],
  saleLots: [],
  saleLotBovines: [],
  sales: [],
  saleItems: [],
  cashRegisters: [],
  financialEntries: [],
  notifications: [],
  notificationUsers: [],
  demoRuns: [],
}

/** Estado gravado no IndexedDB: tudo, menos o catálogo global. */
type PersistedFarmState = Omit<FarmState, 'forages'>

export const useFarmStore = create<FarmState>()(
  persist(
    (set, get) => ({
      ...emptyState,

      // Conta local (RF01 no modo local): nome obrigatório, sem e-mail nem
      // senha. O usuário local passa a ser o usuário corrente, base do vínculo
      // de produtor criado em `addProperty`. Só existe uma conta por dispositivo.
      registerLocalUser: (name) =>
        set((state) => {
          if (state.user) return state
          const now = new Date().toISOString()
          const user: User = {
            id: crypto.randomUUID(), name: name.trim(), email: null, phone: null, online: false,
            active: true, createdAt: now, updatedAt: now,
          }
          const userConfig: UserConfig = {
            id: crypto.randomUUID(), userId: user.id, defaultPropertyId: null, theme: 'claro',
            language: 'pt-BR', weightUnit: 'kg', alertsEnabled: true,
            active: true, createdAt: now, updatedAt: now,
          }
          return { user, users: [user], currentUserId: user.id, userConfig }
        }),

      // Troca a propriedade ativa (RF06). Mantém `farm` em sincronia com a
      // seleção para que os consumidores existentes de `farm` sigam válidos.
      setActiveProperty: (propertyId) =>
        set((state) => {
          const next = state.farms.find((f) => f.id === propertyId)
          return next ? { activePropertyId: propertyId, farm: next } : state
        }),

      updateCurrentUser: (updates) =>
        set((state) => {
          if (!state.user) return state
          const updated = { ...state.user, ...updates }
          return {
            user: updated,
            users: state.users.map((u) => (u.id === updated.id ? updated : u)),
          }
        }),

      // ── Multiusuário (RF08–RF11) ──

      inviteUser: (invitation) =>
        set((state) => ({ invitations: [...state.invitations, invitation] })),

      cancelInvitation: (invitationId) =>
        set((state) => ({
          invitations: state.invitations.map((inv) =>
            inv.id === invitationId ? { ...inv, status: 'cancelado' } : inv,
          ),
        })),

      respondInvitation: (invitationId, accept) =>
        set((state) => {
          const inv = state.invitations.find((i) => i.id === invitationId)
          if (!inv) return state

          const invitations = state.invitations.map((i) =>
            i.id === invitationId ? { ...i, status: accept ? ('aceito' as const) : ('recusado' as const) } : i,
          )
          if (!accept) return { invitations }

          // Aceite: cria ou reativa o vínculo de acesso com o nível oferecido.
          const existing = state.userProperties.find(
            (up) => up.userId === inv.invitedUserId && up.propertyId === inv.propertyId,
          )
          const userProperties = existing
            ? state.userProperties.map((up) =>
                up.id === existing.id ? { ...up, active: true, accessLevel: inv.offeredLevel } : up,
              )
            : [
                ...state.userProperties,
                {
                  id: crypto.randomUUID(),
                  userId: inv.invitedUserId,
                  propertyId: inv.propertyId,
                  accessLevel: inv.offeredLevel,
                  active: true,
                },
              ]
          return { invitations, userProperties }
        }),

      updateAccessLevel: (userPropertyId, level) =>
        set((state) => ({
          userProperties: state.userProperties.map((up) =>
            up.id === userPropertyId ? { ...up, accessLevel: level } : up,
          ),
        })),

      removeUserAccess: (userPropertyId) =>
        set((state) => {
          const up = state.userProperties.find((x) => x.id === userPropertyId)
          // O dono nunca pode ser removido (posse imutável).
          if (!up) return state
          const farm = state.farms.find((f) => f.id === up.propertyId)
          if (farm?.ownerId === up.userId) return state
          return {
            userProperties: state.userProperties.map((x) =>
              x.id === userPropertyId ? { ...x, active: false } : x,
            ),
          }
        }),

      transferOwnership: (propertyId, newOwnerId) =>
        set((state) => {
          // Apenas troca o dono; garante que o novo dono seja produtor.
          const farms = state.farms.map((f) =>
            f.id === propertyId ? { ...f, ownerId: newOwnerId } : f,
          )
          const hasLink = state.userProperties.some(
            (up) => up.userId === newOwnerId && up.propertyId === propertyId,
          )
          const userProperties = hasLink
            ? state.userProperties.map((up) =>
                up.userId === newOwnerId && up.propertyId === propertyId
                  ? { ...up, accessLevel: 'produtor' as const, active: true }
                  : up,
              )
            : [
                ...state.userProperties,
                {
                  id: crypto.randomUUID(),
                  userId: newOwnerId,
                  propertyId,
                  accessLevel: 'produtor' as const,
                  active: true,
                },
              ]
          const farm = state.farm?.id === propertyId
            ? farms.find((f) => f.id === propertyId) ?? state.farm
            : state.farm
          return { farms, userProperties, farm }
        }),

      updateUserConfig: (updates) =>
        set((state) => ({
          userConfig: state.userConfig ? { ...state.userConfig, ...updates } : state.userConfig,
        })),

      updateFarm: (updates) =>
        set((state) => {
          if (!state.farm) return state
          const updated = { ...state.farm, ...updates }
          return {
            farm: updated,
            farms: state.farms.map((f) => (f.id === updated.id ? updated : f)),
          }
        }),

      addBovine: (bovine, opts) => {
        const state = get()
        const bovines = [...state.bovines, bovine]
        if (!opts?.finance) { set({ bovines }); return [] }
        const pid = bovine.propertyId ?? state.activePropertyId ?? ''
        const sync = syncLinkedEntry(state.financialEntries, acquisitionTarget(bovine), 'aquisicao_bovino',
          financeCtx(state, pid, { bovineId: bovine.id }, !!opts.finance.settleNow))
        if (sync.errors.length) return sync.errors
        set({ bovines, financialEntries: sync.entries })
        return []
      },

      updateBovine: (id, updates, opts) => {
        const state = get()
        const bovines = state.bovines.map((b) => (b.id === id ? { ...b, ...updates } : b))
        if (!opts?.finance) { set({ bovines }); return [] }
        const next = bovines.find((b) => b.id === id)
        if (!next) return ['Bovino não encontrado.']
        const pid = next.propertyId ?? state.activePropertyId ?? ''
        const sync = syncLinkedEntry(state.financialEntries, acquisitionTarget(next), 'aquisicao_bovino',
          financeCtx(state, pid, { bovineId: id }, !!opts.finance.settleNow))
        if (sync.errors.length) return sync.errors
        set({ bovines, financialEntries: sync.entries })
        return []
      },

      registerDeath: (id, input) => {
        const state = get()
        const bovine = state.bovines.find((b) => b.id === id)
        if (!bovine) return ['Bovino não encontrado.']
        const lastWeighing = state.weighings
          .filter((w) => w.bovineId === id && w.active !== false)
          .reduce<string | undefined>((max, w) => (!max || w.date > max ? w.date : max), undefined)
        const errors = deathBlockers(bovine, input.date, businessDate(), lastWeighing)
        if (errors.length) return errors
        const now = businessNow()
        set({
          bovines: state.bovines.map((b) => (b.id === id ? {
            ...b, status: 'obito', exitDate: input.date, herdId: undefined,
            notes: deathNote(b.notes, input.date, input.cause), updatedAt: now,
          } : b)),
          memberships: state.memberships.map((m) => (m.bovineId === id && isOpenInterval(m)
            ? { ...m, endDate: input.date, updatedAt: now }
            : m)),
        })
        return []
      },

      undoDeath: (id) => {
        const state = get()
        const bovine = state.bovines.find((b) => b.id === id)
        if (!bovine) return ['Bovino não encontrado.']
        if (bovine.status !== 'obito') return ['O bovino não tem óbito registrado.']
        const now = businessNow()
        const record = `Óbito desfeito em ${formatDate(businessDate())}`
        set({
          bovines: state.bovines.map((b) => (b.id === id ? {
            ...b, status: 'ativo', exitDate: undefined,
            notes: [b.notes, record].filter(Boolean).join(' · ').slice(-255), updatedAt: now,
          } : b)),
        })
        return []
      },

      // Lotação: encerra só a alocação aberta do rebanho (as já encerradas
      // guardam a própria data de fim) e abre a nova.
      allocateHerd: (allocation) =>
        set((state) => ({
          allocations: [
            ...state.allocations.map((a) =>
              a.herdId === allocation.herdId && isOpenInterval(a)
                ? { ...a, endDate: allocation.startDate, updatedAt: allocation.createdAt ?? a.updatedAt }
                : a,
            ),
            allocation,
          ],
        })),

      deallocateHerd: (herdId) =>
        set((state) => ({
          allocations: state.allocations.map((a) =>
            a.herdId === herdId && isOpenInterval(a)
              ? { ...a, endDate: todayISO(), updatedAt: new Date().toISOString() }
              : a,
          ),
        })),

      // Abastecimento (RF30): registra o abastecimento, fecha o anterior com o
      // que restava (estimado pelo consumo), renova o cache do cocho e debita
      // do estoque de alimento só o que foi de fato colocado.
      refillFeedTrough: (input) =>
        set((state) => {
          const trough = state.feedTroughs.find((t) => t.id === input.troughId)
          if (!trough) return state
          const now = new Date().toISOString()
          const { previousRemainingKg, addedKg } = planRefill(trough, input.totalKg, input.date)
          const consumptionRate = input.consumptionRate ?? trough.consumptionRate
          const refill: FeedTroughRefill = {
            id: crypto.randomUUID(),
            troughId: trough.id,
            feedId: input.feedId,
            date: input.date,
            initialKg: input.totalKg,
            remainingKg: input.totalKg,
            consumptionRate,
            depleted: false,
            addedKg,
            active: true,
            createdAt: now,
            updatedAt: now,
          }
          // Fecha só o abastecimento mais recente do cocho, com o que restava.
          // O restante nunca passa do total daquele abastecimento (regra do DDL),
          // mesmo que o nível tenha sido ajustado para cima no cadastro.
          const previous = state.feedTroughRefills
            .filter((r) => r.troughId === trough.id && r.active !== false && r.date <= input.date)
            .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0]
          const closedRemaining = previous ? Math.min(previousRemainingKg, previous.initialKg) : 0
          return {
            feedTroughRefills: [
              ...state.feedTroughRefills.map((r) =>
                r.id === previous?.id
                  ? { ...r, remainingKg: closedRemaining, depleted: closedRemaining === 0, updatedAt: now }
                  : r,
              ),
              refill,
            ],
            feedTroughs: state.feedTroughs.map((t) =>
              t.id === trough.id
                ? {
                    ...t,
                    currentAmount: input.totalKg,
                    lastRefillDate: input.date,
                    currentFeedId: input.feedId,
                    consumptionRate,
                    updatedAt: now,
                  }
                : t,
            ),
            feedStocks: state.activePropertyId && addedKg > 0
              ? moveFeedStock(state.feedStocks, input.feedId, troughPropertyId(state, trough.id) ?? state.activePropertyId, -addedKg)
              : state.feedStocks,
          }
        }),

      // Aplicação de medicamento (RF29): registra e debita o estoque.
      applyMedication: (input) =>
        set((state) => {
          const med = state.medications.find((m) => m.id === input.medicationId)
          const application = withApplicationDefaults(input, med, state.currentUserId)
          return {
            medicationApplications: [...state.medicationApplications, application],
            medicationStocks: med?.propertyId
              ? moveMedicationStock(state.medicationStocks, application.medicationId, med.propertyId, -application.dose, application.doseUnit)
              : state.medicationStocks,
          }
        }),

      // Execução de evento sanitário (RF32): marca executado e, quando há
      // medicamento e bovino alvo, gera a aplicação (debitando o estoque).
      executeSanitaryEvent: (eventId, input) =>
        set((state) => {
          const today = todayISO()
          let medicationApplications = state.medicationApplications
          let medicationStocks = state.medicationStocks
          if (input) {
            const med = state.medications.find((m) => m.id === input.medicationId)
            const application = withApplicationDefaults(input, med, state.currentUserId)
            medicationApplications = [...medicationApplications, application]
            if (med?.propertyId) {
              medicationStocks = moveMedicationStock(medicationStocks, application.medicationId, med.propertyId, -application.dose, application.doseUnit)
            }
          }
          return {
            medicationApplications,
            medicationStocks,
            sanitaryEvents: state.sanitaryEvents.map((e) =>
              e.id === eventId
                ? { ...e, status: 'executado' as const, executionDate: today, applicationId: input?.id ?? e.applicationId }
                : e,
            ),
          }
        }),

      updateDivision: (id, updates) =>
        set((state) => ({
          divisions: state.divisions.map((d) =>
            d.id === id ? { ...d, ...updates } : d,
          ),
        })),

      // Criar uma propriedade dá ao criador o vínculo de dono e nível produtor
      // (escopo §6.1); a nova propriedade passa a ser a ativa.
      addProperty: (farm) =>
        set((state) => {
          const userProperties = state.currentUserId
            ? [
                ...state.userProperties,
                {
                  id: crypto.randomUUID(),
                  userId: state.currentUserId,
                  propertyId: farm.id,
                  accessLevel: 'produtor' as const,
                  active: true,
                },
              ]
            : state.userProperties
          // A primeira propriedade vira também a propriedade padrão (RF07).
          const userConfig = state.userConfig && !state.userConfig.defaultPropertyId
            ? { ...state.userConfig, defaultPropertyId: farm.id }
            : state.userConfig
          return {
            farms: [...state.farms, farm],
            userProperties,
            userConfig,
            farm,
            activePropertyId: farm.id,
          }
        }),

      updateHerd: (id, updates) =>
        set((state) => ({
          herds: state.herds.map((h) => (h.id === id ? { ...h, ...updates } : h)),
        })),

      updateProperty: (id, updates) =>
        set((state) => ({
          farms: state.farms.map((f) => (f.id === id ? { ...f, ...updates } : f)),
          farm: state.farm?.id === id ? { ...state.farm, ...updates } : state.farm,
        })),

      addHerd: (herd) =>
        set((state) => ({ herds: [...state.herds, herd] })),

      addDivision: (division) =>
        set((state) => ({ divisions: [...state.divisions, division] })),

      // Uma forragem ativa por divisão: desativa as anteriores e atualiza os
      // campos de conveniência da divisão (usados pelo mapa ilustrado).
      addForagePlanting: (planting) =>
        set((state) => ({
          foragePlantings: [
            ...state.foragePlantings.map((p) =>
              p.divisionId === planting.divisionId && p.active !== false
                ? { ...p, active: false }
                : p,
            ),
            planting,
          ],
          divisions: state.divisions.map((d) =>
            d.id === planting.divisionId
              ? { ...d, forageId: planting.speciesId ?? d.forageId, forageStartDate: planting.plantingDate ?? d.forageStartDate }
              : d,
          ),
        })),

      addSeason: (season) =>
        set((state) => ({ seasons: [...state.seasons, season] })),

      updateSeason: (id, updates) =>
        set((state) => ({
          seasons: state.seasons.map((s) => (s.id === id ? { ...s, ...updates } : s)),
        })),

      addFeedTrough: (trough) =>
        set((state) => ({ feedTroughs: [...state.feedTroughs, trough] })),

      updateFeedTrough: (id, updates) =>
        set((state) => ({
          feedTroughs: state.feedTroughs.map((t) => (t.id === id ? { ...t, ...updates } : t)),
        })),

      addMedication: (medication) =>
        set((state) => ({ medications: [...state.medications, medication] })),

      updateMedication: (id, updates) =>
        set((state) => ({
          medications: state.medications.map((m) => (m.id === id ? { ...m, ...updates } : m)),
        })),

      addFeed: (feed) =>
        set((state) => ({ feeds: [...state.feeds, feed] })),

      updateFeed: (id, updates) =>
        set((state) => ({
          feeds: state.feeds.map((f) => (f.id === id ? { ...f, ...updates } : f)),
        })),

      addExpenseCategory: (category) =>
        set((state) => ({ expenseCategories: [...state.expenseCategories, category] })),

      updateExpenseCategory: (id, updates) =>
        set((state) => ({
          expenseCategories: state.expenseCategories.map((c) => (c.id === id ? { ...c, ...updates } : c)),
        })),

      updateForagePlanting: (id, updates) =>
        set((state) => ({
          foragePlantings: state.foragePlantings.map((p) => (p.id === id ? { ...p, ...updates } : p)),
        })),

      addSanitaryEvent: (event) =>
        set((state) => ({ sanitaryEvents: [...state.sanitaryEvents, event] })),

      updateSanitaryEvent: (id, updates) =>
        set((state) => ({
          sanitaryEvents: state.sanitaryEvents.map((e) => (e.id === id ? { ...e, ...updates } : e)),
        })),

      addTask: (task) =>
        set((state) => ({ tasks: [...state.tasks, task] })),

      updateTask: (id, updates) =>
        set((state) => ({
          tasks: state.tasks.map((t) => (t.id === id ? { ...t, ...updates } : t)),
        })),

      // ── Operações (Slice 1) ──

      // Estoque é único por (propriedade, medicamento): entrada soma à quantidade.
      addMedicationStock: (entry) =>
        set((state) => {
          const existing = state.medicationStocks.find(
            (s) => s.propertyId === entry.propertyId && s.medicationId === entry.medicationId && s.active !== false,
          )
          if (existing) {
            return {
              medicationStocks: state.medicationStocks.map((s) =>
                s.id === existing.id
                  ? {
                      ...s, quantity: s.quantity + entry.quantity, unit: entry.unit, minimumStock: entry.minimumStock, entryDate: entry.entryDate,
                      // Lote e validade: o estoque é único, então vale o da entrada mais recente, se informado.
                      batchNumber: entry.batchNumber ?? s.batchNumber, expiryDate: entry.expiryDate ?? s.expiryDate,
                      updatedAt: entry.updatedAt,
                    }
                  : s,
              ),
            }
          }
          return { medicationStocks: [...state.medicationStocks, entry] }
        }),

      // Estoque é único por (propriedade, alimento): entrada soma à quantidade.
      addFeedStock: (entry) =>
        set((state) => {
          const existing = state.feedStocks.find(
            (s) => s.propertyId === entry.propertyId && s.feedId === entry.feedId && s.active !== false,
          )
          if (existing) {
            return {
              feedStocks: state.feedStocks.map((s) =>
                s.id === existing.id
                  ? {
                      ...s, quantity: s.quantity + entry.quantity, unit: entry.unit, minimumStock: entry.minimumStock, entryDate: entry.entryDate,
                      expiryDate: entry.expiryDate ?? s.expiryDate,
                      updatedAt: entry.updatedAt,
                    }
                  : s,
              ),
            }
          }
          return { feedStocks: [...state.feedStocks, entry] }
        }),

      // Pesagem: registra o histórico e atualiza o cache de peso do bovino
      // quando a pesagem é a mais recente (escopo §8.13).
      addWeighing: (weighing) =>
        set((state) => ({
          weighings: [...state.weighings, weighing],
          bovines: state.bovines.map((b) =>
            b.id === weighing.bovineId && (!b.lastWeighDate || weighing.date >= b.lastWeighDate)
              ? { ...b, currentWeight: weighing.weightKg, lastWeighDate: weighing.date, updatedAt: weighing.createdAt ?? b.updatedAt }
              : b,
          ),
        })),

      // Passagem por temporada: fonte primária do GMD (nível de lote).
      addSeasonPassage: (passage) =>
        set((state) => ({ seasonPassages: [...state.seasonPassages, passage] })),

      // ── Operações (Slice 3) ──

      // Pertencimento (RF27): encerra o vínculo ativo do bovino e abre um novo
      // no rebanho destino (ou apenas o retira, quando herdId é null).
      // Mantém `bovino.herdId` como cache do rebanho atual.
      setBovineMembership: (bovineId, herdId, opts) =>
        set((state) => {
          const now = new Date().toISOString()
          const closed = state.memberships.map((m) =>
            m.bovineId === bovineId && !m.endDate && m.active !== false
              ? { ...m, endDate: opts.startDate, updatedAt: now }
              : m,
          )
          const memberships = herdId
            ? [
                ...closed,
                {
                  id: crypto.randomUUID(),
                  bovineId,
                  herdId,
                  startDate: opts.startDate,
                  entryWeightKg: opts.entryWeightKg,
                  active: true,
                  createdAt: now,
                  updatedAt: now,
                },
              ]
            : closed
          return {
            memberships,
            bovines: state.bovines.map((b) =>
              b.id === bovineId ? { ...b, herdId: herdId ?? undefined, updatedAt: now } : b,
            ),
          }
        }),

      // Transferência de bovino entre propriedades (RF33): registra o histórico,
      // muda a propriedade do bovino e encerra o pertencimento ativo na origem.
      transferBovine: (transfer) =>
        set((state) => {
          const now = new Date().toISOString()
          return {
            bovineTransfers: [...state.bovineTransfers, transfer],
            bovines: state.bovines.map((b) =>
              b.id === transfer.bovineId
                ? { ...b, propertyId: transfer.destinationPropertyId, herdId: undefined, updatedAt: now }
                : b,
            ),
            memberships: state.memberships.map((m) =>
              m.bovineId === transfer.bovineId && !m.endDate && m.active !== false
                ? { ...m, endDate: transfer.date, updatedAt: now }
                : m,
            ),
          }
        }),

      // ── Correção e remoção de registros de operação (Etapa 4) ──
      // Regras em src/domain (weighing, stock, refill, intervals, transfer) e
      // no relatório da Etapa 4. A remoção é lógica e desfaz os efeitos.

      // Pesagem: o cache de peso do bovino é refeito pela pesagem mais recente.
      updateWeighing: (id, changes) =>
        set((state) => {
          const now = new Date().toISOString()
          const weighings = state.weighings.map((w) => (w.id === id ? { ...w, ...changes, updatedAt: now } : w))
          const bovineId = state.weighings.find((w) => w.id === id)?.bovineId
          return { weighings, bovines: refreshWeightCache(state.bovines, weighings, bovineId, now) }
        }),

      removeWeighing: (id) =>
        set((state) => {
          const now = new Date().toISOString()
          const weighings = markRemoved(state.weighings, id, now)
          const bovineId = state.weighings.find((w) => w.id === id)?.bovineId
          return { weighings, bovines: refreshWeightCache(state.bovines, weighings, bovineId, now) }
        }),

      // Aplicação: o estoque recebe a dose antiga de volta e perde a nova; o fim
      // da carência é recalculado pela data e pelo medicamento.
      updateMedicationApplication: (id, changes) =>
        set((state) => {
          const before = state.medicationApplications.find((a) => a.id === id)
          if (!before) return state
          const now = new Date().toISOString()
          const merged = { ...before, ...changes, updatedAt: now }
          const med = state.medications.find((m) => m.id === merged.medicationId)
          const after = { ...merged, withdrawalEndDate: withdrawalEndDate(merged.appliedAt, med?.withdrawalDays) }
          return {
            medicationApplications: state.medicationApplications.map((a) => (a.id === id ? after : a)),
            medicationStocks: applyApplicationMoves(state, applicationStockMoves(before, after)),
          }
        }),

      // Remover a aplicação devolve a dose ao estoque e, se ela veio da execução
      // de um evento sanitário, o evento volta a pendente.
      removeMedicationApplication: (id) =>
        set((state) => {
          const before = state.medicationApplications.find((a) => a.id === id)
          if (!before || before.active === false) return state
          const now = new Date().toISOString()
          return {
            medicationApplications: markRemoved(state.medicationApplications, id, now),
            medicationStocks: applyApplicationMoves(state, applicationStockMoves(before, undefined)),
            sanitaryEvents: state.sanitaryEvents.map((e) =>
              e.applicationId === id && e.status === 'executado'
                ? { ...e, status: 'pendente' as const, executionDate: undefined, applicationId: undefined, updatedAt: now }
                : e,
            ),
          }
        }),

      updateFeedTroughRefill: (id, change) => {
        const state = get()
        const refill = state.feedTroughRefills.find((r) => r.id === id)
        const trough = refill ? state.feedTroughs.find((t) => t.id === refill.troughId) : undefined
        if (!refill || !trough) return ['Abastecimento não encontrado.']
        const fx = editRefillEffects(state.feedTroughRefills, refill, change, trough)
        if (fx.errors.length > 0) return fx.errors
        set(applyRefillEffects(state, trough.id, fx, new Date().toISOString()))
        return []
      },

      removeFeedTroughRefill: (id) => {
        const state = get()
        const refill = state.feedTroughRefills.find((r) => r.id === id)
        const trough = refill ? state.feedTroughs.find((t) => t.id === refill.troughId) : undefined
        if (!refill || !trough || refill.active === false) return
        const now = new Date().toISOString()
        const fx = removeRefillEffects(state.feedTroughRefills, refill, trough)
        const next = applyRefillEffects(state, trough.id, fx, now)
        set({ ...next, feedTroughRefills: markRemoved(next.feedTroughRefills, id, now) })
      },

      updateAllocation: (id, changes) => {
        const state = get()
        const alloc = state.allocations.find((a) => a.id === id)
        if (!alloc) return ['Lotação não encontrada.']
        const siblings = state.allocations.filter((a) => a.herdId === alloc.herdId)
        const fx = editIntervalEffects(siblings, alloc, { startDate: changes.startDate, endDate: changes.endDate })
        if (fx.errors.length > 0) return fx.errors
        const now = new Date().toISOString()
        set({
          allocations: applyIntervalPatches(state.allocations, fx.patches, now).map((a) =>
            a.id === id ? { ...a, divisionId: changes.divisionId ?? a.divisionId, headCount: changes.headCount } : a,
          ),
        })
        return []
      },

      removeAllocation: (id) =>
        set((state) => {
          const alloc = state.allocations.find((a) => a.id === id)
          if (!alloc || alloc.active === false) return state
          const now = new Date().toISOString()
          const patches = removeIntervalEffects(state.allocations.filter((a) => a.herdId === alloc.herdId), alloc)
          return { allocations: applyIntervalPatches(markRemoved(state.allocations, id, now), patches, now) }
        }),

      updateMembership: (id, changes) => {
        const state = get()
        const membership = state.memberships.find((m) => m.id === id)
        if (!membership) return ['Pertencimento não encontrado.']
        const siblings = state.memberships.filter((m) => m.bovineId === membership.bovineId)
        const fx = editIntervalEffects(siblings, membership, { startDate: changes.startDate, endDate: changes.endDate })
        if (fx.errors.length > 0) return fx.errors
        const now = new Date().toISOString()
        const memberships = applyIntervalPatches(state.memberships, fx.patches, now).map((m) =>
          m.id === id ? { ...m, entryWeightKg: changes.entryWeightKg } : m,
        )
        set({ memberships, bovines: refreshHerdCache(state.bovines, memberships, membership.bovineId, now) })
        return []
      },

      // Remover um pertencimento reabre o anterior que ele encerrou (o bovino
      // volta ao rebanho anterior) ou deixa o bovino sem rebanho.
      removeMembership: (id) =>
        set((state) => {
          const membership = state.memberships.find((m) => m.id === id)
          if (!membership || membership.active === false) return state
          const now = new Date().toISOString()
          const patches = removeIntervalEffects(state.memberships.filter((m) => m.bovineId === membership.bovineId), membership)
          const memberships = applyIntervalPatches(markRemoved(state.memberships, id, now), patches, now)
          return { memberships, bovines: refreshHerdCache(state.bovines, memberships, membership.bovineId, now) }
        }),

      updateSeasonPassage: (id, changes) => {
        const gmd = passageGMD(changes.initialWeight, changes.finalWeight, changes.days)
        if (gmd === null) return ['Informe pesos e dias válidos para calcular o GMD.']
        if (changes.finalWeight < changes.initialWeight) return ['O peso final deve ser maior ou igual ao inicial.']
        set((state) => ({
          seasonPassages: state.seasonPassages.map((p) =>
            p.id === id ? { ...p, ...changes, gmd, updatedAt: new Date().toISOString() } : p,
          ),
        }))
        return []
      },

      removeSeasonPassage: (id) =>
        set((state) => ({ seasonPassages: markRemoved(state.seasonPassages, id, new Date().toISOString()) })),

      updateBovineTransfer: (id, changes) => {
        const state = get()
        const transfer = state.bovineTransfers.find((t) => t.id === id)
        if (!transfer) return ['Transferência não encontrada.']
        const bovine = state.bovines.find((b) => b.id === transfer.bovineId)
        const fx = editTransferDateEffects(transfer, changes.date, state.bovineTransfers, bovine, state.memberships, state.herds)
        if (fx.errors.length > 0) return fx.errors
        const now = new Date().toISOString()
        set({
          bovineTransfers: state.bovineTransfers.map((t) =>
            t.id === id ? { ...t, date: changes.date, reason: changes.reason, updatedAt: now } : t,
          ),
          memberships: applyIntervalPatches(state.memberships, fx.memberships, now),
        })
        return []
      },

      // Desfazer a transferência: o bovino volta à origem e ao rebanho de lá.
      removeBovineTransfer: (id) => {
        const state = get()
        const transfer = state.bovineTransfers.find((t) => t.id === id)
        if (!transfer || transfer.active === false) return ['Transferência não encontrada.']
        const bovine = state.bovines.find((b) => b.id === transfer.bovineId)
        const fx = reverseTransferEffects(transfer, state.bovineTransfers, bovine, state.memberships, state.herds)
        if (fx.errors.length > 0 || !fx.bovine) return fx.errors
        const now = new Date().toISOString()
        const back = fx.bovine
        set({
          bovineTransfers: markRemoved(state.bovineTransfers, id, now),
          memberships: applyIntervalPatches(state.memberships, fx.memberships, now),
          bovines: state.bovines.map((b) =>
            b.id === transfer.bovineId ? { ...b, propertyId: back.propertyId, herdId: back.herdId, updatedAt: now } : b,
          ),
        })
        return []
      },

      // Estoque: correção do saldo (inventário), do mínimo, do lote e da validade.
      updateMedicationStock: (id, changes) =>
        set((state) => ({
          medicationStocks: state.medicationStocks.map((s) =>
            s.id === id ? { ...s, ...changes, updatedAt: new Date().toISOString() } : s,
          ),
        })),

      removeMedicationStock: (id) =>
        set((state) => ({ medicationStocks: markRemoved(state.medicationStocks, id, new Date().toISOString()) })),

      updateFeedStock: (id, changes) =>
        set((state) => ({
          feedStocks: state.feedStocks.map((s) => (s.id === id ? { ...s, ...changes, updatedAt: new Date().toISOString() } : s)),
        })),

      removeFeedStock: (id) =>
        set((state) => ({ feedStocks: markRemoved(state.feedStocks, id, new Date().toISOString()) })),

      // ── Financeiro ──

      // ── Notificações (RF67) ──

      // Materializa as condições vigentes em notificações (sem duplicar enquanto
      // a condição persiste), resolve as que deixaram de valer e garante o
      // estado de leitura por usuário (notificacao_usuario) para o usuário atual.
      reconcileNotifications: () =>
        set((state) => {
          const now = new Date().toISOString()
          const conditions = deriveConditions(state)
          const condKey = (c: { type: string; referenceId?: string }) => `${c.type}:${c.referenceId ?? ''}`
          const condByProp = new Map<string, Set<string>>()
          conditions.forEach((c) => {
            if (!condByProp.has(c.propertyId)) condByProp.set(c.propertyId, new Set())
            condByProp.get(c.propertyId)!.add(condKey(c))
          })

          // Resolve notificações cuja condição não vale mais (apenas das
          // propriedades reconciliadas nesta passada, isto é, as com condições
          // derivadas + a propriedade ativa).
          const reconciledProps = new Set<string>([
            ...(state.activePropertyId ? [state.activePropertyId] : []),
            ...condByProp.keys(),
          ])
          let notifications = state.notifications.map((n) => {
            if (n.resolved || !reconciledProps.has(n.propertyId)) return n
            const active = condByProp.get(n.propertyId)
            if (!active || !active.has(condKey(n))) {
              return { ...n, resolved: true, resolutionDate: now, updatedAt: now }
            }
            return n
          })

          // Cria notificação para cada condição ainda sem uma ativa.
          const existingActive = new Set(
            notifications.filter((n) => !n.resolved).map((n) => `${n.propertyId}|${condKey(n)}`),
          )
          conditions.forEach((c) => {
            const k = `${c.propertyId}|${condKey(c)}`
            if (!existingActive.has(k)) {
              existingActive.add(k)
              notifications = [
                ...notifications,
                {
                  id: crypto.randomUUID(),
                  propertyId: c.propertyId,
                  type: c.type,
                  title: c.title,
                  message: c.message,
                  severity: c.severity,
                  referenceType: c.referenceType,
                  referenceId: c.referenceId,
                  resolved: false,
                  active: true,
                  createdAt: now,
                  updatedAt: now,
                },
              ]
            }
          })

          // Garante notificacao_usuario para o usuário atual.
          let notificationUsers = state.notificationUsers
          if (state.currentUserId) {
            const have = new Set(
              notificationUsers.filter((nu) => nu.userId === state.currentUserId).map((nu) => nu.notificationId),
            )
            const toAdd = notifications
              .filter((n) => !n.resolved && !have.has(n.id))
              .map((n) => ({
                id: crypto.randomUUID(),
                notificationId: n.id,
                userId: state.currentUserId as string,
                read: false,
                dismissed: false,
                active: true,
                createdAt: now,
                updatedAt: now,
              }))
            if (toAdd.length > 0) notificationUsers = [...notificationUsers, ...toAdd]
          }

          return { notifications, notificationUsers }
        }),

      markNotificationRead: (notificationId) =>
        set((state) => {
          const now = new Date().toISOString()
          const exists = state.notificationUsers.some(
            (nu) => nu.notificationId === notificationId && nu.userId === state.currentUserId,
          )
          if (exists) {
            return {
              notificationUsers: state.notificationUsers.map((nu) =>
                nu.notificationId === notificationId && nu.userId === state.currentUserId
                  ? { ...nu, read: true, readDate: now, updatedAt: now }
                  : nu,
              ),
            }
          }
          if (!state.currentUserId) return state
          return {
            notificationUsers: [
              ...state.notificationUsers,
              { id: crypto.randomUUID(), notificationId, userId: state.currentUserId, read: true, readDate: now, dismissed: false, active: true, createdAt: now, updatedAt: now },
            ],
          }
        }),

      markNotificationDismissed: (notificationId) =>
        set((state) => ({
          notificationUsers: state.notificationUsers.map((nu) =>
            nu.notificationId === notificationId && nu.userId === state.currentUserId
              ? { ...nu, dismissed: true, read: true, updatedAt: new Date().toISOString() }
              : nu,
          ),
        })),

      markAllNotificationsRead: () =>
        set((state) => {
          const now = new Date().toISOString()
          const propertyId = state.activePropertyId
          const ids = new Set(
            state.notifications.filter((n) => !n.resolved && n.propertyId === propertyId).map((n) => n.id),
          )
          return {
            notificationUsers: state.notificationUsers.map((nu) =>
              ids.has(nu.notificationId) && nu.userId === state.currentUserId && !nu.read
                ? { ...nu, read: true, readDate: now, updatedAt: now }
                : nu,
            ),
          }
        }),

      // Despesa (RF39): gera e mantém o lançamento de saída. Remover (active:
      // false) cancela o pendente ou estorna o pago; restaurar lança de novo.
      addExpense: (expense, opts) => {
        const state = get()
        const e = { ...expense, userId: expense.userId ?? state.currentUserId ?? undefined }
        const sync = syncLinkedEntry(state.financialEntries, expenseTarget(e), 'despesa',
          financeCtx(state, e.propertyId, { expenseId: e.id }, !!opts?.settleNow))
        if (sync.errors.length) return sync.errors
        set({ expenses: [...state.expenses, e], financialEntries: sync.entries })
        return []
      },

      addClient: (client) =>
        set((state) => ({ clients: [...state.clients, client] })),

      updateClient: (id, updates) =>
        set((state) => ({
          clients: state.clients.map((c) => (c.id === id ? { ...c, ...updates } : c)),
        })),

      updateExpense: (id, updates, opts) => {
        const state = get()
        const current = state.expenses.find((e) => e.id === id)
        if (!current) return ['Despesa não encontrada.']
        const next = { ...current, ...updates }
        const sync = syncLinkedEntry(state.financialEntries, expenseTarget(next), 'despesa',
          financeCtx(state, next.propertyId, { expenseId: id }, !!opts?.settleNow))
        if (sync.errors.length) return sync.errors
        set({ expenses: state.expenses.map((e) => (e.id === id ? next : e)), financialEntries: sync.entries })
        return []
      },

      // Lote comercial (RF40): cria o lote e os vínculos N:N com os bovinos.
      addSaleLot: (lot, bovineIds) =>
        set((state) => ({
          saleLots: [...state.saleLots, lot],
          saleLotBovines: [
            ...state.saleLotBovines,
            ...bovineIds.map((bovineId) => ({
              id: crypto.randomUUID(),
              saleLotId: lot.id,
              bovineId,
              active: true,
              createdAt: lot.createdAt ?? new Date().toISOString(),
              updatedAt: lot.updatedAt ?? new Date().toISOString(),
            })),
          ],
        })),

      updateSaleLot: (id, updates) =>
        set((state) => ({
          saleLots: state.saleLots.map((l) => (l.id === id ? { ...l, ...updates } : l)),
        })),

      // Venda (RF41). O rascunho guarda cliente, itens e pagamento, com código
      // provisório; os itens do rascunho são substituídos a cada gravação (não
      // tiveram efeito). Totais e validação vêm de src/domain/sale.ts.
      saveSaleDraft: (input) => {
        const state = get()
        const existing = input.id ? state.sales.find((v) => v.id === input.id) : undefined
        if (input.id && !existing) return { ok: false, errors: ['Venda não encontrada.'] }
        if (existing && (existing.status !== 'rascunho' || existing.active === false)) {
          return { ok: false, errors: ['Só vendas em rascunho podem ser editadas.'] }
        }
        const errors: string[] = []
        if (!input.clientId) errors.push('Selecione o cliente.')
        if (!input.date) errors.push('Informe a data da venda.')
        if (errors.length) return { ok: false, errors }

        const now = businessNow()
        const id = existing?.id ?? crypto.randomUUID()
        const totals = computeSaleTotals(input.items, input.pricePerArroba ?? 0)
        const sale: Sale = {
          id,
          propertyId: existing?.propertyId ?? state.activePropertyId ?? '',
          clientId: input.clientId,
          userId: existing?.userId ?? state.currentUserId ?? '',
          saleLotId: input.saleLotId,
          code: existing?.code ?? draftSaleCode(id),
          status: 'rascunho',
          date: input.date,
          gtaNumber: input.gtaNumber,
          totalWeightKg: totals.totalWeightKg,
          totalArrobas: totals.totalArrobas,
          pricePerArroba: input.pricePerArroba,
          totalValue: totals.totalValue,
          paymentMethod: input.paymentMethod,
          dueDate: input.dueDate,
          notes: input.notes,
          active: true,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        }
        const items: SaleItem[] = totals.items.map((item) => ({
          id: crypto.randomUUID(), saleId: id, bovineId: item.bovineId, weightKg: item.weightKg,
          arrobas: item.arrobas, itemValue: item.itemValue, active: true, createdAt: now, updatedAt: now,
        }))
        set({
          sales: existing ? state.sales.map((v) => (v.id === id ? sale : v)) : [...state.sales, sale],
          saleItems: [...state.saleItems.filter((i) => i.saleId !== id), ...items],
        })
        return { ok: true, sale }
      },

      removeSaleDraft: (id) => {
        const state = get()
        const sale = state.sales.find((v) => v.id === id)
        if (!sale) return ['Venda não encontrada.']
        if (sale.status !== 'rascunho') return ['Venda confirmada não pode ser removida; cancele-a com motivo.']
        const now = businessNow()
        set({ sales: state.sales.map((v) => (v.id === id ? { ...v, active: false, updatedAt: now } : v)) })
        return []
      },

      // Confirmar: código VND, bovinos vendidos, pertencimentos encerrados, lote
      // vendido e lançamento de entrada (liquidado se à vista com caixa aberto).
      confirmSale: (id, opts) => {
        const state = get()
        const sale = state.sales.find((v) => v.id === id && v.active !== false)
        if (!sale) return { ok: false, errors: ['Venda não encontrada.'] }
        if (sale.status !== 'rascunho') return { ok: false, errors: ['A venda já foi confirmada ou cancelada.'] }
        const draftItems = state.saleItems.filter((i) => i.saleId === id && i.active !== false)
        const errors = validateSaleConfirmation(
          { clientId: sale.clientId, date: sale.date, pricePerArroba: sale.pricePerArroba ?? 0, items: draftItems },
          state.bovines,
        )
        if (sale.dueDate && sale.dueDate < sale.date) errors.push('O vencimento não pode ser antes da data da venda.')
        if (errors.length) return { ok: false, errors }

        const now = businessNow()
        const totals = computeSaleTotals(draftItems, sale.pricePerArroba!)
        const code = nextDocumentCode(
          'VND', Number(sale.date.slice(0, 4)),
          state.sales.filter((v) => v.propertyId === sale.propertyId).map((v) => v.code),
        )
        const confirmed: Sale = {
          ...sale, code, status: 'confirmada',
          totalWeightKg: totals.totalWeightKg, totalArrobas: totals.totalArrobas, totalValue: totals.totalValue,
          updatedAt: now,
        }
        const priced = new Map(totals.items.map((i) => [i.bovineId, i]))
        const effects = confirmSaleEffects(confirmed, draftItems, state.memberships)
        const client = state.clients.find((c) => c.id === sale.clientId)
        const ctx = financeCtx(state, sale.propertyId, { }, !!opts.settleNow)
        const entry = saleEntry(confirmed, client?.name, ctx.open, !!opts.settleNow, ctx)
        set({
          ...applySaleEffects(state, effects, now),
          sales: state.sales.map((v) => (v.id === id ? confirmed : v)),
          saleItems: state.saleItems.map((i) => {
            const p = i.saleId === id ? priced.get(i.bovineId) : undefined
            return p ? { ...i, arrobas: p.arrobas, itemValue: p.itemValue, updatedAt: now } : i
          }),
          financialEntries: [...state.financialEntries, entry],
        })
        return { ok: true, sale: confirmed }
      },

      // Cancelar venda confirmada: motivo obrigatório; bovinos voltam a ativos
      // (sem reabrir pertencimento); lançamento cancelado ou estornado.
      cancelSale: (id, reason) => {
        const state = get()
        const sale = state.sales.find((v) => v.id === id && v.active !== false)
        if (!sale) return ['Venda não encontrada.']
        if (sale.status !== 'confirmada') return ['Só vendas confirmadas podem ser canceladas.']
        if (!reason.trim()) return ['Informe o motivo do cancelamento.']
        const ctx = financeCtx(state, sale.propertyId, {}, false)
        const entry = state.financialEntries.find((e) => e.saleId === id && e.origin === 'venda' && e.active !== false && e.status !== 'cancelado')
        const fx = undoEntryEffects(entry, state.financialEntries, ctx.open, ctx)
        if (fx.errors.length) return fx.errors
        const items = state.saleItems.filter((i) => i.saleId === id && i.active !== false)
        const effects = cancelSaleEffects(sale, items)
        set({
          ...applySaleEffects(state, effects, ctx.now),
          sales: state.sales.map((v) => (v.id === id
            ? { ...v, status: 'cancelada', cancelledAt: ctx.now, cancellationReason: reason.trim().slice(0, 255), updatedAt: ctx.now }
            : v)),
          financialEntries: applyUndo(state.financialEntries, fx, ctx.now),
        })
        return []
      },

      // ── Caixa (RF79) ──
      openCashRegister: ({ openingBalance, notes }) => {
        const state = get()
        const pid = state.activePropertyId
        if (!pid) return { ok: false, errors: ['Nenhuma propriedade ativa.'] }
        const errors = openCashBlockers(state.cashRegisters, pid)
        if (!(openingBalance >= 0)) errors.push('O saldo inicial não pode ser negativo.')
        if (errors.length) return { ok: false, errors }
        const now = businessNow()
        const register: CashRegister = {
          id: crypto.randomUUID(),
          propertyId: pid,
          openedByUserId: state.currentUserId ?? '',
          code: nextDocumentCode('CX', Number(businessDate().slice(0, 4)),
            state.cashRegisters.filter((r) => r.propertyId === pid).map((r) => r.code)),
          status: 'aberto',
          openedAt: now,
          openingBalance: round2(openingBalance),
          notes: notes?.trim() || undefined,
          active: true,
          createdAt: now,
          updatedAt: now,
        }
        set({ cashRegisters: [...state.cashRegisters, register] })
        return { ok: true, register }
      },

      closeCashRegister: (id, counted, notes) => {
        const state = get()
        const reg = state.cashRegisters.find((r) => r.id === id)
        if (!reg || reg.status !== 'aberto') return ['O caixa não está aberto.']
        if (!Number.isFinite(counted) || counted < 0) return ['Informe o saldo conferido.']
        const sum = closeSummary(reg, state.financialEntries, counted)
        const now = businessNow()
        const extra = notes?.trim()
        set({
          cashRegisters: state.cashRegisters.map((r) => (r.id === id ? {
            ...r,
            status: 'fechado',
            closedAt: now,
            closedByUserId: state.currentUserId ?? undefined,
            calculatedClosingBalance: sum.calculated,
            countedClosingBalance: sum.counted,
            difference: sum.difference,
            notes: extra ? [r.notes, extra].filter(Boolean).join(' · ').slice(-255) : r.notes,
            updatedAt: now,
          } : r)),
        })
        return []
      },

      // Reabrir: só o mais recente, com motivo; o fechamento anterior fica nas
      // observações (os campos de fechamento voltam a vazio, como num caixa aberto).
      reopenCashRegister: (id, reason) => {
        const state = get()
        const reg = state.cashRegisters.find((r) => r.id === id)
        if (!reg) return ['Caixa não encontrado.']
        const blockers = reopenBlockers(reg, state.cashRegisters)
        if (blockers.length) return blockers
        if (!reason.trim()) return ['Informe o motivo da reabertura.']
        const now = businessNow()
        const record = `Reaberto em ${formatDate(businessDate())}: ${reason.trim()} (fechado antes com conferido ${formatCurrency(reg.countedClosingBalance ?? 0)} e diferença ${formatCurrency(reg.difference ?? 0)})`
        set({
          cashRegisters: state.cashRegisters.map((r) => (r.id === id ? {
            ...r,
            status: 'aberto',
            closedAt: undefined,
            closedByUserId: undefined,
            calculatedClosingBalance: undefined,
            countedClosingBalance: undefined,
            difference: undefined,
            notes: [r.notes, record].filter(Boolean).join(' · ').slice(-255),
            updatedAt: now,
          } : r)),
        })
        return []
      },

      // ── Lançamentos (RF80) ──
      addManualEntry: (input, opts) => {
        const state = get()
        const pid = state.activePropertyId
        if (!pid) return ['Nenhuma propriedade ativa.']
        const errors = validateManualEntry(input)
        const ctx = financeCtx(state, pid, {}, !!opts.settleNow)
        if (opts.settleNow && !ctx.open) errors.push('Abra o caixa para registrar o lançamento como liquidado.')
        if (errors.length) return errors
        const settle = !!opts.settleNow
        const entry: FinancialEntry = {
          id: ctx.id,
          propertyId: pid,
          userId: ctx.userId,
          type: input.type,
          origin: 'manual',
          description: input.description.trim().slice(0, 150),
          amount: round2(input.amount),
          accrualDate: input.accrualDate,
          dueDate: settle ? undefined : (input.dueDate || input.accrualDate),
          paymentMethod: input.paymentMethod,
          status: settle ? 'liquidado' : 'pendente',
          settledAt: settle ? ctx.date : undefined,
          cashRegisterId: settle ? ctx.open!.id : undefined,
          active: true,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        }
        set({ financialEntries: [...state.financialEntries, entry] })
        return []
      },

      updateManualEntry: (id, input) => {
        const state = get()
        const entry = state.financialEntries.find((e) => e.id === id)
        if (!entry) return ['Lançamento não encontrado.']
        if (entry.origin !== 'manual') return ['Este lançamento é corrigido pela origem (venda, despesa ou bovino).']
        if (entry.status !== 'pendente') return ['Só lançamentos pendentes podem ser corrigidos; o liquidado se estorna.']
        const errors = validateManualEntry(input)
        if (errors.length) return errors
        const now = businessNow()
        set({
          financialEntries: state.financialEntries.map((e) => (e.id === id ? {
            ...e, type: input.type, description: input.description.trim().slice(0, 150), amount: round2(input.amount),
            accrualDate: input.accrualDate, dueDate: input.dueDate || input.accrualDate, paymentMethod: input.paymentMethod, updatedAt: now,
          } : e)),
        })
        return []
      },

      settleEntry: (id, input) => {
        const state = get()
        const entry = state.financialEntries.find((e) => e.id === id)
        if (!entry) return ['Lançamento não encontrado.']
        const open = openRegisterOf(state.cashRegisters, entry.propertyId)
        const errors = settleBlockers(entry, open)
        if (!input.date) errors.push('Informe a data da liquidação.')
        if (errors.length) return errors
        const now = businessNow()
        set({
          financialEntries: state.financialEntries.map((e) => (e.id === id
            ? { ...e, ...settlePatch(open!, input.date, input.paymentMethod), updatedAt: now }
            : e)),
        })
        return []
      },

      // Estorno direto só do manual: os demais se desfazem pela origem (cancelar
      // a venda, remover a despesa, tirar o valor de aquisição), que estorna junto.
      reverseEntry: (id) => {
        const state = get()
        const entry = state.financialEntries.find((e) => e.id === id)
        if (!entry) return ['Lançamento não encontrado.']
        if (entry.origin !== 'manual' && entry.origin !== 'estorno') return [ORIGIN_UNDO_HINT[entry.origin]]
        const ctx = financeCtx(state, entry.propertyId, {}, false)
        const errors = reverseBlockers(entry, state.financialEntries, ctx.open)
        if (errors.length) return errors
        set({ financialEntries: [...state.financialEntries, buildReversal(entry, ctx.open!, ctx)] })
        return []
      },

      cancelEntry: (id) => {
        const state = get()
        const entry = state.financialEntries.find((e) => e.id === id)
        if (!entry) return ['Lançamento não encontrado.']
        if (entry.origin !== 'manual') return [ORIGIN_UNDO_HINT[entry.origin]]
        if (entry.status !== 'pendente') return ['Só lançamentos pendentes podem ser cancelados; o liquidado se estorna.']
        const now = businessNow()
        set({ financialEntries: state.financialEntries.map((e) => (e.id === id ? { ...e, status: 'cancelado', updatedAt: now } : e)) })
        return []
      },

      recordDemoRun: (run) =>
        set((state) => ({
          demoRuns: state.demoRuns.some((r) => r.id === run.id)
            ? state.demoRuns.map((r) => (r.id === run.id ? run : r))
            : [...state.demoRuns, run],
        })),

      // Remove a divisão do mapa: limpa o polígono, desvincula os cochos e
      // encerra as alocações ativas — o registro da divisão permanece intacto.
      removeDivisionFromMap: (divisionId) =>
        set((state) => {
          const today = todayISO()
          return {
            divisions: state.divisions.map((d) =>
              d.id === divisionId ? { ...d, polygon: [], geoPolygon: undefined } : d,
            ),
            feedTroughs: state.feedTroughs.map((t) =>
              t.divisionId === divisionId
                ? { ...t, divisionId: '', position: { x: 0, y: 0 }, geoPosition: undefined }
                : t,
            ),
            allocations: state.allocations.map((a) =>
              a.divisionId === divisionId && isOpenInterval(a)
                ? { ...a, endDate: today }
                : a,
            ),
          }
        }),

      // Remove o rebanho do mapa: limpa a posição e encerra a alocação ativa.
      removeHerdFromMap: (herdId) =>
        set((state) => {
          const today = todayISO()
          return {
            herds: state.herds.map((h) =>
              h.id === herdId ? { ...h, position: undefined } : h,
            ),
            allocations: state.allocations.map((a) =>
              a.herdId === herdId && isOpenInterval(a)
                ? { ...a, endDate: today }
                : a,
            ),
          }
        }),

      // Remove o cocho do mapa: limpa o vínculo com a divisão e reseta a posição.
      removeTroughFromMap: (troughId) =>
        set((state) => ({
          feedTroughs: state.feedTroughs.map((t) =>
            t.id === troughId
              ? { ...t, divisionId: '', position: { x: 0, y: 0 }, geoPosition: undefined }
              : t,
          ),
        })),

      // Remove a propriedade do mapa em cascata: limpa o polígono da fazenda e
      // de todas as suas divisões, desvincula cochos e encerra todas as alocações.
      removeFarmFromMap: () =>
        set((state) => {
          if (!state.farm) return state
          const today = todayISO()
          const farmId = state.farm.id
          const farmDivIds = new Set(
            state.divisions.filter((d) => d.farmId === farmId).map((d) => d.id),
          )
          const updatedFarm = { ...state.farm, polygon: [], geoPolygon: undefined }
          return {
            farm: updatedFarm,
            farms: state.farms.map((f) => (f.id === farmId ? updatedFarm : f)),
            divisions: state.divisions.map((d) =>
              d.farmId === farmId ? { ...d, polygon: [], geoPolygon: undefined } : d,
            ),
            feedTroughs: state.feedTroughs.map((t) =>
              farmDivIds.has(t.divisionId)
                ? { ...t, divisionId: '', position: { x: 0, y: 0 }, geoPosition: undefined }
                : t,
            ),
            allocations: state.allocations.map((a) =>
              farmDivIds.has(a.divisionId) && isOpenInterval(a)
                ? { ...a, endDate: today }
                : a,
            ),
          }
        }),
    }),
    {
      name: 'agroware:farm',
      storage: persistStorage<PersistedFarmState>(),
      // O catálogo de espécies forrageiras é global e vem do código.
      partialize: (state) => {
        const persisted: Partial<FarmState> = { ...state }
        delete persisted.forages
        return persisted as PersistedFarmState
      },
      // Toda mudança de forma do estado sobe a versão e acrescenta um passo
      // encadeado em `migrate` (`if (version < N) state = ...`). Nenhum passo
      // descarta dados do usuário: coleções ausentes vêm do estado inicial
      // pelo merge.
      // v2: o catálogo de forrageiras deixa de ser gravado.
      // v3: modelo v2.6 (abastecimentos como coleção, situação do bovino,
      // venda com cliente, código e itens). Ver src/store/farmMigrations.ts.
      // v4: registro das execuções da rotina de demonstração (`demoRuns`).
      // v5: lotação encerrada deixa de usar `active: false` (Etapa 4).
      version: 5,
      migrate: (persistedState: unknown, version: number) => {
        let state = persistedState as PersistedFarmState & { forages?: unknown }
        if (version < 2) delete state.forages
        if (version < 3) state = migrateToV3(state as Parameters<typeof migrateToV3>[0]) as typeof state
        if (version < 4) state = { ...state, demoRuns: state.demoRuns ?? [] }
        if (version < 5) state = migrateToV5(state)
        return state
      },
      onRehydrateStorage: reportRehydrateErrors<FarmState>(),
    },
  ),
)
