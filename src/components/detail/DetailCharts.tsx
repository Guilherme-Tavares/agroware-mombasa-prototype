import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { formatDate, formatGMD, formatWeight } from '@/utils/format'

// Gráficos pequenos das exibições detalhadas (Etapa 4): evolução de peso do
// bovino e GMD por temporada do rebanho.

const PRIMARY = '#2E7D32'
const AXIS = { fontSize: 10, fill: '#9E9E9E' }

/** Evolução de peso a partir das pesagens (ordem cronológica). */
export function WeightChart({ points }: { points: { date: string; weightKg: number }[] }) {
  const data = [...points]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((p) => ({ ...p, label: format(parseISO(p.date), 'MMM/yy', { locale: ptBR }) }))
  return (
    <ResponsiveContainer width="100%" height={150}>
      <LineChart data={data} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#F5F5F5" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} domain={['dataMin - 20', 'dataMax + 20']} allowDecimals={false} />
        <Tooltip
          formatter={(v) => [formatWeight(Number(v), 1), 'Peso']}
          labelFormatter={(_, payload) => (payload?.[0] ? formatDate(payload[0].payload.date) : '')}
          contentStyle={{ fontSize: 12, borderRadius: 12 }}
        />
        <Line type="monotone" dataKey="weightKg" stroke={PRIMARY} strokeWidth={2} dot={{ r: 2.5, fill: PRIMARY }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}

/** GMD por temporada (ordem cronológica das temporadas). */
export function SeasonGmdChart({ bars }: { bars: { label: string; gmd: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={150}>
      <BarChart data={bars} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#F5F5F5" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={0} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} />
        <Tooltip formatter={(v) => [formatGMD(Number(v)), 'GMD']} contentStyle={{ fontSize: 12, borderRadius: 12 }} cursor={{ fill: '#F5F5F5' }} />
        <Bar dataKey="gmd" fill={PRIMARY} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  )
}
