import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Archive, Lock, RotateCcw } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { cashBalance, reopenBlockers } from '@/domain/cash'
import { entryState } from '@/domain/finance'
import { formatCurrency, formatDateTime } from '@/utils/format'
import { CASH_STATUS_LABEL } from '@/utils/labels'
import { todayISO } from '@/utils/dates'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Button from '@/components/ui/Button.tsx'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection,
} from '@/components/detail/DetailView.tsx'
import { CloseCashModal, ReopenCashModal } from '@/components/finance/CashModals.tsx'
import EntryModal from '@/components/finance/EntryModal.tsx'
import EntryRow from '@/components/finance/EntryRow.tsx'
import Kpi from '@/components/finance/Kpi.tsx'
import type { CashRegister } from '@/types/domain'

/** Detalhe do caixa: abertura, fechamento com conferência e os lançamentos liquidados nele. */
export default function CashRegisterDetail() {
  const { id } = useParams<{ id: string }>()
  const { can } = useAccess()
  const register = useFarmStore((s) => s.cashRegisters.find((r) => r.id === id))
  const registers = useFarmStore((s) => s.cashRegisters)
  const allEntries = useFarmStore((s) => s.financialEntries)
  const users = useFarmStore((s) => s.users)
  const [closing, setClosing] = useState<CashRegister | null>(null)
  const [reopening, setReopening] = useState<CashRegister | null>(null)
  const [entryId, setEntryId] = useState<string | null>(null)

  if (!can.finance) return <AccessDenied title="Caixa" width="wide" />
  if (!register) return <DetailNotFound icon={<Archive size={28} />} title="Caixa não encontrado" backTo="/cash-registers" />

  const today = todayISO()
  const isOpen = register.status === 'aberto'
  const entries = allEntries.filter((e) => e.cashRegisterId === register.id && e.active !== false && e.status === 'liquidado')
    .sort((a, b) => (b.settledAt ?? '').localeCompare(a.settledAt ?? '') || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  const inflow = entries.filter((e) => e.type === 'entrada').reduce((s, e) => s + e.amount, 0)
  const outflow = entries.filter((e) => e.type === 'saida').reduce((s, e) => s + e.amount, 0)
  const balance = cashBalance(register, allEntries)
  const canReopen = !isOpen && reopenBlockers(register, registers).length === 0
  const userName = (uid?: string) => users.find((u) => u.id === uid)?.name
  const diff = register.difference ?? 0

  return (
    <DetailPage
      title={`Caixa ${register.code}`}
      subtitle={isOpen ? `Aberto em ${formatDateTime(register.openedAt)}` : `Fechado em ${formatDateTime(register.closedAt ?? register.updatedAt ?? register.openedAt)}`}
      backTo="/cash-registers"
      badge={<Badge variant={isOpen ? 'ok' : 'neutral'}>{CASH_STATUS_LABEL[register.status]}</Badge>}
      actions={isOpen ? (
        <Button icon={<Lock size={15} />} onClick={() => setClosing(register)} fullWidth>Fechar caixa</Button>
      ) : canReopen ? (
        <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={() => setReopening(register)} fullWidth>Reabrir caixa</Button>
      ) : undefined}
      footer={<AuditFooter createdAt={register.createdAt} updatedAt={register.updatedAt} />}
    >
      <div className="grid grid-cols-3 gap-2">
        <Kpi label="Saldo inicial" value={formatCurrency(register.openingBalance)} />
        <Kpi label="Entradas" value={formatCurrency(inflow)} tone="in" />
        <Kpi label="Saídas" value={formatCurrency(outflow)} tone="out" />
      </div>

      <DetailSection title={isOpen ? 'Situação' : 'Fechamento'}>
        <DetailRow label={isOpen ? 'Saldo atual' : 'Saldo calculado'} value={formatCurrency(isOpen ? balance : (register.calculatedClosingBalance ?? balance))} mono />
        {!isOpen && <DetailRow label="Saldo conferido" value={formatCurrency(register.countedClosingBalance ?? 0)} mono />}
        {!isOpen && (
          <DetailRow
            label="Diferença"
            value={<span className={diff < 0 ? 'text-alert-dark' : diff > 0 ? 'text-warning-dark' : ''}>{formatCurrency(diff)}{diff < 0 ? ' (falta)' : diff > 0 ? ' (sobra)' : ''}</span>}
            mono
          />
        )}
        <DetailRow label="Aberto por" value={userName(register.openedByUserId)} />
        {!isOpen && <DetailRow label="Fechado por" value={userName(register.closedByUserId)} />}
        <DetailRow label="Observações" value={register.notes} />
      </DetailSection>

      {!isOpen && !canReopen && (
        <p className="text-caption text-gray-400 px-1">Só o caixa fechado mais recente pode ser reaberto, e só quando não há outro aberto.</p>
      )}

      <DetailSection title={`Lançamentos liquidados (${entries.length})`}>
        {entries.length === 0 ? (
          <p className="text-caption text-gray-400">Nenhum lançamento liquidado neste caixa.</p>
        ) : (
          <div className="flex flex-col gap-2 max-h-[28rem] overflow-y-auto">
            {entries.map((e) => <EntryRow key={e.id} entry={e} state={entryState(e, allEntries, today)} onClick={() => setEntryId(e.id)} />)}
          </div>
        )}
      </DetailSection>

      <CloseCashModal register={closing} onClose={() => setClosing(null)} />
      <ReopenCashModal register={reopening} onClose={() => setReopening(null)} />
      <EntryModal entryId={entryId} onClose={() => setEntryId(null)} />
    </DetailPage>
  )
}
