import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Lock, LockOpen, Archive } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { cashBalance, registersNewestFirst } from '@/domain/cash'
import { formatCurrency, formatDate } from '@/utils/format'
import { CASH_STATUS_LABEL } from '@/utils/labels'
import { cn } from '@/utils/cn'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'
import { OpenCashModal } from '@/components/finance/CashModals.tsx'

/** Caixas da propriedade (RF82), do mais recente ao mais antigo. */
export default function CashRegisterList() {
  const navigate = useNavigate()
  const { can } = useAccess()
  const pid = useFarmStore((s) => s.activePropertyId)
  const allRegisters = useFarmStore((s) => s.cashRegisters)
  const entries = useFarmStore((s) => s.financialEntries)
  const [openCash, setOpenCash] = useState(false)

  if (!can.finance) return <AccessDenied title="Caixas" width="wide" />
  const registers = registersNewestFirst(allRegisters, pid ?? '')
  const hasOpen = registers.some((r) => r.status === 'aberto')

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate(-1)} aria-label="Voltar" className="flex items-center justify-center w-9 h-9 rounded-full hover:bg-gray-100 text-gray-600 shrink-0">
          <ChevronLeft size={22} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-title font-bold text-gray-900">Caixas</h1>
          <p className="text-caption text-gray-400">{registers.length} caixa{registers.length !== 1 ? 's' : ''}</p>
        </div>
        {!hasOpen && (
          <button onClick={() => setOpenCash(true)} aria-label="Abrir caixa" className="flex items-center gap-1.5 px-3 h-9 rounded-xl bg-primary text-white text-button hover:bg-primary-dark shrink-0">
            <LockOpen size={16} /><span className="hidden sm:inline">Abrir caixa</span>
          </button>
        )}
      </div>

      {registers.length === 0 ? (
        <EmptyState
          icon={<Archive size={28} />}
          title="Nenhum caixa"
          description="O caixa registra o dinheiro disponível e o que foi liquidado em cada período."
          action={{ label: 'Abrir caixa', onClick: () => setOpenCash(true) }}
        />
      ) : (
        <div className="flex flex-col gap-2 pb-4">
          {registers.map((r) => {
            const isOpen = r.status === 'aberto'
            const balance = isOpen ? cashBalance(r, entries) : (r.countedClosingBalance ?? 0)
            const diff = r.difference ?? 0
            return (
              <button
                key={r.id}
                onClick={() => navigate(`/cash-registers/${r.id}`)}
                className={cn('flex items-center gap-3 p-3 rounded-xl border bg-white text-left hover:shadow-sm', isOpen ? 'border-ok/40' : 'border-gray-100')}
              >
                <span className={cn('w-10 h-10 rounded-lg flex items-center justify-center shrink-0', isOpen ? 'bg-ok-bg text-ok' : 'bg-gray-100 text-gray-400')}>
                  {isOpen ? <LockOpen size={18} /> : <Lock size={18} />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="font-data text-body font-medium text-gray-900">{r.code}</span>
                    <Badge variant={isOpen ? 'ok' : 'neutral'} size="sm">{CASH_STATUS_LABEL[r.status]}</Badge>
                  </span>
                  <span className="block text-caption text-gray-400 truncate">
                    {formatDate(r.openedAt)}{r.closedAt ? ` a ${formatDate(r.closedAt)}` : ''}
                    {!isOpen && diff !== 0 ? ` · diferença ${formatCurrency(diff)}` : ''}
                  </span>
                </span>
                <span className="flex flex-col items-end shrink-0">
                  <span className="font-data text-caption text-gray-900 tabular-nums">{formatCurrency(balance)}</span>
                  <span className="text-[10px] text-gray-400">{isOpen ? 'saldo atual' : 'conferido'}</span>
                </span>
                <ChevronRight size={16} className="text-gray-300 shrink-0" />
              </button>
            )
          })}
        </div>
      )}

      <OpenCashModal isOpen={openCash} onClose={() => setOpenCash(false)} onOpened={(r) => navigate(`/cash-registers/${r.id}`)} />
    </motion.div>
  )
}
