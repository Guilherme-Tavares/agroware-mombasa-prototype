import { useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { useFarmStore } from '@/store/useFarmStore'
import { cashFlowByOrigin, expenseOutflowByCategory, monthlyCashFlow, pendingInPeriod } from '@/domain/cashFlow'
import { formatCurrency } from '@/utils/format'
import { ENTRY_ORIGIN_LABEL } from '@/utils/labels'
import { downloadCsv } from '@/utils/csv'
import { todayISO } from '@/utils/dates'
import ReportScreen, { ReportFilters } from '@/components/report/ReportScreen.tsx'
import Kpi from '@/components/finance/Kpi.tsx'
import Input from '@/components/ui/Input.tsx'

// Fluxo de caixa (RF83), regime de caixa: o realizado é o que foi liquidado, na
// data da liquidação (src/domain/cashFlow.ts). Pendentes com vencimento no
// período aparecem à parte, como previsão.

// Entrada: verde da marca; saída: laranja. Par validado para daltonismo
// (skill dataviz, validate_palette: CVD ΔE 9,8; normal 29,4). O laranja tem
// contraste < 3:1 com o fundo, por isso a legenda e a tabela mensal.
const INFLOW = '#2E7D32'
const OUTFLOW = '#F57C00'
const AXIS = { fontSize: 10, fill: '#9E9E9E' }

const money = (v: number) => v.toFixed(2).replace('.', ',')
const monthLabel = (m: string, pattern = 'MMM/yy') => format(parseISO(`${m}-01`), pattern, { locale: ptBR })
const compact = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)} mil` : String(Math.round(v)))

export default function CashFlowReport() {
  const farm = useFarmStore((s) => s.farm)
  const pid = useFarmStore((s) => s.activePropertyId)
  const allEntries = useFarmStore((s) => s.financialEntries)
  const expenses = useFarmStore((s) => s.expenses)
  const categories = useFarmStore((s) => s.expenseCategories)

  const today = todayISO()
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`)
  const [to, setTo] = useState(today)
  const valid = !!from && !!to && from <= to

  const entries = useMemo(() => allEntries.filter((e) => e.propertyId === pid), [allEntries, pid])
  const months = useMemo(() => (valid ? monthlyCashFlow(entries, from, to) : []), [entries, from, to, valid])
  const byOrigin = useMemo(() => (valid ? cashFlowByOrigin(entries, from, to) : []), [entries, from, to, valid])
  const byCategory = useMemo(
    () => (valid ? expenseOutflowByCategory(entries, expenses, categories, from, to) : []),
    [entries, expenses, categories, from, to, valid],
  )
  const pending = valid ? pendingInPeriod(entries, from, to) : { receivable: 0, payable: 0 }

  const inflow = months.reduce((s, m) => s + m.inflow, 0)
  const outflow = months.reduce((s, m) => s + m.outflow, 0)
  const chart = months.map((m) => ({ ...m, label: monthLabel(m.month) }))
  const empty = inflow === 0 && outflow === 0

  function handleExport() {
    const rows: string[][] = months.map((m) => [monthLabel(m.month, 'MM/yyyy'), money(m.inflow), money(m.outflow), money(m.net), money(m.cumulative)])
    rows.push(['TOTAL', money(inflow), money(outflow), money(inflow - outflow), ''])
    rows.push([])
    rows.push(['Por origem', 'Entradas (R$)', 'Saídas (R$)', '', ''])
    byOrigin.forEach((o) => rows.push([ENTRY_ORIGIN_LABEL[o.origin], money(o.inflow), money(o.outflow), '', '']))
    rows.push([])
    rows.push(['Despesas por categoria', 'Saídas (R$)', '', '', ''])
    byCategory.forEach((c) => rows.push([c.name, money(c.amount), '', '', '']))
    rows.push([])
    rows.push(['Pendentes no período', 'A receber (R$)', 'A pagar (R$)', '', ''])
    rows.push(['', money(pending.receivable), money(pending.payable), '', ''])
    downloadCsv(`fluxo_de_caixa_${from}_a_${to}`, ['Mês', 'Entradas (R$)', 'Saídas (R$)', 'Saldo do mês (R$)', 'Acumulado (R$)'], rows)
  }

  return (
    <ReportScreen title="Fluxo de caixa" subtitle={farm?.name} onExport={handleExport} exportDisabled={!valid || empty}>
      <ReportFilters>
        <div className="grid grid-cols-2 gap-3">
          <Input label="De" type="date" max={to} value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="Até" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <p className="text-[11px] text-gray-400">Realizado pela data de liquidação. Estornos contam como movimento inverso.</p>
      </ReportFilters>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-2 mb-4 flex flex-col gap-2" data-testid="cash-flow-kpis">
        <div className="grid grid-cols-3 gap-2">
          <Kpi label="Entradas" value={formatCurrency(inflow)} tone="in" />
          <Kpi label="Saídas" value={formatCurrency(outflow)} tone="out" />
          <Kpi label="Resultado" value={formatCurrency(inflow - outflow)} strong />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Kpi label="A receber" value={formatCurrency(pending.receivable)} hint="pendente, vence no período" />
          <Kpi label="A pagar" value={formatCurrency(pending.payable)} hint="pendente, vence no período" />
        </div>
      </div>

      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-4">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400 mb-3">Entradas e saídas por mês</p>
        {empty ? (
          <p className="text-caption text-gray-400 py-8 text-center">Nenhum lançamento liquidado no período.</p>
        ) : (
          <div data-testid="cash-flow-chart">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={chart} margin={{ top: 6, right: 8, left: -6, bottom: 0 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F5F5F5" vertical={false} />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={12} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={compact} width={48} />
                <Tooltip
                  formatter={(v, name) => [formatCurrency(Number(v)), name]}
                  contentStyle={{ fontSize: 12, borderRadius: 12 }}
                  cursor={{ fill: '#F5F5F5' }}
                />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: '#616161' }} />
                <Bar dataKey="inflow" name="Entradas" fill={INFLOW} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                <Bar dataKey="outflow" name="Saídas" fill={OUTFLOW} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-4">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400 mb-3">Mês a mês</p>
        <div className="overflow-x-auto">
          <table className="w-full text-caption">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-gray-400">
                <th className="text-left font-medium py-1.5">Mês</th>
                <th className="text-right font-medium py-1.5">Entradas</th>
                <th className="text-right font-medium py-1.5">Saídas</th>
                <th className="text-right font-medium py-1.5">Saldo</th>
                <th className="text-right font-medium py-1.5">Acumulado</th>
              </tr>
            </thead>
            <tbody className="font-data tabular-nums">
              {months.map((m) => (
                <tr key={m.month} className="border-t border-gray-100">
                  <td className="py-1.5 font-sans text-gray-600">{monthLabel(m.month)}</td>
                  <td className="py-1.5 text-right text-gray-900">{formatCurrency(m.inflow)}</td>
                  <td className="py-1.5 text-right text-gray-900">{formatCurrency(m.outflow)}</td>
                  <td className={`py-1.5 text-right ${m.net < 0 ? 'text-alert-dark' : 'text-gray-900'}`}>{formatCurrency(m.net)}</td>
                  <td className={`py-1.5 text-right ${m.cumulative < 0 ? 'text-alert-dark' : 'text-gray-900'}`}>{formatCurrency(m.cumulative)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid sm:grid-cols-2 gap-4 pb-4">
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400 mb-3">Por origem</p>
          {byOrigin.length === 0 ? <p className="text-caption text-gray-400">Sem movimento.</p> : byOrigin.map((o) => (
            <div key={o.origin} className="flex items-center justify-between gap-3 py-2 border-b border-gray-100 last:border-0">
              <span className="text-caption text-gray-600">{ENTRY_ORIGIN_LABEL[o.origin]}</span>
              <span className="font-data text-caption tabular-nums text-right">
                {o.inflow > 0 && <span className="block text-gray-900">+ {formatCurrency(o.inflow)}</span>}
                {o.outflow > 0 && <span className="block text-gray-900">− {formatCurrency(o.outflow)}</span>}
              </span>
            </div>
          ))}
        </section>
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400 mb-3">Despesas por categoria</p>
          {byCategory.length === 0 ? <p className="text-caption text-gray-400">Nenhuma despesa paga no período.</p> : byCategory.map((c) => (
            <div key={c.categoryId} className="flex items-center justify-between gap-3 py-2 border-b border-gray-100 last:border-0">
              <span className="text-caption text-gray-600 truncate">{c.name}</span>
              <span className="font-data text-caption text-gray-900 tabular-nums">{formatCurrency(c.amount)}</span>
            </div>
          ))}
        </section>
      </div>
    </ReportScreen>
  )
}
