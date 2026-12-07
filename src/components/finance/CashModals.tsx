import { useState } from 'react'
import { Lock, LockOpen, RotateCcw } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useToast } from '@/hooks/useToast'
import { cashBalance, closeSummary, defaultOpeningBalance } from '@/domain/cash'
import { formatCurrency } from '@/utils/format'
import type { CashRegister } from '@/types/domain'
import Modal from '@/components/ui/Modal.tsx'
import Button from '@/components/ui/Button.tsx'
import Input from '@/components/ui/Input.tsx'
import Textarea from '@/components/ui/Textarea.tsx'

function Errors({ list }: { list: string[] }) {
  if (!list.length) return null
  return (
    <div role="alert" className="px-3 py-2.5 rounded-xl bg-alert-bg text-alert-dark text-caption">
      {list.map((e) => <p key={e}>{e}</p>)}
    </div>
  )
}

function parseMoney(v: string): number {
  return Number(v.replace(',', '.'))
}

/**
 * Abrir caixa (RF79). O saldo inicial sugerido é o conferido do último caixa
 * fechado. `reason` explica por que o caixa foi pedido (ex.: liquidar).
 */
export function OpenCashModal({ isOpen, onClose, onOpened, reason }: {
  isOpen: boolean
  onClose: () => void
  onOpened?: (register: CashRegister) => void
  reason?: string
}) {
  const toast = useToast()
  const registers = useFarmStore((s) => s.cashRegisters)
  const pid = useFarmStore((s) => s.activePropertyId)
  const open = useFarmStore((s) => s.openCashRegister)
  const suggested = defaultOpeningBalance(registers, pid ?? '')
  const [balance, setBalance] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const value = balance ?? String(suggested)

  function close() { setBalance(null); setNotes(''); setErrors([]); onClose() }
  function submit() {
    const r = open({ openingBalance: parseMoney(value), notes })
    if (!r.ok) { setErrors(r.errors); return }
    toast.success(`Caixa ${r.register.code} aberto com ${formatCurrency(r.register.openingBalance)}.`)
    onOpened?.(r.register)
    close()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Abrir caixa"
      size="sm"
      footer={<>
        <Button variant="secondary" onClick={close}>Cancelar</Button>
        <Button icon={<LockOpen size={15} />} onClick={submit}>Abrir caixa</Button>
      </>}
    >
      <div className="flex flex-col gap-4">
        {reason && <p className="text-body text-gray-600">{reason}</p>}
        <Input
          label="Saldo inicial (R$)"
          type="number"
          min="0"
          step="0.01"
          value={value}
          onChange={(e) => setBalance(e.target.value)}
          helperText={suggested > 0 ? `Sugerido: conferido no último fechamento (${formatCurrency(suggested)})` : 'Dinheiro disponível no início do caixa'}
        />
        <Textarea label="Observação" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <Errors list={errors} />
      </div>
    </Modal>
  )
}

/** Fechar caixa: saldo calculado, conferido informado, diferença e confirmação. */
export function CloseCashModal({ register, onClose }: { register: CashRegister | null; onClose: () => void }) {
  const toast = useToast()
  const entries = useFarmStore((s) => s.financialEntries)
  const closeCash = useFarmStore((s) => s.closeCashRegister)
  const [counted, setCounted] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [step, setStep] = useState<'count' | 'confirm'>('count')
  const [errors, setErrors] = useState<string[]>([])

  if (!register) return null
  const calculated = cashBalance(register, entries)
  const value = counted ?? String(calculated)
  const sum = closeSummary(register, entries, parseMoney(value) || 0)

  function close() { setCounted(null); setNotes(''); setStep('count'); setErrors([]); onClose() }
  function review() {
    if (!(parseMoney(value) >= 0)) { setErrors(['Informe o saldo conferido.']); return }
    setErrors([]); setStep('confirm')
  }
  function submit() {
    const errs = closeCash(register!.id, parseMoney(value), notes)
    if (errs.length) { setErrors(errs); return }
    toast.success(`Caixa ${register!.code} fechado.`)
    close()
  }

  const diffText = sum.difference === 0 ? 'Sem diferença'
    : sum.difference < 0 ? `Falta ${formatCurrency(-sum.difference)}` : `Sobra ${formatCurrency(sum.difference)}`

  return (
    <Modal
      isOpen={!!register}
      onClose={close}
      title={step === 'count' ? `Fechar caixa ${register.code}` : 'Confirmar fechamento?'}
      size="sm"
      footer={step === 'count' ? <>
        <Button variant="secondary" onClick={close}>Cancelar</Button>
        <Button onClick={review}>Revisar fechamento</Button>
      </> : <>
        <Button variant="secondary" onClick={() => setStep('count')}>Voltar</Button>
        <Button icon={<Lock size={15} />} onClick={submit}>Confirmar fechamento</Button>
      </>}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between rounded-xl px-4 py-3 bg-gray-50">
          <span className="text-caption text-gray-500">Saldo calculado</span>
          <span className="font-data text-body font-semibold text-gray-900 tabular-nums">{formatCurrency(calculated)}</span>
        </div>
        {step === 'count' ? (
          <>
            <Input
              label="Saldo conferido (R$)"
              type="number"
              min="0"
              step="0.01"
              value={value}
              onChange={(e) => setCounted(e.target.value)}
              helperText="Dinheiro efetivamente contado no fechamento"
            />
            <p className={`text-caption ${sum.difference === 0 ? 'text-gray-500' : sum.difference < 0 ? 'text-alert-dark' : 'text-warning-dark'}`}>
              Diferença: <strong className="font-data tabular-nums">{formatCurrency(sum.difference)}</strong> ({diffText})
            </p>
            <Textarea label="Observação" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </>
        ) : (
          <p className="text-body text-gray-600">
            Conferido <strong>{formatCurrency(sum.counted)}</strong>, diferença de{' '}
            <strong>{formatCurrency(sum.difference)}</strong> ({diffText.toLowerCase()}). Depois de fechado, o caixa
            não recebe lançamentos; só o mais recente pode ser reaberto.
          </p>
        )}
        <Errors list={errors} />
      </div>
    </Modal>
  )
}

/** Reabrir o caixa fechado mais recente, com motivo registrado nas observações. */
export function ReopenCashModal({ register, onClose }: { register: CashRegister | null; onClose: () => void }) {
  const toast = useToast()
  const reopen = useFarmStore((s) => s.reopenCashRegister)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  if (!register) return null

  function close() { setReason(''); setErrors([]); onClose() }
  function submit() {
    const errs = reopen(register!.id, reason)
    if (errs.length) { setErrors(errs); return }
    toast.success(`Caixa ${register!.code} reaberto.`)
    close()
  }

  return (
    <Modal
      isOpen={!!register}
      onClose={close}
      title={`Reabrir caixa ${register.code}?`}
      size="sm"
      footer={<>
        <Button variant="secondary" onClick={close}>Cancelar</Button>
        <Button icon={<RotateCcw size={15} />} onClick={submit}>Reabrir</Button>
      </>}
    >
      <div className="flex flex-col gap-4">
        <p className="text-body text-gray-600">
          O fechamento anterior (conferido {formatCurrency(register.countedClosingBalance ?? 0)}, diferença{' '}
          {formatCurrency(register.difference ?? 0)}) fica registrado nas observações, com o motivo.
        </p>
        <Textarea label="Motivo da reabertura" required rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Errors list={errors} />
      </div>
    </Modal>
  )
}

export { Errors as FinanceErrors }
