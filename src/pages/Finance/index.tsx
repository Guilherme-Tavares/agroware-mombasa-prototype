import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ChevronLeft, Lock, LockOpen, Plus, Receipt, Wallet, BarChart3, Archive } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { cashBalance, projectedBalance, registersNewestFirst } from '@/domain/cash'
import { entryState, openRegisterOf, type EntryState } from '@/domain/finance'
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format'
import { ENTRY_ORIGIN_LABEL, ENTRY_STATE_LABEL, labelOptions } from '@/utils/labels'
import { todayISO } from '@/utils/dates'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'
import SegmentedTabs from '@/components/consult/SegmentedTabs.tsx'
import { CloseCashModal, OpenCashModal } from '@/components/finance/CashModals.tsx'
import EntryModal, { ManualEntryModal } from '@/components/finance/EntryModal.tsx'
import EntryRow from '@/components/finance/EntryRow.tsx'
import Kpi from '@/components/finance/Kpi.tsx'
import type { CashRegister } from '@/types/domain'

/**
 * Caixa e lançamentos (brief §9.2, §9.5; RF79, RF82): indicador do caixa
 * atual com saldo e previsão, abertura e fechamento, novo lançamento manual e
 * a lista de lançamentos com filtros e totais. Vencidos aparecem em destaque.
 */
export default function Finance() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { can } = useAccess()
  const pid = useFarmStore((s) => s.activePropertyId)
  const allEntries = useFarmStore((s) => s.financialEntries)
  const allRegisters = useFarmStore((s) => s.cashRegisters)

  const [type, setType] = useState('todos')
  const [origin, setOrigin] = useState('')
  const [state, setState] = useState(params.get('state') ?? '')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [registerId, setRegisterId] = useState('')
  const [entryId, setEntryId] = useState<string | null>(params.get('entry'))
  const [openCash, setOpenCash] = useState(false)
  const [closing, setClosing] = useState<CashRegister | null>(null)
  const [newEntry, setNewEntry] = useState(false)

  const today = todayISO()
  const entries = useMemo(() => allEntries.filter((e) => e.propertyId === pid && e.active !== false), [allEntries, pid])
  const registers = registersNewestFirst(allRegisters, pid ?? '')
  const open = openRegisterOf(allRegisters, pid ?? '')
  const lastClosed = registers.find((r) => r.status === 'fechado')

  const withState = useMemo(
    () => entries.map((e) => ({ e, st: entryState(e, entries, today) as EntryState })),
    [entries, today],
  )
  const receivable = withState.filter((x) => x.e.status === 'pendente' && x.e.type === 'entrada').reduce((s, x) => s + x.e.amount, 0)
  const payable = withState.filter((x) => x.e.status === 'pendente' && x.e.type === 'saida').reduce((s, x) => s + x.e.amount, 0)
  const overdueCount = withState.filter((x) => x.st === 'vencido').length

  const filtered = withState
    .filter((x) => type === 'todos' || x.e.type === type)
    .filter((x) => !origin || x.e.origin === origin)
    .filter((x) => !state || x.st === state)
    .filter((x) => !from || x.e.accrualDate >= from)
    .filter((x) => !to || x.e.accrualDate <= to)
    .filter((x) => !registerId || x.e.cashRegisterId === registerId)
    .sort((a, b) => (Number(b.st === 'vencido') - Number(a.st === 'vencido'))
      || (b.e.settledAt ?? b.e.dueDate ?? b.e.accrualDate).localeCompare(a.e.settledAt ?? a.e.dueDate ?? a.e.accrualDate)
      || (b.e.createdAt ?? '').localeCompare(a.e.createdAt ?? ''))
  const counted = filtered.filter((x) => x.st !== 'cancelado')
  const totalIn = counted.filter((x) => x.e.type === 'entrada').reduce((s, x) => s + x.e.amount, 0)
  const totalOut = counted.filter((x) => x.e.type === 'saida').reduce((s, x) => s + x.e.amount, 0)
  const anyFilter = type !== 'todos' || origin || state || from || to || registerId

  if (!can.finance) return <AccessDenied title="Caixa e lançamentos" width="wide" />

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate(-1)} aria-label="Voltar" className="flex items-center justify-center w-9 h-9 rounded-full hover:bg-gray-100 text-gray-600 shrink-0">
          <ChevronLeft size={22} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-title font-bold text-gray-900">Caixa e lançamentos</h1>
          <p className="text-caption text-gray-400">{entries.length} lançamento{entries.length !== 1 ? 's' : ''}</p>
        </div>
        <button onClick={() => setNewEntry(true)} aria-label="Novo lançamento" className="flex items-center gap-1.5 px-3 h-9 rounded-xl bg-primary text-white text-button hover:bg-primary-dark shrink-0">
          <Plus size={16} /><span className="hidden sm:inline">Novo lançamento</span>
        </button>
      </div>

      {/* Indicador do caixa atual */}
      <section data-testid="cash-indicator" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-4">
        {open ? (
          <>
            <div className="flex items-center justify-between gap-3 mb-4">
              <button onClick={() => navigate(`/cash-registers/${open.id}`)} className="flex items-center gap-2 min-w-0 text-left">
                <span className="w-9 h-9 rounded-lg bg-ok-bg text-ok flex items-center justify-center shrink-0"><LockOpen size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-body font-semibold text-gray-900">Caixa {open.code}</span>
                  <span className="block text-[11px] text-gray-400 truncate">Aberto em {formatDateTime(open.openedAt)}</span>
                </span>
              </button>
              <Badge variant="ok">Aberto</Badge>
            </div>
            <div className="grid grid-cols-3 gap-2 mb-4">
              <Kpi label="Saldo inicial" value={formatCurrency(open.openingBalance)} />
              <Kpi label="Saldo atual" value={formatCurrency(cashBalance(open, entries))} strong />
              <Kpi label="Previsão" value={formatCurrency(projectedBalance(open, entries))} hint="com pendentes" />
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" icon={<Lock size={15} />} onClick={() => setClosing(open)} fullWidth>Fechar caixa</Button>
              <Button variant="ghost" icon={<Archive size={15} />} onClick={() => navigate('/cash-registers')}>Caixas</Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 mb-3">
              <span className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-lg bg-gray-100 text-gray-500 flex items-center justify-center"><Lock size={16} /></span>
                <span>
                  <span className="block text-body font-semibold text-gray-900">Nenhum caixa aberto</span>
                  <span className="block text-[11px] text-gray-400">
                    {lastClosed ? `Último: ${lastClosed.code}, fechado em ${formatDate(lastClosed.closedAt ?? lastClosed.updatedAt ?? '')} com ${formatCurrency(lastClosed.countedClosingBalance ?? 0)}` : 'Abra o caixa para liquidar lançamentos.'}
                  </span>
                </span>
              </span>
              <Badge variant="neutral">Fechado</Badge>
            </div>
            <p className="text-caption text-gray-500 mb-4">Sem caixa aberto, vendas e despesas entram como pendentes e podem ser liquidadas depois.</p>
            <div className="flex gap-2">
              <Button icon={<LockOpen size={15} />} onClick={() => setOpenCash(true)} fullWidth>Abrir caixa</Button>
              <Button variant="ghost" icon={<Archive size={15} />} onClick={() => navigate('/cash-registers')}>Caixas</Button>
            </div>
          </>
        )}
      </section>

      <div className="grid grid-cols-3 gap-2 mb-4 bg-white rounded-2xl border border-gray-100 shadow-sm p-2">
        <Kpi label="A receber" value={formatCurrency(receivable)} tone="in" />
        <Kpi label="A pagar" value={formatCurrency(payable)} tone="out" />
        <button type="button" onClick={() => setState(state === 'vencido' ? '' : 'vencido')} className="text-left">
          <Kpi label="Vencidos" value={String(overdueCount)} tone={overdueCount ? 'alert' : undefined} hint={state === 'vencido' ? 'filtrando' : 'ver'} />
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <Button size="sm" variant="secondary" icon={<BarChart3 size={14} />} onClick={() => navigate('/reports/cash-flow')}>Fluxo de caixa</Button>
        <Button size="sm" variant="secondary" icon={<Receipt size={14} />} onClick={() => navigate('/sales')}>Vendas</Button>
        <Button size="sm" variant="secondary" icon={<Wallet size={14} />} onClick={() => navigate('/expenses')}>Despesas</Button>
      </div>

      {/* Filtros */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 mb-4 flex flex-col gap-3">
        <SegmentedTabs
          value={type}
          onChange={setType}
          options={[{ value: 'todos', label: 'Todos' }, { value: 'entrada', label: 'Entradas' }, { value: 'saida', label: 'Saídas' }]}
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Select label="Origem" value={origin} placeholder="" options={[{ value: '', label: 'Todas' }, ...labelOptions(ENTRY_ORIGIN_LABEL)]} onChange={(e) => setOrigin(e.target.value)} />
          <Select label="Situação" value={state} placeholder="" options={[{ value: '', label: 'Todas' }, ...labelOptions(ENTRY_STATE_LABEL)]} onChange={(e) => setState(e.target.value)} />
          <Select label="Caixa" value={registerId} placeholder="" options={[{ value: '', label: 'Todos' }, ...registers.map((r) => ({ value: r.id, label: r.code }))]} onChange={(e) => setRegisterId(e.target.value)} />
          <Input label="Competência de" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="até" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          {anyFilter && (
            <div className="flex items-end">
              <Button size="sm" variant="ghost" onClick={() => { setType('todos'); setOrigin(''); setState(''); setFrom(''); setTo(''); setRegisterId('') }}>Limpar filtros</Button>
            </div>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 pt-1" data-testid="entry-totals">
          <Kpi label="Entradas" value={formatCurrency(totalIn)} tone="in" small />
          <Kpi label="Saídas" value={formatCurrency(totalOut)} tone="out" small />
          <Kpi label="Resultado" value={formatCurrency(totalIn - totalOut)} small strong />
        </div>
        <p className="text-[11px] text-gray-400">Totais dos {counted.length} lançamentos filtrados, sem os cancelados.</p>
      </section>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Wallet size={28} />}
          title={anyFilter ? 'Nenhum lançamento com esses filtros' : 'Nenhum lançamento'}
          description={anyFilter ? 'Ajuste os filtros.' : 'Vendas, despesas e aquisições geram lançamentos; você também pode lançar manualmente.'}
          action={{ label: 'Novo lançamento', onClick: () => setNewEntry(true) }}
        />
      ) : (
        <div className="flex flex-col gap-2 pb-4">
          {filtered.map((x) => <EntryRow key={x.e.id} entry={x.e} state={x.st} onClick={() => setEntryId(x.e.id)} />)}
        </div>
      )}

      <OpenCashModal isOpen={openCash} onClose={() => setOpenCash(false)} />
      <CloseCashModal register={closing} onClose={() => setClosing(null)} />
      <ManualEntryModal isOpen={newEntry} onClose={() => setNewEntry(false)} />
      <EntryModal entryId={entryId} onClose={() => setEntryId(null)} />
    </motion.div>
  )
}
