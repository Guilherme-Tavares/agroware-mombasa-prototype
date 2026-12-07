import { useFarmStore } from '@/store/useFarmStore'
import { persistWritesSettled } from '@/store/persistStorage'
import { withBusinessDate } from '@/store/businessClock'
import { closeSummary, defaultOpeningBalance } from '@/domain/cash'
import { openRegisterOf } from '@/domain/finance'
import { DEFAULT_DEMO_CONFIG, type DemoConfig } from '@/demo/config'
import { planDemo, type DemoOp, type DemoOpKind, type DemoPlan } from '@/demo/plan'

// Execução da rotina de demonstração. Cada operação planejada passa pela mesma
// ação do store que a tela correspondente usa: pertencimento encerra e abre
// vínculos, pesagem atualiza o peso do bovino, aplicação calcula a carência e
// debita o estoque, abastecimento fecha o anterior e debita o alimento.

/** Plano para a propriedade ativa, com o estado atual do store. */
export function planForActiveProperty(seed: number, today = new Date(), config: DemoConfig = DEFAULT_DEMO_CONFIG): DemoPlan | null {
  const s = useFarmStore.getState()
  if (!s.activePropertyId) return null
  return planDemo({
    propertyId: s.activePropertyId,
    divisions: s.divisions, forages: s.forages, herds: s.herds, bovines: s.bovines,
    memberships: s.memberships, allocations: s.allocations, seasons: s.seasons,
    medications: s.medications, feeds: s.feeds, feedStocks: s.feedStocks,
    feedTroughs: s.feedTroughs, demoRuns: s.demoRuns,
    cashRegisters: s.cashRegisters, clients: s.clients, expenseCategories: s.expenseCategories,
  }, { ...config, seed }, today)
}

export interface DemoResult {
  durationMs: number
  total: number
  counts: Record<DemoOpKind, number>
  /** Recusas das ações do store (esperado: nenhuma). */
  issues: string[]
}

interface RunContext {
  propertyId: string
  saleIds: Map<string, string>
  issues: string[]
}

function applyOp(op: DemoOp, ctx: RunContext): void {
  const s = useFarmStore.getState()
  const report = (errors: string[]) => { for (const e of errors) ctx.issues.push(`${op.kind} ${op.date}: ${e}`) }
  switch (op.kind) {
    case 'season': return s.addSeason(op.season)
    case 'herd': return s.addHerd(op.herd)
    case 'medication': return s.addMedication(op.medication)
    case 'feed': return s.addFeed(op.feed)
    case 'trough': return s.addFeedTrough(op.trough)
    // Com valor de aquisição, o lançamento de saída sai liquidado no caixa do mês (7b).
    case 'bovine': return report(s.addBovine(op.bovine, op.settleAcquisition ? { finance: { settleNow: true } } : undefined))
    case 'membership': return s.setBovineMembership(op.bovineId, op.herdId, { startDate: op.date, entryWeightKg: op.entryWeightKg })
    case 'medicationStock': return s.addMedicationStock(op.entry)
    case 'feedStock': return s.addFeedStock(op.entry)
    case 'weighing': return s.addWeighing(op.weighing)
    case 'allocation': return s.allocateHerd(op.allocation)
    case 'application': return s.applyMedication(op.application)
    case 'refill': return s.refillFeedTrough(op.input)
    case 'passage': return s.addSeasonPassage(op.passage)
    case 'sanitaryEvent': return s.addSanitaryEvent(op.event)
    case 'client': return s.addClient(op.client)
    case 'expenseCategory': return s.addExpenseCategory(op.category)
    case 'cashOpen': {
      const openingBalance = op.openingBalance ?? defaultOpeningBalance(s.cashRegisters, ctx.propertyId)
      const r = s.openCashRegister({ openingBalance })
      return report(r.ok ? [] : r.errors)
    }
    case 'cashClose': {
      const open = openRegisterOf(s.cashRegisters, ctx.propertyId)
      if (!open) return report(['nenhum caixa aberto'])
      const { calculated } = closeSummary(open, s.financialEntries, 0)
      const notes = op.difference ? 'Diferença encontrada na conferência do dinheiro' : undefined
      return report(s.closeCashRegister(open.id, calculated + op.difference, notes))
    }
    case 'expense': return report(s.addExpense(op.expense, { settleNow: op.settle }))
    case 'manualEntry': return report(s.addManualEntry(op.input, { settleNow: op.settle }))
    case 'sale': {
      const draft = s.saveSaleDraft(op.input)
      if (!draft.ok) return report(draft.errors)
      ctx.saleIds.set(op.key, draft.sale.id)
      if (!op.confirm) return
      const confirmed = useFarmStore.getState().confirmSale(draft.sale.id, { settleNow: op.settle })
      return report(confirmed.ok ? [] : confirmed.errors)
    }
    case 'saleSettlement': {
      const saleId = ctx.saleIds.get(op.saleKey)
      const entry = s.financialEntries.find((e) => e.saleId === saleId && e.origin === 'venda' && e.status === 'pendente' && e.active !== false)
      if (!entry) return report(['lançamento da venda não encontrado'])
      return report(s.settleEntry(entry.id, { date: op.date, paymentMethod: op.paymentMethod }))
    }
    case 'death': return report(s.registerDeath(op.bovineId, { date: op.date, cause: op.cause }))
  }
}

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Aplica o plano na propriedade ativa. */
export async function runDemoPlan(
  plan: DemoPlan,
  onProgress?: (done: number, total: number) => void,
): Promise<DemoResult> {
  const store = useFarmStore.getState
  if (plan.blocked) throw new Error(plan.blocked)
  if (store().activePropertyId !== plan.propertyId) throw new Error('A propriedade ativa mudou depois do planejamento.')

  const started = performance.now()
  const startedAt = new Date().toISOString()
  const run = { id: crypto.randomUUID(), propertyId: plan.propertyId, seed: plan.seed, referenceDate: plan.referenceDate, startedAt }
  // Registrado antes de começar: se algo falhar no meio, a rotina não roda de novo por cima.
  store().recordDemoRun(run)

  const total = plan.ops.length
  const ctx: RunContext = { propertyId: plan.propertyId, saleIds: new Map(), issues: [] }
  for (let i = 0; i < total; i++) {
    const op = plan.ops[i]
    // Cada operação acontece "no seu dia": caixa, lançamentos, venda e óbito levam a data do histórico.
    if (op.date === '0000-00-00') applyOp(op, ctx)
    else withBusinessDate(op.date, () => applyOp(op, ctx))
    if (i % 200 === 199) {
      onProgress?.(i + 1, total)
      await nextFrame()
    }
  }
  store().reconcileNotifications()
  store().recordDemoRun({ ...run, finishedAt: new Date().toISOString(), counts: plan.counts })
  onProgress?.(total, total)
  await persistWritesSettled()
  if (ctx.issues.length) console.warn('Demonstração: ações recusadas', ctx.issues)
  return { durationMs: Math.round(performance.now() - started), total, counts: plan.counts, issues: ctx.issues }
}
