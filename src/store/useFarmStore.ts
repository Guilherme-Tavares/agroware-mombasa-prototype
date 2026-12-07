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
} from '@/types/domain'
import type { DemoRun } from '@/types/demo'
import { FORAGE_SPECIES } from '@/data/forageSpecies'
import { planRefill, troughStatus } from '@/domain/feedTrough'
import { isBovineActive } from '@/domain/bovine'
import { computeSaleTotals, confirmSaleEffects, validateSaleConfirmation } from '@/domain/sale'
import type { SaleEffects } from '@/domain/sale'
import { nextDocumentCode } from '@/domain/documentCode'
import { withdrawalEndDate } from '@/domain/withdrawal'
import { formatDate } from '@/utils/format'
import { persistStorage, reportRehydrateErrors } from '@/store/persistStorage'
import { migrateToV3 } from '@/store/farmMigrations'
import type { NotificationSeverity } from '@/types/domain'
import { todayISO } from '@/utils/dates'
import { differenceInCalendarDays, parseISO } from 'date-fns'

// ── Helpers de débito de estoque (Slice 2) ──
// Estoque é único por (propriedade, insumo). O débito subtrai do saldo, sem
// negativar. Para medicamento, só debita quando a unidade do estoque coincide
// com a unidade da dose (evita subtrair grandezas incompatíveis). Para alimento,
// o abastecimento é em kg, então só debita estoques em kg.

function debitMedicationStock(
  stocks: MedicationStock[], medicationId: string, propertyId: string, amount: number, unit: string,
): MedicationStock[] {
  return stocks.map((s) =>
    s.medicationId === medicationId && s.propertyId === propertyId && s.unit === unit
      ? { ...s, quantity: Math.max(0, s.quantity - amount) }
      : s,
  )
}

function debitFeedStock(
  stocks: FeedStock[], feedId: string, propertyId: string, amountKg: number,
): FeedStock[] {
  return stocks.map((s) =>
    s.feedId === feedId && s.propertyId === propertyId && s.unit === 'kg'
      ? { ...s, quantity: Math.max(0, s.quantity - amountKg) }
      : s,
  )
}

// ── Derivação de notificações (RF67) ──
// As notificações são derivadas dos dados. Cada condição vigente tem uma chave
// estável (tipo + referência); o reconcile materializa uma `notificacao` por
// condição sem duplicar enquanto a condição persiste, e marca como resolvida
// aquela cuja condição deixou de valer.

const WEIGH_LATE_DAYS = 45
const EVENT_SOON_DAYS = 14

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
  addBovine: (bovine: Bovine) => void
  updateBovine: (id: string, updates: Partial<Bovine>) => void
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
  // Financeiro (RF39–RF41)
  // Notificações (RF67)
  reconcileNotifications: () => void
  markNotificationRead: (notificationId: string) => void
  markNotificationDismissed: (notificationId: string) => void
  markAllNotificationsRead: () => void
  addExpense: (expense: Expense) => void
  updateExpense: (id: string, updates: Partial<Expense>) => void
  addClient: (client: Client) => void
  updateClient: (id: string, updates: Partial<Client>) => void
  addSaleLot: (lot: SaleLot, bovineIds: string[]) => void
  updateSaleLot: (id: string, updates: Partial<SaleLot>) => void
  /** Vende um lote comercial inteiro, confirmando a venda (ponte até o fluxo completo da Etapa 5). */
  registerLotSale: (input: LotSaleInput) => LotSaleResult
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

export interface LotSaleInput {
  saleLotId: string
  /** Nome do comprador: vincula ao cliente com o mesmo nome ou cria um. */
  clientName: string
  date: string
  pricePerArroba: number
}

export type LotSaleResult = { ok: true; sale: Sale } | { ok: false; errors: string[] }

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

      addBovine: (bovine) =>
        set((state) => ({ bovines: [...state.bovines, bovine] })),

      updateBovine: (id, updates) =>
        set((state) => ({
          bovines: state.bovines.map((b) =>
            b.id === id ? { ...b, ...updates } : b,
          ),
        })),

      // Lotação: encerra só a alocação aberta do rebanho (as já encerradas
      // guardam a própria data de fim) e abre a nova.
      allocateHerd: (allocation) =>
        set((state) => ({
          allocations: [
            ...state.allocations.map((a) =>
              a.herdId === allocation.herdId && a.active !== false && !a.endDate
                ? { ...a, active: false, endDate: allocation.startDate }
                : a,
            ),
            allocation,
          ],
        })),

      deallocateHerd: (herdId) =>
        set((state) => ({
          allocations: state.allocations.map((a) =>
            a.herdId === herdId && a.active
              ? { ...a, active: false, endDate: todayISO() }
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
              ? debitFeedStock(state.feedStocks, input.feedId, state.activePropertyId, addedKg)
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
              ? debitMedicationStock(state.medicationStocks, application.medicationId, med.propertyId, application.dose, application.doseUnit)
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
              medicationStocks = debitMedicationStock(medicationStocks, application.medicationId, med.propertyId, application.dose, application.doseUnit)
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
            (s) => s.propertyId === entry.propertyId && s.medicationId === entry.medicationId,
          )
          if (existing) {
            return {
              medicationStocks: state.medicationStocks.map((s) =>
                s.id === existing.id
                  ? { ...s, quantity: s.quantity + entry.quantity, unit: entry.unit, minimumStock: entry.minimumStock, entryDate: entry.entryDate, updatedAt: entry.updatedAt }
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
            (s) => s.propertyId === entry.propertyId && s.feedId === entry.feedId,
          )
          if (existing) {
            return {
              feedStocks: state.feedStocks.map((s) =>
                s.id === existing.id
                  ? { ...s, quantity: s.quantity + entry.quantity, unit: entry.unit, minimumStock: entry.minimumStock, entryDate: entry.entryDate, updatedAt: entry.updatedAt }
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

      addExpense: (expense) =>
        set((state) => ({ expenses: [...state.expenses, { ...expense, userId: expense.userId ?? state.currentUserId ?? undefined }] })),

      addClient: (client) =>
        set((state) => ({ clients: [...state.clients, client] })),

      updateClient: (id, updates) =>
        set((state) => ({
          clients: state.clients.map((c) => (c.id === id ? { ...c, ...updates } : c)),
        })),

      updateExpense: (id, updates) =>
        set((state) => ({
          expenses: state.expenses.map((e) => (e.id === id ? { ...e, ...updates } : e)),
        })),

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

      // Venda de lote (RF41): um item por bovino do lote, com o peso atual;
      // totais, validação e efeitos vêm de src/domain/sale.ts. Confirmar marca
      // os bovinos como vendidos, encerra os pertencimentos e o lote.
      registerLotSale: (input) => {
        const state = get()
        const lot = state.saleLots.find((l) => l.id === input.saleLotId)
        if (!lot) return { ok: false, errors: ['Lote não encontrado.'] }
        const now = new Date().toISOString()

        const name = input.clientName.trim()
        const existingClient = state.clients.find(
          (c) => c.propertyId === lot.propertyId && c.active !== false && c.name.toLowerCase() === name.toLowerCase(),
        )
        const client: Client | undefined = existingClient ?? (name
          ? { id: crypto.randomUUID(), propertyId: lot.propertyId, name, active: true, createdAt: now, updatedAt: now }
          : undefined)

        const items = state.saleLotBovines
          .filter((lb) => lb.saleLotId === lot.id && lb.active !== false)
          .map((lb) => ({ bovineId: lb.bovineId, weightKg: state.bovines.find((b) => b.id === lb.bovineId)?.currentWeight ?? 0 }))
        const errors = validateSaleConfirmation(
          { clientId: client?.id, date: input.date, pricePerArroba: input.pricePerArroba, items },
          state.bovines,
        )
        if (errors.length > 0 || !client) return { ok: false, errors }

        const totals = computeSaleTotals(items, input.pricePerArroba)
        const code = nextDocumentCode(
          'VND', Number(input.date.slice(0, 4)),
          state.sales.filter((s) => s.propertyId === lot.propertyId).map((s) => s.code),
        )
        const sale: Sale = {
          id: crypto.randomUUID(),
          propertyId: lot.propertyId,
          clientId: client.id,
          userId: state.currentUserId ?? '',
          saleLotId: lot.id,
          code,
          status: 'confirmada',
          date: input.date,
          totalWeightKg: totals.totalWeightKg,
          totalArrobas: totals.totalArrobas,
          pricePerArroba: input.pricePerArroba,
          totalValue: totals.totalValue,
          active: true,
          createdAt: now,
          updatedAt: now,
        }
        const saleItems: SaleItem[] = totals.items.map((item) => ({
          id: crypto.randomUUID(), saleId: sale.id, bovineId: item.bovineId, weightKg: item.weightKg,
          arrobas: item.arrobas, itemValue: item.itemValue, active: true, createdAt: now, updatedAt: now,
        }))
        const effects = confirmSaleEffects(sale, saleItems, state.memberships)

        set({
          ...applySaleEffects(state, effects, now),
          clients: existingClient ? state.clients : [...state.clients, client],
          sales: [...state.sales, sale],
          saleItems: [...state.saleItems, ...saleItems],
        })
        return { ok: true, sale }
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
              a.divisionId === divisionId && a.active
                ? { ...a, active: false, endDate: today }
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
              a.herdId === herdId && a.active
                ? { ...a, active: false, endDate: today }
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
              farmDivIds.has(a.divisionId) && a.active
                ? { ...a, active: false, endDate: today }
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
      version: 4,
      migrate: (persistedState: unknown, version: number) => {
        let state = persistedState as PersistedFarmState & { forages?: unknown }
        if (version < 2) delete state.forages
        if (version < 3) state = migrateToV3(state as Parameters<typeof migrateToV3>[0]) as typeof state
        if (version < 4) state = { ...state, demoRuns: state.demoRuns ?? [] }
        return state
      },
      onRehydrateStorage: reportRehydrateErrors<FarmState>(),
    },
  ),
)
