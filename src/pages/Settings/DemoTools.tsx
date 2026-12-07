import { useState } from 'react'
import { FlaskConical, Sprout, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { format, parseISO } from 'date-fns'

import { useFarmStore } from '@/store/useFarmStore'
import { useToast } from '@/hooks/useToast'
import Button from '@/components/ui/Button.tsx'
import Input from '@/components/ui/Input.tsx'
import Modal from '@/components/ui/Modal.tsx'
import { DEFAULT_DEMO_CONFIG } from '@/demo/config'
import { planForActiveProperty, runDemoPlan, type DemoResult } from '@/demo/execute'
import type { DemoOpKind, DemoPlan } from '@/demo/plan'

// Ferramentas de demonstração (Etapa 7): só aparecem com ?demo=1. Completam a
// propriedade ativa com registros fictícios para a apresentação do sistema.

const LABELS: [DemoOpKind, string][] = [
  ['season', 'Temporadas'],
  ['herd', 'Rebanhos'],
  ['bovine', 'Bovinos'],
  ['membership', 'Pertencimentos'],
  ['weighing', 'Pesagens'],
  ['allocation', 'Lotações'],
  ['passage', 'Passagens por temporada'],
  ['medication', 'Medicamentos'],
  ['medicationStock', 'Entradas de estoque de medicamento'],
  ['application', 'Aplicações de medicamento'],
  ['sanitaryEvent', 'Eventos sanitários agendados'],
  ['feed', 'Alimentos'],
  ['feedStock', 'Entradas de estoque de alimento'],
  ['trough', 'Cochos'],
  ['refill', 'Abastecimentos'],
  ['death', 'Óbitos'],
  ['client', 'Clientes'],
  ['sale', 'Vendas (com o rascunho de hoje)'],
  ['saleSettlement', 'Recebimentos de venda a prazo'],
  ['expenseCategory', 'Categorias de despesa'],
  ['expense', 'Despesas'],
  ['manualEntry', 'Lançamentos manuais (aportes e a pagar)'],
  ['cashOpen', 'Caixas mensais'],
  ['cashClose', 'Fechamentos de caixa'],
]

const number = (n: number) => n.toLocaleString('pt-BR')
const date = (iso: string) => format(parseISO(iso), 'dd/MM/yyyy')

export default function DemoTools() {
  const toast = useToast()
  const farm = useFarmStore((s) => s.farm)
  const previousRun = useFarmStore((s) => s.demoRuns.find((r) => r.propertyId === s.activePropertyId))

  const [seedText, setSeedText] = useState(String(DEFAULT_DEMO_CONFIG.seed))
  const [plan, setPlan] = useState<DemoPlan | null>(null)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<DemoResult | null>(null)

  const seed = Number(seedText)
  const seedValid = Number.isInteger(seed) && seed >= 0

  function openPlan() {
    if (!seedValid) return
    const next = planForActiveProperty(seed)
    if (!next) {
      toast.error('Selecione uma propriedade antes de gerar a demonstração.')
      return
    }
    setResult(null)
    setPlan(next)
  }

  async function confirm() {
    if (!plan || plan.blocked) return
    setRunning(true)
    try {
      // Replaneja com o estado do momento da confirmação (o mesmo, salvo mudança no meio).
      const fresh = planForActiveProperty(plan.seed) ?? plan
      const res = await runDemoPlan(fresh, (done, total) => setProgress({ done, total }))
      setResult(res)
      toast.success(`Demonstração gerada: ${number(res.total)} registros em ${(res.durationMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível gerar a demonstração.')
    } finally {
      setRunning(false)
      setProgress(null)
    }
  }

  function close() {
    if (running) return
    setPlan(null)
    setResult(null)
  }

  const total = plan ? plan.ops.length : 0

  return (
    <div className="mt-6 bg-white rounded-2xl border border-dashed border-amber-300 shadow-sm p-5 flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
          <FlaskConical size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-body font-medium text-gray-900">Ferramentas de demonstração</p>
          <p className="text-caption text-gray-400">
            Visível só com <code>?demo=1</code>. Completa a propriedade ativa com registros fictícios.
          </p>
        </div>
      </div>

      {!farm ? (
        <p className="text-caption text-gray-500">Cadastre ou selecione uma propriedade para usar a demonstração.</p>
      ) : previousRun ? (
        <div className="rounded-xl bg-gray-50 p-3 text-caption text-gray-600 flex gap-2">
          <CheckCircle2 size={16} className="text-primary shrink-0 mt-0.5" />
          <span>
            A demonstração já foi gerada em <strong>{farm.name}</strong> ({date(previousRun.referenceDate)}, semente{' '}
            {previousRun.seed}
            {previousRun.counts ? `, ${number(Object.values(previousRun.counts).reduce((a, b) => a + b, 0))} registros` : ''}).
            Para gerar de novo, use outra propriedade ou apague os dados do dispositivo.
          </span>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="sm:w-40">
            <Input
              label="Semente"
              inputMode="numeric"
              value={seedText}
              onChange={(e) => setSeedText(e.target.value.replace(/\D/g, ''))}
              error={seedValid ? undefined : 'Use um número inteiro'}
              helperText="Mesma semente, mesmos dados"
            />
          </div>
          <Button icon={<Sprout size={15} />} onClick={openPlan} disabled={!seedValid}>
            Popular propriedade ativa com dados de demonstração
          </Button>
        </div>
      )}

      <Modal
        isOpen={plan !== null}
        onClose={close}
        title={result ? 'Demonstração gerada' : 'Popular a propriedade com dados de demonstração?'}
        size="md"
        footer={
          result ? (
            <Button onClick={close}>Fechar</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={close} disabled={running}>Cancelar</Button>
              <Button
                icon={<Sprout size={15} />}
                onClick={confirm}
                loading={running}
                disabled={!plan || !!plan.blocked || total === 0}
              >
                Popular
              </Button>
            </>
          )
        }
      >
        {plan && (
          <div className="space-y-4">
            {plan.blocked ? (
              <p className="text-body text-gray-600">{plan.blocked}</p>
            ) : (
              <>
                <p className="text-body text-gray-600">
                  {result
                    ? <>Foram criados <strong>{number(result.total)}</strong> registros em <strong>{(result.durationMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s</strong> na propriedade <strong>{farm?.name}</strong>.</>
                    : <>Serão criados <strong>{number(total)}</strong> registros fictícios em <strong>{farm?.name}</strong>, com histórico de {date(plan.window.from)} até hoje (semente {plan.seed}). Os dados já cadastrados são mantidos e reaproveitados.</>}
                </p>
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-caption">
                  {LABELS.filter(([kind]) => plan.counts[kind] > 0).map(([kind, label]) => (
                    <div key={kind} className="contents">
                      <dt className="text-gray-500">{label}</dt>
                      <dd className="text-gray-900 font-data tabular-nums text-right">{number(plan.counts[kind])}</dd>
                    </div>
                  ))}
                </dl>
                {plan.herdNames.length > 0 && (
                  <p className="text-caption text-gray-500">
                    Rebanhos novos: {plan.herdNames.join(', ')}.
                    {plan.pastureCount > 0 && ` Pastos usados: ${plan.pastureCount} (${number(plan.pastureAreaHa)} ha).`}
                    {` Ao fim, ${number(plan.activeBovinesAfter)} bovinos ativos (vendidos e mortos saem do rebanho).`}
                  </p>
                )}
                {result && result.issues.length > 0 && (
                  <div role="alert" className="text-caption text-alert-dark bg-alert-bg rounded-lg p-2">
                    <p className="font-medium">{number(result.issues.length)} operação(ões) recusada(s) pelas regras do sistema:</p>
                    <ul className="list-disc pl-4 mt-1">
                      {result.issues.slice(0, 5).map((i) => <li key={i}>{i}</li>)}
                    </ul>
                  </div>
                )}
                {plan.warnings.map((w) => (
                  <p key={w} className="text-caption text-amber-700 bg-amber-50 rounded-lg p-2 flex gap-2">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </p>
                ))}
                {running && progress && (
                  <div aria-live="polite">
                    <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                      <div className="h-full bg-primary transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                    </div>
                    <p className="text-caption text-gray-400 mt-1">Gravando {number(progress.done)} de {number(progress.total)}…</p>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
