import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'

import type { EntryState } from '@/domain/finance'
import { formatCurrency, formatDate } from '@/utils/format'
import { ENTRY_ORIGIN_LABEL, ENTRY_STATE_LABEL, ENTRY_STATE_VARIANT } from '@/utils/labels'
import { cn } from '@/utils/cn'
import type { FinancialEntry } from '@/types/domain'
import Badge from '@/components/ui/Badge.tsx'

/** Linha de lançamento: tipo, descrição, origem, data relevante, valor e situação. Vencido em destaque. */
export default function EntryRow({ entry, state, onClick }: { entry: FinancialEntry; state: EntryState; onClick: () => void }) {
  const inflow = entry.type === 'entrada'
  const when = entry.status === 'liquidado' && entry.settledAt
    ? `Liquidado ${formatDate(entry.settledAt)}`
    : entry.dueDate ? `Vence ${formatDate(entry.dueDate)}` : `Competência ${formatDate(entry.accrualDate)}`
  const overdue = state === 'vencido'
  const muted = state === 'cancelado' || state === 'estornado'
  return (
    <button
      type="button"
      onClick={onClick}
      data-state={state}
      className={cn(
        'w-full flex items-center gap-3 p-3 rounded-xl border bg-white text-left transition-colors',
        overdue ? 'border-alert/40 bg-alert-bg/40 hover:border-alert/60' : 'border-gray-100 hover:border-gray-200 hover:shadow-sm',
        muted && 'opacity-60',
      )}
    >
      <span className={cn('w-9 h-9 rounded-lg flex items-center justify-center shrink-0', inflow ? 'bg-primary-bg text-primary' : 'bg-alert-bg text-alert-dark')}>
        {inflow ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-caption font-medium text-gray-900 truncate">{entry.description}</span>
        <span className={cn('block text-[11px] truncate', overdue ? 'text-alert-dark' : 'text-gray-400')}>
          {ENTRY_ORIGIN_LABEL[entry.origin]} · {when}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1 shrink-0">
        <span className={cn('font-data text-caption tabular-nums', inflow ? 'text-primary' : 'text-alert-dark', muted && 'line-through')}>
          {inflow ? '+' : '−'} {formatCurrency(entry.amount)}
        </span>
        <Badge variant={ENTRY_STATE_VARIANT[state]} size="sm">{ENTRY_STATE_LABEL[state]}</Badge>
      </span>
    </button>
  )
}
