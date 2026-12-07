/**
 * Indicador compacto (rótulo, valor e dica) das telas do financeiro. No
 * celular o valor usa fonte menor e quebra linha depois do "R$" em vez de ser cortado: valor
 * financeiro nunca aparece truncado.
 */
export default function Kpi({ label, value, hint, tone, strong, small }: {
  label: string; value: string; hint?: string; tone?: 'in' | 'out' | 'alert'; strong?: boolean; small?: boolean
}) {
  const color = tone === 'in' ? 'text-primary' : tone === 'out' ? 'text-alert-dark' : tone === 'alert' ? 'text-alert' : 'text-gray-900'
  const size = small ? 'text-[11px] sm:text-caption' : 'text-[12px] sm:text-body'
  return (
    <div className={`flex flex-col min-w-0 rounded-xl ${small ? 'p-2' : 'p-2 sm:p-3'} bg-gray-50`}>
      <span className="text-[10px] font-medium uppercase tracking-wide text-gray-400 truncate">{label}</span>
      <span className={`font-data tabular-nums leading-snug ${size} ${strong ? 'font-bold' : 'font-semibold'} ${color}`}>{value.replace(/\u00a0/g, ' ')}</span>
      {hint && <span className="text-[10px] text-gray-400 leading-tight">{hint}</span>}
    </div>
  )
}
