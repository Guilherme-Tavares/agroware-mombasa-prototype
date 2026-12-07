import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { useContext, type ReactNode } from 'react'
import { HistoryEmbeddedContext } from './historyContext'
import { cn } from '@/utils/cn'
import Badge from '@/components/ui/Badge.tsx'

// ──────────────────────────────────────────────────────────────────────────────
// Tela de histórico dos registros de operação: pesagens, aplicações,
// abastecimentos, lotação, pertencimento, passagens e transferências.
// Cabeçalho + contagem + busca + alternância "mostrar removidos" + lista.
// Desde a Etapa 4, cada linha abre o detalhe do registro num modal, com
// correção e remoção lógica que desfazem os efeitos da operação.
// ──────────────────────────────────────────────────────────────────────────────

interface HistoryScreenProps {
  title: string
  count: number
  search?: string
  onSearch?: (value: string) => void
  searchPlaceholder?: string
  showRemoved?: boolean
  onToggleRemoved?: () => void
  children: ReactNode
}

export default function HistoryScreen({
  title, count, search, onSearch, searchPlaceholder = 'Buscar...', showRemoved, onToggleRemoved, children,
}: HistoryScreenProps) {
  const navigate = useNavigate()
  const embedded = useContext(HistoryEmbeddedContext)

  return (
    <div className={embedded ? '' : 'max-w-2xl mx-auto'}>
      <div className="flex items-center gap-3 mb-5">
        {!embedded && (
          <button
            onClick={() => navigate(-1)}
            className="flex items-center justify-center w-9 h-9 rounded-full hover:bg-gray-100 active:bg-gray-200 transition-colors text-gray-600 shrink-0"
            aria-label="Voltar"
          >
            <ChevronLeft size={22} />
          </button>
        )}
        <div className="flex-1 min-w-0">
          <h1 className="text-title font-bold text-gray-900">{title}</h1>
          <p className="text-caption text-gray-400">{count} registro{count !== 1 ? 's' : ''} · toque para ver o detalhe</p>
        </div>
      </div>

      {(onSearch || onToggleRemoved) && (
        <div className="flex items-center gap-3 mb-4">
          {onSearch && (
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-gray-200 bg-white text-body text-gray-900 outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
              />
            </div>
          )}
          {onToggleRemoved && (
            <label className="flex items-center gap-2 text-caption text-gray-500 shrink-0 cursor-pointer select-none">
              <input type="checkbox" checked={!!showRemoved} onChange={onToggleRemoved} className="accent-primary w-4 h-4" />
              Mostrar removidos
            </label>
          )}
        </div>
      )}

      {children}
    </div>
  )
}

/** Linha de histórico: abre o detalhe do registro. */
export function HistoryRow({
  icon, primary, secondary, trailing, removed, onClick,
}: {
  icon: ReactNode
  primary: ReactNode
  secondary?: ReactNode
  trailing?: ReactNode
  removed?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-3 p-3 rounded-xl border border-gray-100 bg-white text-left hover:border-gray-200 hover:shadow-sm transition-colors',
        removed && 'opacity-60',
      )}
    >
      <span className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center shrink-0 text-gray-400">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-body font-medium text-gray-900 truncate">{primary}</p>
        {secondary && <p className="text-caption text-gray-400 truncate">{secondary}</p>}
      </div>
      {removed && <Badge variant="neutral" size="sm">Removido</Badge>}
      {trailing}
      <ChevronRight size={16} className="text-gray-300 shrink-0" />
    </button>
  )
}
