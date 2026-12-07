import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Save, Search, UserPlus } from 'lucide-react'

import { useFarmStore, type SaleDraftInput } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { computeSaleTotals, validateSalePayment } from '@/domain/sale'
import { isCashSale, openRegisterOf } from '@/domain/finance'
import { isBovineActive } from '@/domain/bovine'
import { withdrawalUntil } from '@/domain/withdrawal'
import { formatArrobas, formatCurrency, formatDate, formatWeight } from '@/utils/format'
import { PAYMENT_METHOD_LABEL, labelOptions } from '@/utils/labels'
import { todayISO } from '@/utils/dates'
import { cn } from '@/utils/cn'
import type { Bovine, PaymentMethod } from '@/types/domain'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import Button from '@/components/ui/Button.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import Textarea from '@/components/ui/Textarea.tsx'
import Modal from '@/components/ui/Modal.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'
import SegmentedTabs from '@/components/consult/SegmentedTabs.tsx'
import QuickClientModal from '@/components/finance/QuickClientModal.tsx'
import { OpenCashModal } from '@/components/finance/CashModals.tsx'

// ──────────────────────────────────────────────────────────────────────────────
// Venda em etapas (brief §9.3): cliente, bovinos, peso e preço, pagamento e
// revisão. Em qualquer etapa a venda pode ser guardada como rascunho; confirmar
// grava o rascunho e aplica os efeitos (src/store saveSaleDraft + confirmSale).
// ──────────────────────────────────────────────────────────────────────────────

const STEPS = ['Cliente', 'Bovinos', 'Peso e preço', 'Pagamento', 'Revisão'] as const
type Source = 'herd' | 'lot' | 'individual'
type Term = 'avista' | 'aprazo'

interface Form {
  clientId: string
  date: string
  source: Source
  herdId: string
  saleLotId: string
  selected: string[]
  weights: Record<string, string>
  pricePerArroba: string
  term: Term
  dueDate: string
  paymentMethod: string
  gtaNumber: string
  notes: string
}

export default function SaleRegister() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const [params] = useSearchParams()
  const toast = useToast()
  const { can } = useAccess()

  const farm = useFarmStore((s) => s.farm)
  const pid = useFarmStore((s) => s.activePropertyId)
  const bovines = useFarmStore((s) => s.bovines)
  const herds = useFarmStore((s) => s.herds)
  const saleLots = useFarmStore((s) => s.saleLots)
  const saleLotBovines = useFarmStore((s) => s.saleLotBovines)
  const clients = useFarmStore((s) => s.clients)
  const sales = useFarmStore((s) => s.sales)
  const saleItems = useFarmStore((s) => s.saleItems)
  const applications = useFarmStore((s) => s.medicationApplications)
  const registers = useFarmStore((s) => s.cashRegisters)
  const saveSaleDraft = useFarmStore((s) => s.saveSaleDraft)
  const confirmSale = useFarmStore((s) => s.confirmSale)

  const editing = id ? sales.find((v) => v.id === id) : undefined
  const today = todayISO()

  const lotMembers = (lotId: string) => membersOfLot(lotId, saleLotBovines, bovines)

  const [form, setForm] = useState<Form>(() => {
    const weightsOf = (ids: string[]) =>
      Object.fromEntries(ids.map((bid) => [bid, String(bovines.find((b) => b.id === bid)?.currentWeight ?? '')]))
    if (editing) {
      const items = saleItems.filter((i) => i.saleId === editing.id && i.active !== false)
      return {
        clientId: editing.clientId, date: editing.date,
        source: editing.saleLotId ? 'lot' : 'individual', herdId: '', saleLotId: editing.saleLotId ?? '',
        selected: items.map((i) => i.bovineId),
        weights: Object.fromEntries(items.map((i) => [i.bovineId, String(i.weightKg)])),
        pricePerArroba: editing.pricePerArroba ? String(editing.pricePerArroba) : '',
        term: editing.dueDate && editing.dueDate > editing.date ? 'aprazo' : 'avista',
        dueDate: editing.dueDate ?? '', paymentMethod: editing.paymentMethod ?? '',
        gtaNumber: editing.gtaNumber ?? '', notes: editing.notes ?? '',
      }
    }
    const lotId = params.get('lot') ?? ''
    const fromLot = lotId ? lotMembers(lotId) : []
    return {
      clientId: params.get('client') ?? '', date: today,
      source: lotId ? 'lot' : 'herd', herdId: '', saleLotId: lotId,
      selected: fromLot, weights: weightsOf(fromLot),
      pricePerArroba: '', term: 'avista', dueDate: '', paymentMethod: '', gtaNumber: '', notes: '',
    }
  })
  const [step, setStep] = useState(0)
  const [attempted, setAttempted] = useState<Record<number, boolean>>({})
  const [errors, setErrors] = useState<string[]>([])
  const [draftId, setDraftId] = useState<string | undefined>(editing?.id)
  const [newClient, setNewClient] = useState(false)
  const [askCash, setAskCash] = useState(false)
  const [openCash, setOpenCash] = useState(false)
  const [settleNow, setSettleNow] = useState(true)
  const [search, setSearch] = useState('')
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  const propertyClients = clients.filter((c) => c.propertyId === farm?.id && (c.active !== false || c.id === form.clientId))
  const available = useMemo(
    () => bovines.filter((b) => isBovineActive(b) && (!b.propertyId || b.propertyId === farm?.id)),
    [bovines, farm],
  )
  const activeHerds = herds.filter((h) => h.farmId === farm?.id && h.active !== false && !h.closedAt)
  const openLots = saleLots.filter((l) => l.propertyId === farm?.id && l.active !== false && (l.status === 'disponivel' || l.id === form.saleLotId))

  const candidates = useMemo(() => {
    if (form.source === 'herd') return form.herdId ? available.filter((b) => b.herdId === form.herdId) : []
    if (form.source === 'lot') {
      if (!form.saleLotId) return []
      const ids = new Set(membersOfLot(form.saleLotId, saleLotBovines, available))
      return available.filter((b) => ids.has(b.id))
    }
    const q = search.trim().toLowerCase()
    return available.filter((b) => !q || b.name.toLowerCase().includes(q) || (b.earTag ?? '').toLowerCase().includes(q))
  }, [form.source, form.herdId, form.saleLotId, available, search, saleLotBovines])

  const selectedBovines = form.selected
    .map((bid) => bovines.find((b) => b.id === bid))
    .filter((b): b is NonNullable<typeof b> => !!b)
  const items = selectedBovines.map((b) => ({ bovineId: b.id, weightKg: Number(form.weights[b.id]) || 0 }))
  const price = Number(form.pricePerArroba) || 0
  const totals = computeSaleTotals(items, price)
  const withdrawal = form.date
    ? selectedBovines.map((b) => ({ b, until: withdrawalUntil(applications, b.id, form.date) })).filter((x) => x.until)
    : []
  const open = openRegisterOf(registers, pid ?? '')
  const client = clients.find((c) => c.id === form.clientId)
  const dueDate = form.term === 'aprazo' ? form.dueDate : undefined
  const cash = isCashSale({ date: form.date, dueDate })

  function stepErrors(s: number): string[] {
    const e: string[] = []
    if (s === 0) {
      if (!form.clientId) e.push('Selecione o cliente.')
      if (!form.date) e.push('Informe a data da venda.')
      else if (form.date > today) e.push('A data da venda não pode ser futura.')
    }
    if (s === 1 && form.selected.length === 0) e.push('Selecione ao menos um bovino.')
    if (s === 2) {
      if (!(price > 0)) e.push('Informe o preço da arroba.')
      if (items.some((i) => !(i.weightKg > 0))) e.push('Informe o peso de todos os bovinos.')
    }
    if (s === 3) e.push(...validateSalePayment({ date: form.date, dueDate: form.dueDate, term: form.term }))
    return e
  }
  const currentErrors = attempted[step] ? stepErrors(step) : []

  function next() {
    setAttempted((a) => ({ ...a, [step]: true }))
    if (stepErrors(step).length) return
    setErrors([])
    setStep((s) => Math.min(s + 1, STEPS.length - 1))
  }
  function back() {
    setErrors([])
    if (step === 0) navigate(-1)
    else setStep((s) => s - 1)
  }

  function chooseSource(src: Source) {
    setForm((f) => ({ ...f, source: src, herdId: '', saleLotId: '', selected: [] }))
  }
  function selectMany(ids: string[], extra: Partial<Form> = {}) {
    setForm((f) => ({
      ...f, ...extra, selected: ids,
      weights: { ...Object.fromEntries(ids.map((bid) => [bid, String(bovines.find((b) => b.id === bid)?.currentWeight ?? '')])), ...pick(f.weights, ids) },
    }))
  }
  function toggle(bid: string) {
    setForm((f) => {
      const has = f.selected.includes(bid)
      const weights = has || f.weights[bid] !== undefined
        ? f.weights
        : { ...f.weights, [bid]: String(bovines.find((b) => b.id === bid)?.currentWeight ?? '') }
      return { ...f, selected: has ? f.selected.filter((x) => x !== bid) : [...f.selected, bid], weights }
    })
  }

  function draftInput(): SaleDraftInput {
    return {
      id: draftId,
      clientId: form.clientId,
      saleLotId: form.source === 'lot' && form.saleLotId ? form.saleLotId : undefined,
      date: form.date,
      pricePerArroba: price > 0 ? price : undefined,
      items,
      paymentMethod: (form.paymentMethod || undefined) as PaymentMethod | undefined,
      dueDate,
      gtaNumber: form.gtaNumber.trim() || undefined,
      notes: form.notes.trim() || undefined,
    }
  }

  function saveDraft() {
    const r = saveSaleDraft(draftInput())
    if (!r.ok) { setErrors(r.errors); return }
    setDraftId(r.sale.id)
    toast.success('Rascunho salvo. Ele pode ser retomado na lista de vendas.')
    navigate(`/sales/${r.sale.id}`, { replace: true })
  }

  function requestConfirm() {
    for (let s = 0; s < 4; s++) {
      const e = stepErrors(s)
      if (e.length) { setAttempted((a) => ({ ...a, [s]: true })); setStep(s); return }
    }
    if (cash && !open) { setAskCash(true); return }
    confirm(cash && settleNow)
  }

  function confirm(settle: boolean) {
    setAskCash(false)
    const saved = saveSaleDraft(draftInput())
    if (!saved.ok) { setErrors(saved.errors); return }
    setDraftId(saved.sale.id)
    const r = confirmSale(saved.sale.id, { settleNow: settle })
    if (!r.ok) { setErrors(r.errors); return }
    toast.success(`Venda ${r.sale.code} confirmada · ${formatCurrency(r.sale.totalValue ?? 0)}`)
    navigate(`/sales/${r.sale.id}`, { replace: true })
  }

  if (!can.finance) return <AccessDenied title="Venda" />
  if (id && (!editing || editing.status !== 'rascunho' || editing.active === false)) {
    return (
      <div className="max-w-xl mx-auto">
        <EmptyState
          icon={<AlertTriangle size={28} />}
          title="Só rascunhos podem ser editados"
          description="Uma venda confirmada só pode ser cancelada, com motivo."
          action={{ label: 'Ver venda', onClick: () => navigate(id ? `/sales/${id}` : '/sales') }}
        />
      </div>
    )
  }

  const shownErrors = [...currentErrors, ...errors]

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="max-w-xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <button onClick={back} aria-label="Voltar" className="flex items-center justify-center w-9 h-9 rounded-full hover:bg-gray-100 text-gray-600 shrink-0">
          <ChevronLeft size={22} />
        </button>
        <div className="min-w-0">
          <h1 className="text-title font-bold text-gray-900">{editing ? 'Editar rascunho de venda' : 'Nova venda'}</h1>
          <p className="text-caption text-gray-400">Etapa {step + 1} de {STEPS.length} · {STEPS[step]}</p>
        </div>
      </div>

      <ol className="flex gap-1.5 mb-5" aria-label="Etapas da venda">
        {STEPS.map((label, i) => (
          <li key={label} className="flex-1">
            <button
              type="button"
              onClick={() => i < step && setStep(i)}
              disabled={i >= step}
              aria-current={i === step ? 'step' : undefined}
              className="w-full text-left"
            >
              <span className={cn('block h-1.5 rounded-full', i <= step ? 'bg-primary' : 'bg-gray-200')} />
              <span className={cn('hidden sm:block mt-1.5 text-[11px] truncate', i === step ? 'text-primary font-semibold' : 'text-gray-400')}>{label}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col gap-4">
        {step === 0 && (
          <>
            <div className="flex items-end gap-2">
              <div className="flex-1 min-w-0">
                <Select
                  label="Cliente"
                  required
                  value={form.clientId}
                  options={propertyClients.map((c) => ({ value: c.id, label: c.name }))}
                  onChange={(e) => set('clientId', e.target.value)}
                />
              </div>
              <Button type="button" variant="secondary" icon={<UserPlus size={15} />} onClick={() => setNewClient(true)} className="shrink-0">
                Novo
              </Button>
            </div>
            <Input label="Data da venda" type="date" required max={today} value={form.date} onChange={(e) => set('date', e.target.value)} />
          </>
        )}

        {step === 1 && (
          <>
            <SegmentedTabs
              className="flex-wrap"
              value={form.source}
              onChange={(v) => chooseSource(v as Source)}
              options={[{ value: 'herd', label: 'Por rebanho' }, { value: 'lot', label: 'Por lote comercial' }, { value: 'individual', label: 'Individual' }]}
            />
            {form.source === 'herd' && (
              <Select
                label="Rebanho"
                value={form.herdId}
                options={activeHerds.map((h) => ({ value: h.id, label: h.name }))}
                onChange={(e) => {
                  const herdId = e.target.value
                  selectMany(available.filter((b) => b.herdId === herdId).map((b) => b.id), { herdId })
                }}
                helperText="Seleciona todos os bovinos ativos do rebanho; desmarque os que ficam"
              />
            )}
            {form.source === 'lot' && (
              openLots.length === 0 ? (
                <p className="text-caption text-gray-500">Nenhum lote comercial disponível.</p>
              ) : (
                <Select
                  label="Lote comercial"
                  value={form.saleLotId}
                  options={openLots.map((l) => ({ value: l.id, label: l.identifier }))}
                  onChange={(e) => selectMany(lotMembers(e.target.value), { saleLotId: e.target.value })}
                  helperText="Ao confirmar, o lote passa a vendido"
                />
              )
            )}
            {form.source === 'individual' && (
              <Input
                label="Buscar bovino"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nome ou brinco"
                icon={<Search size={15} />}
              />
            )}
            <BovinePicker
              candidates={candidates}
              selected={form.selected}
              onToggle={toggle}
              withdrawalOf={(bid) => (form.date ? withdrawalUntil(applications, bid, form.date) : undefined)}
            />
            <p className="text-caption text-gray-500">
              {form.selected.length} bovino{form.selected.length !== 1 ? 's' : ''} selecionado{form.selected.length !== 1 ? 's' : ''}. Só bovinos ativos aparecem.
            </p>
            <WithdrawalAlert list={withdrawal} />
          </>
        )}

        {step === 2 && (
          <>
            <Input
              label="Preço da arroba (R$)"
              type="number"
              required
              min="0"
              step="0.01"
              value={form.pricePerArroba}
              onChange={(e) => set('pricePerArroba', e.target.value)}
            />
            <div className="flex flex-col">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400 mb-2">Peso de saída</p>
              {totals.items.map((it) => {
                const b = selectedBovines.find((x) => x.id === it.bovineId)!
                return (
                  <div key={it.bovineId} className="flex items-center gap-3 py-2 border-b border-gray-100 last:border-0">
                    <div className="flex-1 min-w-0">
                      <p className="text-caption text-gray-900 truncate">{b.name}{b.earTag ? ` · ${b.earTag}` : ''}</p>
                      <p className="text-[11px] text-gray-400 font-data tabular-nums">{formatArrobas(it.arrobas)} · {formatCurrency(it.itemValue)}</p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      aria-label={`Peso de ${b.name} (kg)`}
                      value={form.weights[b.id] ?? ''}
                      onChange={(e) => set('weights', { ...form.weights, [b.id]: e.target.value })}
                      className="w-24 h-9 px-2 rounded-lg border border-gray-200 text-right font-data text-caption tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                    <span className="text-[11px] text-gray-400 w-4">kg</span>
                  </div>
                )
              })}
            </div>
            <Totals totals={totals} heads={items.length} />
          </>
        )}

        {step === 3 && (
          <>
            <SegmentedTabs
              value={form.term}
              onChange={(v) => set('term', v as Term)}
              options={[{ value: 'avista', label: 'À vista' }, { value: 'aprazo', label: 'A prazo' }]}
            />
            {form.term === 'aprazo' && (
              <Input label="Vencimento" type="date" required min={form.date} value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
            )}
            <Select
              label="Forma de pagamento"
              value={form.paymentMethod}
              placeholder=""
              options={[{ value: '', label: 'Não informada' }, ...labelOptions(PAYMENT_METHOD_LABEL)]}
              onChange={(e) => set('paymentMethod', e.target.value)}
            />
            <Input label="Número da GTA" value={form.gtaNumber} onChange={(e) => set('gtaNumber', e.target.value)} helperText="Guia de Trânsito Animal, se já emitida" />
            <Textarea label="Observações" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </>
        )}

        {step === 4 && (
          <>
            <ReviewRow label="Cliente" value={client?.name} />
            <ReviewRow label="Data" value={form.date ? formatDate(form.date) : undefined} />
            <ReviewRow label="Bovinos" value={`${items.length} cabeça${items.length !== 1 ? 's' : ''}${form.source === 'lot' && form.saleLotId ? ` · lote ${saleLots.find((l) => l.id === form.saleLotId)?.identifier ?? ''}` : ''}`} />
            <ReviewRow label="Preço da arroba" value={formatCurrency(price)} />
            <ReviewRow label="Pagamento" value={`${form.term === 'avista' ? 'À vista' : `A prazo, vence em ${form.dueDate ? formatDate(form.dueDate) : '—'}`}${form.paymentMethod ? ` · ${PAYMENT_METHOD_LABEL[form.paymentMethod]}` : ''}`} />
            {form.gtaNumber && <ReviewRow label="GTA" value={form.gtaNumber} />}
            <Totals totals={totals} heads={items.length} />
            <WithdrawalAlert list={withdrawal} />
            {cash && open && (
              <label className="flex items-start gap-2 text-caption text-gray-700">
                <input type="checkbox" checked={settleNow} onChange={(e) => setSettleNow(e.target.checked)} className="mt-0.5 accent-primary" />
                <span>Receber agora no caixa <strong>{open.code}</strong> (o lançamento já entra liquidado)</span>
              </label>
            )}
            {!cash && (
              <p className="text-caption text-gray-500">O valor entra como conta a receber, pendente até o vencimento.</p>
            )}
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-warning-bg text-warning-dark text-caption">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>
                Ao confirmar, a venda recebe o código definitivo, os bovinos passam a vendidos e saem dos rebanhos,
                {form.source === 'lot' && form.saleLotId ? ' o lote passa a vendido,' : ''} e o lançamento de entrada é criado.
              </span>
            </div>
          </>
        )}

        {shownErrors.length > 0 && (
          <div role="alert" className="px-3 py-2.5 rounded-xl bg-alert-bg text-alert-dark text-caption">
            {shownErrors.map((e) => <p key={e}>{e}</p>)}
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-3 pb-4">
        <Button type="button" variant="secondary" onClick={back} className="shrink-0">{step === 0 ? 'Cancelar' : 'Voltar'}</Button>
        {form.clientId && form.date && (
          <Button type="button" variant="ghost" icon={<Save size={15} />} onClick={saveDraft} className="shrink-0">Salvar rascunho</Button>
        )}
        <div className="flex-1 min-w-[140px]">
          {step < STEPS.length - 1 ? (
            <Button type="button" fullWidth icon={<ChevronRight size={15} />} iconPosition="right" onClick={next}>Próximo</Button>
          ) : (
            <Button type="button" fullWidth icon={<Check size={15} />} onClick={requestConfirm}>Confirmar venda</Button>
          )}
        </div>
      </div>

      <QuickClientModal
        isOpen={newClient}
        onClose={() => setNewClient(false)}
        onCreated={(c) => set('clientId', c.id)}
      />

      <Modal
        isOpen={askCash}
        onClose={() => setAskCash(false)}
        title="Nenhum caixa aberto"
        size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => confirm(false)}>Confirmar como pendente</Button>
          <Button onClick={() => { setAskCash(false); setOpenCash(true) }}>Abrir caixa</Button>
        </>}
      >
        <p className="text-body text-gray-600">
          A venda é à vista, mas não há caixa aberto para receber o valor. Abra o caixa para o lançamento entrar
          liquidado, ou confirme assim mesmo: o lançamento fica pendente, vencendo na data da venda, e pode ser
          liquidado depois.
        </p>
      </Modal>

      <OpenCashModal
        isOpen={openCash}
        onClose={() => setOpenCash(false)}
        onOpened={() => confirm(true)}
        reason="Abra o caixa para receber a venda à vista agora."
      />
    </motion.div>
  )
}

/** Bovinos ativos do lote comercial. */
function membersOfLot(
  lotId: string,
  links: { saleLotId: string; bovineId: string; active?: boolean }[],
  bovines: { id: string; active?: boolean; status: Bovine['status'] }[],
): string[] {
  const ids = new Set(links.filter((lb) => lb.saleLotId === lotId && lb.active !== false).map((lb) => lb.bovineId))
  return bovines.filter((b) => ids.has(b.id) && isBovineActive(b)).map((b) => b.id)
}

function pick(weights: Record<string, string>, ids: string[]): Record<string, string> {
  return Object.fromEntries(ids.filter((k) => weights[k] !== undefined && weights[k] !== '').map((k) => [k, weights[k]]))
}

function BovinePicker({ candidates, selected, onToggle, withdrawalOf }: {
  candidates: { id: string; name: string; earTag?: string; currentWeight: number }[]
  selected: string[]
  onToggle: (id: string) => void
  withdrawalOf: (id: string) => string | undefined
}) {
  // Os que já estavam marcados ao abrir a etapa (um rascunho, por exemplo) vêm
  // primeiro; a ordem não muda a cada clique, para a lista não pular.
  const [pinned] = useState(() => new Set(selected))
  const ordered = useMemo(
    () => [...candidates.filter((b) => pinned.has(b.id)), ...candidates.filter((b) => !pinned.has(b.id))],
    [candidates, pinned],
  )
  if (candidates.length === 0) return null
  return (
    <div className="flex flex-col max-h-80 overflow-y-auto -mx-1 px-1">
      {ordered.map((b) => {
        const until = withdrawalOf(b.id)
        const checked = selected.includes(b.id)
        return (
          <label key={b.id} className="flex items-center gap-3 py-2 border-b border-gray-100 last:border-0 cursor-pointer">
            <input type="checkbox" checked={checked} onChange={() => onToggle(b.id)} className="accent-primary w-4 h-4" />
            <span className="flex-1 min-w-0">
              <span className="block text-caption text-gray-900 truncate">{b.name}{b.earTag ? ` · ${b.earTag}` : ''}</span>
              {until && <span className="block text-[11px] text-alert-dark">Em carência até {formatDate(until)}</span>}
            </span>
            <span className="font-data text-caption text-gray-500 tabular-nums">{formatWeight(b.currentWeight)}</span>
          </label>
        )
      })}
    </div>
  )
}

function WithdrawalAlert({ list }: { list: { b: { name: string }; until?: string }[] }) {
  if (list.length === 0) return null
  return (
    <div role="alert" className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-alert-bg text-alert-dark text-caption">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <span>
        Em carência na data da venda: {list.map((x) => `${x.b.name} (até ${formatDate(x.until!)})`).join(', ')}.
        A venda não é bloqueada; confira antes de enviar ao abate.
      </span>
    </div>
  )
}

function Totals({ totals, heads }: { totals: { totalWeightKg: number; totalArrobas: number; totalValue: number }; heads: number }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <Stat label="Cabeças" value={String(heads)} />
      <Stat label="Peso" value={formatWeight(totals.totalWeightKg)} />
      <Stat label="Arrobas" value={formatArrobas(totals.totalArrobas)} />
      <div className="col-span-3 flex items-center justify-between rounded-xl px-4 py-3 bg-primary-bg">
        <span className="text-caption font-semibold text-gray-700">Valor total</span>
        <span className="font-data text-h2 text-primary tabular-nums">{formatCurrency(totals.totalValue)}</span>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center p-2.5 rounded-xl bg-gray-50 min-w-0">
      <span className="text-[10px] font-medium uppercase tracking-wide text-gray-400 mb-1">{label}</span>
      <span className="font-data text-body font-semibold text-gray-900 tabular-nums truncate max-w-full">{value}</span>
    </div>
  )
}

function ReviewRow({ label, value }: { label: string; value?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 border-b border-gray-100">
      <span className="text-caption text-gray-400 shrink-0">{label}</span>
      <span className="text-caption font-medium text-gray-900 text-right">{value || '—'}</span>
    </div>
  )
}
