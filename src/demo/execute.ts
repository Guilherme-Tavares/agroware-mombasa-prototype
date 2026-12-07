import { useFarmStore } from '@/store/useFarmStore'
import { persistWritesSettled } from '@/store/persistStorage'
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
  }, { ...config, seed }, today)
}

export interface DemoResult {
  durationMs: number
  total: number
  counts: Record<DemoOpKind, number>
}

function applyOp(op: DemoOp): void {
  const s = useFarmStore.getState()
  switch (op.kind) {
    case 'season': return s.addSeason(op.season)
    case 'herd': return s.addHerd(op.herd)
    case 'medication': return s.addMedication(op.medication)
    case 'feed': return s.addFeed(op.feed)
    case 'trough': return s.addFeedTrough(op.trough)
    // Sem `finance`: o histórico de demonstração não gera lançamento de aquisição (fica para a 7b).
    case 'bovine': { s.addBovine(op.bovine); return }
    case 'membership': return s.setBovineMembership(op.bovineId, op.herdId, { startDate: op.date, entryWeightKg: op.entryWeightKg })
    case 'medicationStock': return s.addMedicationStock(op.entry)
    case 'feedStock': return s.addFeedStock(op.entry)
    case 'weighing': return s.addWeighing(op.weighing)
    case 'allocation': return s.allocateHerd(op.allocation)
    case 'application': return s.applyMedication(op.application)
    case 'refill': return s.refillFeedTrough(op.input)
    case 'passage': return s.addSeasonPassage(op.passage)
    case 'sanitaryEvent': return s.addSanitaryEvent(op.event)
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
  for (let i = 0; i < total; i++) {
    applyOp(plan.ops[i])
    if (i % 200 === 199) {
      onProgress?.(i + 1, total)
      await nextFrame()
    }
  }
  store().reconcileNotifications()
  store().recordDemoRun({ ...run, finishedAt: new Date().toISOString(), counts: plan.counts })
  onProgress?.(total, total)
  await persistWritesSettled()
  return { durationMs: Math.round(performance.now() - started), total, counts: plan.counts }
}
