import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Contact, ChevronRight } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { maskPersonDocument, onlyDigits } from '@/domain/personDocument'
import { formatCurrency } from '@/utils/format'
import { cn } from '@/utils/cn'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import ConsultScreen from '@/components/consult/ConsultScreen.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

/** Consulta de clientes (RF81), com total comprado em vendas confirmadas. */
export default function ClientList() {
  const navigate = useNavigate()
  const farm     = useFarmStore((s) => s.farm)
  const clients  = useFarmStore((s) => s.clients)
  const sales    = useFarmStore((s) => s.sales)
  const { can }  = useAccess()

  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)

  const totals = useMemo(() => {
    const m = new Map<string, number>()
    sales.filter((v) => v.status === 'confirmada' && v.active !== false)
      .forEach((v) => m.set(v.clientId, (m.get(v.clientId) ?? 0) + (v.totalValue ?? 0)))
    return m
  }, [sales])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const qd = onlyDigits(search)
    return clients
      .filter((c) => c.propertyId === farm?.id)
      .filter((c) => (showInactive ? true : c.active !== false))
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.city ?? '').toLowerCase().includes(q) || (!!qd && (c.document ?? '').includes(qd)))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [clients, farm, showInactive, search])

  if (!can.finance) return <AccessDenied title="Clientes" width="wide" />

  return (
    <ConsultScreen
      title="Clientes"
      count={filtered.length}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Buscar por nome, município ou documento..."
      showInactive={showInactive}
      onToggleInactive={() => setShowInactive((v) => !v)}
      onNew={() => navigate('/clients/new')}
      newLabel="Novo cliente"
    >
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Contact size={28} />}
          title={search ? 'Nenhum cliente encontrado' : 'Nenhum cliente'}
          description={search ? 'Ajuste a busca ou inclua inativos.' : 'Cadastre os compradores, ou crie o cliente direto na venda.'}
          action={{ label: 'Novo cliente', onClick: () => navigate('/clients/new') }}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {filtered.map((c) => {
            const inactive = c.active === false
            const total = totals.get(c.id) ?? 0
            return (
              <motion.button
                key={c.id}
                layout
                onClick={() => navigate(`/clients/${c.id}`)}
                className={cn(
                  'flex items-center gap-3 p-3 rounded-xl border bg-white text-left transition-colors',
                  inactive ? 'border-gray-100 opacity-60' : 'border-gray-100 hover:border-gray-200 hover:shadow-sm',
                )}
              >
                <span className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                  <Contact size={18} className="text-gray-400" />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-body font-medium text-gray-900 truncate">{c.name}</span>
                    {inactive && <Badge variant="neutral" size="sm">Inativo</Badge>}
                  </div>
                  <p className="text-caption text-gray-400 truncate">
                    {[c.document ? maskPersonDocument(c.document, c.personType) : null, c.city && c.state ? `${c.city}/${c.state}` : c.city].filter(Boolean).join(' · ') || 'Sem documento'}
                  </p>
                </div>
                {total > 0 && <span className="font-data text-caption text-gray-700 tabular-nums shrink-0">{formatCurrency(total)}</span>}
                <ChevronRight size={16} className="text-gray-300 shrink-0" />
              </motion.button>
            )
          })}
        </div>
      )}
    </ConsultScreen>
  )
}
