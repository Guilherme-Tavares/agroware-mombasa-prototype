import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Ban, CheckCircle2, LockOpen, Pencil, Plus, Undo2 } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useToast } from '@/hooks/useToast'
import { entryState, openRegisterOf, reversalOf, type ManualEntryInput } from '@/domain/finance'
import { formatCurrency, formatDate } from '@/utils/format'
import {
  ENTRY_ORIGIN_LABEL, ENTRY_STATE_LABEL, ENTRY_STATE_VARIANT, ENTRY_TYPE_LABEL, PAYMENT_METHOD_LABEL, labelOptions,
} from '@/utils/labels'
import { todayISO } from '@/utils/dates'
import type { FinancialEntry, FinancialEntryType, PaymentMethod } from '@/types/domain'
import Modal from '@/components/ui/Modal.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import SegmentedTabs from '@/components/consult/SegmentedTabs.tsx'
import { AuditFooter, DetailRow } from '@/components/detail/DetailView.tsx'
import { FinanceErrors, OpenCashModal } from './CashModals'

// Lançamento financeiro (RF80) em modal: exibição, liquidação, estorno,
// cancelamento e correção. Só o lançamento manual se corrige, cancela ou
// estorna aqui; os demais se desfazem pela origem (venda, despesa, bovino).

const ORIGIN_HINT: Record<string, string> = {
  venda: 'Lançamento de venda: para desfazê-lo, cancele a venda.',
  despesa: 'Lançamento de despesa: corrija ou remova a despesa, e ele acompanha.',
  aquisicao_bovino: 'Lançamento de aquisição: corrija o valor de aquisição no cadastro do bovino.',
  estorno: 'Estorno: anula o lançamento original e não pode ser estornado.',
}

interface ManualFields {
  type: FinancialEntryType
  description: string
  amount: string
  accrualDate: string
  dueDate: string
  paymentMethod: string
}

function manualInput(f: ManualFields): ManualEntryInput {
  return {
    type: f.type,
    description: f.description,
    amount: Number(f.amount.replace(',', '.')),
    accrualDate: f.accrualDate,
    dueDate: f.dueDate || undefined,
    paymentMethod: (f.paymentMethod || undefined) as PaymentMethod | undefined,
  }
}

function fieldsOf(e?: FinancialEntry): ManualFields {
  return {
    type: e?.type ?? 'saida',
    description: e?.description ?? '',
    amount: e ? String(e.amount) : '',
    accrualDate: e?.accrualDate ?? todayISO(),
    dueDate: e?.dueDate ?? '',
    paymentMethod: e?.paymentMethod ?? '',
  }
}

function ManualForm({ f, onChange, showDue }: { f: ManualFields; onChange: (f: ManualFields) => void; showDue: boolean }) {
  return (
    <>
      <SegmentedTabs
        value={f.type}
        onChange={(v) => onChange({ ...f, type: v as FinancialEntryType })}
        options={[{ value: 'entrada', label: 'Entrada' }, { value: 'saida', label: 'Saída' }]}
      />
      <Input label="Descrição" required maxLength={150} value={f.description} onChange={(e) => onChange({ ...f, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Valor (R$)" type="number" required min="0" step="0.01" value={f.amount} onChange={(e) => onChange({ ...f, amount: e.target.value })} />
        <Input label="Competência" type="date" required value={f.accrualDate} onChange={(e) => onChange({ ...f, accrualDate: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {showDue && <Input label="Vencimento" type="date" min={f.accrualDate} value={f.dueDate} onChange={(e) => onChange({ ...f, dueDate: e.target.value })} />}
        <Select
          label="Forma de pagamento"
          value={f.paymentMethod}
          placeholder=""
          options={[{ value: '', label: 'Não informada' }, ...labelOptions(PAYMENT_METHOD_LABEL)]}
          onChange={(e) => onChange({ ...f, paymentMethod: e.target.value })}
        />
      </div>
    </>
  )
}

/** Novo lançamento manual: pendente, ou já liquidado no caixa aberto. */
export function ManualEntryModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const toast = useToast()
  const pid = useFarmStore((s) => s.activePropertyId)
  const registers = useFarmStore((s) => s.cashRegisters)
  const addManualEntry = useFarmStore((s) => s.addManualEntry)
  const open = openRegisterOf(registers, pid ?? '')
  const [f, setF] = useState<ManualFields>(() => fieldsOf())
  const [settle, setSettle] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  function close() { setF(fieldsOf()); setSettle(false); setErrors([]); onClose() }
  function submit() {
    const errs = addManualEntry(manualInput(f), { settleNow: settle && !!open })
    if (errs.length) { setErrors(errs); return }
    toast.success(settle && open ? `Lançamento liquidado no caixa ${open.code}.` : 'Lançamento pendente registrado.')
    close()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Novo lançamento"
      size="md"
      footer={<>
        <Button variant="secondary" onClick={close}>Cancelar</Button>
        <Button icon={<Plus size={15} />} onClick={submit}>Lançar</Button>
      </>}
    >
      <div className="flex flex-col gap-4">
        <ManualForm f={f} onChange={setF} showDue={!settle} />
        <label className={`flex items-start gap-2 text-caption ${open ? 'text-gray-700' : 'text-gray-400'}`}>
          <input type="checkbox" disabled={!open} checked={settle && !!open} onChange={(e) => setSettle(e.target.checked)} className="mt-0.5 accent-primary" />
          <span>{open ? <>Já pago/recebido: liquidar agora no caixa <strong>{open.code}</strong></> : 'Para registrar como já pago, abra o caixa antes.'}</span>
        </label>
        <FinanceErrors list={errors} />
      </div>
    </Modal>
  )
}

type Mode = 'view' | 'settle' | 'edit' | 'reverse' | 'cancel'

/** Detalhe do lançamento, com as ações permitidas pelo estado e pela origem. */
export default function EntryModal({ entryId, onClose }: { entryId: string | null; onClose: () => void }) {
  const navigate = useNavigate()
  const toast = useToast()
  const entries = useFarmStore((s) => s.financialEntries)
  const registers = useFarmStore((s) => s.cashRegisters)
  const users = useFarmStore((s) => s.users)
  const settleEntry = useFarmStore((s) => s.settleEntry)
  const reverseEntry = useFarmStore((s) => s.reverseEntry)
  const cancelEntry = useFarmStore((s) => s.cancelEntry)
  const updateManualEntry = useFarmStore((s) => s.updateManualEntry)

  const [current, setCurrent] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('view')
  const [errors, setErrors] = useState<string[]>([])
  const [settleDate, setSettleDate] = useState(todayISO())
  const [settleMethod, setSettleMethod] = useState('')
  const [edit, setEdit] = useState<ManualFields>(() => fieldsOf())
  const [openCash, setOpenCash] = useState(false)

  const shownId = current ?? entryId
  const entry = entries.find((e) => e.id === shownId)
  if (!entryId || !entry) return null

  const today = todayISO()
  const state = entryState(entry, entries, today)
  const open = openRegisterOf(registers, entry.propertyId)
  const register = registers.find((r) => r.id === entry.cashRegisterId)
  const reversal = reversalOf(entry.id, entries)
  const original = entry.reversedEntryId ? entries.find((e) => e.id === entry.reversedEntryId) : undefined
  const manual = entry.origin === 'manual'
  const pending = entry.status === 'pendente'

  function close() { setMode('view'); setErrors([]); setCurrent(null); onClose() }
  function run(fn: () => string[], msg: string) {
    const errs = fn()
    if (errs.length) { setErrors(errs); return }
    toast.success(msg)
    setErrors([])
    setMode('view')
  }
  function goOrigin() {
    const to = entry!.saleId ? `/sales/${entry!.saleId}` : entry!.expenseId ? `/expenses/${entry!.expenseId}` : entry!.bovineId ? `/bovines/${entry!.bovineId}` : null
    if (to) { close(); navigate(to) }
  }

  const footer = mode === 'view' ? (
    <>
      {manual && pending && <Button variant="ghost" icon={<Ban size={15} />} className="text-alert" onClick={() => { setErrors([]); setMode('cancel') }}>Cancelar</Button>}
      {manual && pending && <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => { setEdit(fieldsOf(entry)); setErrors([]); setMode('edit') }}>Editar</Button>}
      {manual && state === 'liquidado' && <Button variant="secondary" icon={<Undo2 size={15} />} onClick={() => { setErrors([]); setMode('reverse') }}>Estornar</Button>}
      {pending && <Button icon={<CheckCircle2 size={15} />} onClick={() => { setSettleDate(today); setSettleMethod(entry.paymentMethod ?? ''); setErrors([]); setMode('settle') }}>Liquidar</Button>}
      {!pending && !(manual && state === 'liquidado') && <Button variant="secondary" onClick={close}>Fechar</Button>}
    </>
  ) : mode === 'settle' ? (
    <>
      <Button variant="secondary" onClick={() => setMode('view')}>Voltar</Button>
      {open
        ? <Button icon={<CheckCircle2 size={15} />} onClick={() => run(() => settleEntry(entry.id, { date: settleDate, paymentMethod: (settleMethod || undefined) as PaymentMethod | undefined }), `Lançamento liquidado no caixa ${open.code}.`)}>Liquidar</Button>
        : <Button icon={<LockOpen size={15} />} onClick={() => setOpenCash(true)}>Abrir caixa</Button>}
    </>
  ) : mode === 'edit' ? (
    <>
      <Button variant="secondary" onClick={() => setMode('view')}>Voltar</Button>
      <Button onClick={() => run(() => updateManualEntry(entry.id, manualInput(edit)), 'Lançamento corrigido.')}>Salvar</Button>
    </>
  ) : mode === 'reverse' ? (
    <>
      <Button variant="secondary" onClick={() => setMode('view')}>Voltar</Button>
      <Button variant="danger" icon={<Undo2 size={15} />} onClick={() => run(() => reverseEntry(entry.id), 'Estorno lançado.')}>Estornar</Button>
    </>
  ) : (
    <>
      <Button variant="secondary" onClick={() => setMode('view')}>Voltar</Button>
      <Button variant="danger" icon={<Ban size={15} />} onClick={() => run(() => cancelEntry(entry.id), 'Lançamento cancelado.')}>Cancelar lançamento</Button>
    </>
  )

  return (
    <>
      <Modal
        isOpen={!!entryId}
        onClose={close}
        title={mode === 'edit' ? 'Corrigir lançamento' : mode === 'settle' ? 'Liquidar lançamento' : mode === 'reverse' ? 'Estornar lançamento?' : mode === 'cancel' ? 'Cancelar lançamento?' : 'Lançamento'}
        size="md"
        footer={footer}
      >
        <div className="flex flex-col gap-4">
          {mode === 'view' && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-body font-medium text-gray-900 break-words">{entry.description}</p>
                  <p className="text-caption text-gray-400">{ENTRY_TYPE_LABEL[entry.type]} · {ENTRY_ORIGIN_LABEL[entry.origin]}</p>
                </div>
                <Badge variant={ENTRY_STATE_VARIANT[state]}>{ENTRY_STATE_LABEL[state]}</Badge>
              </div>
              <div>
                <DetailRow label="Valor" value={<span className={entry.type === 'entrada' ? 'text-primary' : 'text-alert-dark'}>{entry.type === 'entrada' ? '+' : '−'} {formatCurrency(entry.amount)}</span>} mono />
                <DetailRow label="Competência" value={formatDate(entry.accrualDate)} />
                <DetailRow label="Vencimento" value={entry.dueDate ? formatDate(entry.dueDate) : undefined} />
                <DetailRow label="Liquidação" value={entry.settledAt ? formatDate(entry.settledAt) : undefined} />
                <DetailRow label="Caixa" value={register?.code} mono />
                <DetailRow label="Forma de pagamento" value={entry.paymentMethod ? PAYMENT_METHOD_LABEL[entry.paymentMethod] : undefined} />
                <DetailRow label="Responsável" value={users.find((u) => u.id === entry.userId)?.name} />
              </div>
              {reversal && (
                <button onClick={() => setCurrent(reversal.id)} className="text-caption text-primary hover:underline text-left">
                  Estornado em {formatDate(reversal.settledAt ?? reversal.accrualDate)}: ver o estorno
                </button>
              )}
              {original && (
                <button onClick={() => setCurrent(original.id)} className="text-caption text-primary hover:underline text-left">
                  Anula: {original.description}
                </button>
              )}
              {!manual && (
                <p className="text-caption text-gray-500">
                  {ORIGIN_HINT[entry.origin]}{' '}
                  {(entry.saleId || entry.expenseId || entry.bovineId) && (
                    <button onClick={goOrigin} className="text-primary font-medium hover:underline">Ver origem</button>
                  )}
                </p>
              )}
              <AuditFooter createdAt={entry.createdAt} updatedAt={entry.updatedAt} />
            </>
          )}

          {mode === 'settle' && (
            <>
              <p className="text-body text-gray-600">
                {entry.description}: <strong>{formatCurrency(entry.amount)}</strong>.{' '}
                {open ? <>Entra no caixa <strong>{open.code}</strong>.</> : 'Não há caixa aberto: abra o caixa para liquidar.'}
              </p>
              {open && (
                <div className="grid grid-cols-2 gap-3">
                  <Input label="Data da liquidação" type="date" required max={today} value={settleDate} onChange={(e) => setSettleDate(e.target.value)} />
                  <Select
                    label="Forma de pagamento"
                    value={settleMethod}
                    placeholder=""
                    options={[{ value: '', label: 'Não informada' }, ...labelOptions(PAYMENT_METHOD_LABEL)]}
                    onChange={(e) => setSettleMethod(e.target.value)}
                  />
                </div>
              )}
            </>
          )}

          {mode === 'edit' && <ManualForm f={edit} onChange={setEdit} showDue />}

          {mode === 'reverse' && (
            <p className="text-body text-gray-600">
              Será lançado {entry.type === 'entrada' ? 'uma saída' : 'uma entrada'} de <strong>{formatCurrency(entry.amount)}</strong>,
              com origem <em>estorno</em>, {open ? <>liquidada no caixa <strong>{open.code}</strong></> : 'no caixa aberto (abra o caixa antes)'}.
              O lançamento original continua no histórico, marcado como estornado.
            </p>
          )}

          {mode === 'cancel' && (
            <p className="text-body text-gray-600">O lançamento pendente deixa de contar na previsão do caixa e fica no histórico como cancelado.</p>
          )}

          <FinanceErrors list={errors} />
        </div>
      </Modal>
      <OpenCashModal isOpen={openCash} onClose={() => setOpenCash(false)} reason="Abra o caixa para liquidar o lançamento." />
    </>
  )
}
