import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'

import { cn } from '@/utils/cn'
import { formatDateTime } from '@/utils/format'
import EmptyState from '@/components/ui/EmptyState.tsx'

// ──────────────────────────────────────────────────────────────────────────────
// Consulta detalhada por registro (Etapa 4, brief §4.1). Peças comuns a todas
// as exibições detalhadas, em página (entidades principais) ou em modal
// (registros de operação):
//  - DetailPage: cabeçalho com voltar, título, subtítulo e selo de situação
//  - DetailSection: cartão com título de seção
//  - DetailRow: par rótulo/valor; valor vazio aparece como "Não informado"
//  - MoreDetails: seção recolhida "Mais detalhes" com os atributos opcionais
//  - RelatedList: registros relacionados, com navegação
//  - AuditFooter: datas de criação e de atualização
// ──────────────────────────────────────────────────────────────────────────────

export const NOT_INFORMED = 'Não informado'

function isEmpty(value: ReactNode): boolean {
  return value === undefined || value === null || value === '' || value === false
}

export function DetailRow({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  const empty = isEmpty(value)
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-gray-100 last:border-0">
      <span className="text-caption text-gray-400 shrink-0">{label}</span>
      <span
        className={cn(
          'text-caption text-right min-w-0 break-words',
          empty ? 'text-gray-300 italic' : 'font-medium text-gray-900',
          mono && !empty && 'font-data tabular-nums',
        )}
      >
        {empty ? NOT_INFORMED : value}
      </span>
    </div>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-3">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400">{children}</p>
      {action}
    </div>
  )
}

export function DetailSection({
  title, action, children, className,
}: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('bg-white rounded-2xl border border-gray-100 shadow-sm p-5', className)}>
      {title && <SectionTitle action={action}>{title}</SectionTitle>}
      {children}
    </section>
  )
}

/** Atributos opcionais (v2.6), recolhidos; os vazios aparecem como "Não informado". */
export function MoreDetails({
  rows, title = 'Mais detalhes', defaultOpen = false, bare = false,
}: { rows: [string, ReactNode][]; title?: string; defaultOpen?: boolean; bare?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const filled = rows.filter(([, v]) => !isEmpty(v)).length
  const body = (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-3 text-left"
        aria-expanded={open}
      >
        <span className="text-[11px] font-semibold uppercase tracking-widest text-gray-400">
          {title} <span className="normal-case tracking-normal font-normal">· {filled} de {rows.length} preenchidos</span>
        </span>
        <ChevronDown size={16} className={cn('text-gray-400 transition-transform', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="pt-2">
              {rows.map(([label, value]) => <DetailRow key={label} label={label} value={value} />)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
  if (bare) return <div className="mt-3 pt-3 border-t border-gray-100">{body}</div>
  return <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">{body}</section>
}

export interface RelatedItem {
  id: string
  icon?: ReactNode
  primary: ReactNode
  secondary?: ReactNode
  trailing?: ReactNode
  onClick?: () => void
  muted?: boolean
}

/** Registros relacionados; cada item com `onClick` abre o detalhe dele. */
export function RelatedList({
  items, empty, maxHeight = true,
}: { items: RelatedItem[]; empty: string; maxHeight?: boolean }) {
  if (items.length === 0) return <p className="text-caption text-gray-400">{empty}</p>
  return (
    <div className={cn('flex flex-col', maxHeight && 'max-h-72 overflow-y-auto -mx-1 px-1')}>
      {items.map((it) => {
        const content = (
          <>
            {it.icon && <span className="text-gray-300 shrink-0">{it.icon}</span>}
            <span className="flex-1 min-w-0">
              <span className="block text-caption text-gray-900 truncate">{it.primary}</span>
              {it.secondary && <span className="block text-[11px] text-gray-400 truncate">{it.secondary}</span>}
            </span>
            {it.trailing && <span className="shrink-0 flex items-center gap-1.5">{it.trailing}</span>}
            {it.onClick && <ChevronRight size={14} className="text-gray-300 shrink-0" />}
          </>
        )
        const cls = cn(
          'flex items-center gap-3 py-2 border-b border-gray-100 last:border-0 text-left',
          it.muted && 'opacity-60',
        )
        return it.onClick ? (
          <button key={it.id} type="button" onClick={it.onClick} className={cn(cls, 'hover:bg-gray-50 -mx-1 px-1 rounded')}>
            {content}
          </button>
        ) : (
          <div key={it.id} className={cls}>{content}</div>
        )
      })}
    </div>
  )
}

/** Datas de criação e de atualização do registro. */
export function AuditFooter({ createdAt, updatedAt, className }: { createdAt?: string; updatedAt?: string; className?: string }) {
  if (!createdAt && !updatedAt) return null
  return (
    <p className={cn('text-[11px] text-gray-400 text-center', className)}>
      {createdAt && <>Criado em {formatDateTime(createdAt)}</>}
      {createdAt && updatedAt && updatedAt !== createdAt && ' · '}
      {updatedAt && updatedAt !== createdAt && <>Atualizado em {formatDateTime(updatedAt)}</>}
    </p>
  )
}

/** Página de detalhe de entidade principal: cabeçalho padronizado e conteúdo. */
export function DetailPage({
  title, subtitle, badge, backTo, actions, footer, children,
}: {
  title: ReactNode
  subtitle?: ReactNode
  badge?: ReactNode
  /** Rota da lista; sem ela, volta no histórico do navegador. */
  backTo?: string
  /** Botões de ação (editar, remover, restaurar), abaixo do conteúdo. */
  actions?: ReactNode
  /** Rodapé de auditoria (`AuditFooter`). */
  footer?: ReactNode
  children: ReactNode
}) {
  const navigate = useNavigate()
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="max-w-xl mx-auto"
    >
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => (backTo ? navigate(backTo) : navigate(-1))}
          className="flex items-center justify-center w-9 h-9 rounded-full hover:bg-gray-100 active:bg-gray-200 transition-colors text-gray-600 shrink-0"
          aria-label="Voltar"
        >
          <ChevronLeft size={22} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-title font-bold text-gray-900 truncate">{title}</h1>
          {subtitle && <p className="text-caption text-gray-400 truncate">{subtitle}</p>}
        </div>
        {badge}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
      {actions && <div className="mt-6 flex gap-3">{actions}</div>}
      {footer && <div className="mt-4 pb-4">{footer}</div>}
    </motion.div>
  )
}

/** Registro não encontrado (removido em definitivo ou link inválido). */
export function DetailNotFound({ icon, title, backTo, backLabel = 'Voltar à lista' }: {
  icon: ReactNode; title: string; backTo: string; backLabel?: string
}) {
  const navigate = useNavigate()
  return (
    <div className="max-w-xl mx-auto">
      <EmptyState
        icon={icon}
        title={title}
        description="O registro pode ter sido removido em definitivo."
        action={{ label: backLabel, onClick: () => navigate(backTo) }}
      />
    </div>
  )
}
