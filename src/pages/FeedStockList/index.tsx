import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { PackagePlus, ChevronRight, AlertTriangle } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { cn } from '@/utils/cn'
import ConsultScreen from '@/components/consult/ConsultScreen.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'
import StockRecordModal from '@/components/records/StockRecord.tsx'

export default function FeedStockList() {
  const navigate = useNavigate()
  const farm     = useFarmStore((s) => s.farm)
  const stocks   = useFarmStore((s) => s.feedStocks)
  const feeds    = useFarmStore((s) => s.feeds)
  const { can }  = useAccess()

  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const feedName = (id: string) => feeds.find((f) => f.id === id)?.name ?? 'Alimento'

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return stocks
      .filter((s) => s.propertyId === farm?.id)
      .filter((s) => (showInactive ? true : s.active !== false))
      .filter((s) => !q || feedName(s.feedId).toLowerCase().includes(q))
      .sort((a, b) => feedName(a.feedId).localeCompare(feedName(b.feedId)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stocks, farm, showInactive, search])

  return (
    <ConsultScreen
      title="Estoque de alimentos"
      count={filtered.length}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Buscar por alimento..."
      showInactive={showInactive}
      onToggleInactive={() => setShowInactive((v) => !v)}
      onNew={can.writeHusbandry ? () => navigate('/feed-stock/new') : undefined}
      newLabel="Entrada"
    >
      {filtered.length === 0 ? (
        <EmptyState
          icon={<PackagePlus size={28} />}
          title={search ? 'Nenhum estoque encontrado' : 'Nenhum estoque'}
          description={search ? 'Ajuste a busca.' : 'Registre entradas de estoque de alimentos.'}
          action={can.writeHusbandry ? { label: 'Registrar entrada', onClick: () => navigate('/feed-stock/new') } : undefined}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {filtered.map((s) => {
            const low = s.quantity <= s.minimumStock
            return (
              <motion.button
                key={s.id}
                layout
                onClick={() => setOpenId(s.id)}
                className="flex items-center gap-3 p-3 rounded-xl border border-gray-100 bg-white text-left hover:border-gray-200 hover:shadow-sm transition-colors"
              >
                <span className={cn('w-10 h-10 rounded-lg flex items-center justify-center shrink-0', low ? 'bg-alert-bg text-alert-dark' : 'bg-gray-100 text-gray-400')}>
                  {low ? <AlertTriangle size={18} /> : <PackagePlus size={18} />}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-body font-medium text-gray-900 truncate">{feedName(s.feedId)}</p>
                  <p className="text-caption text-gray-400 truncate">Mínimo: {s.minimumStock} {s.unit}</p>
                </div>
                {low && <Badge variant="alert" size="sm">Baixo</Badge>}
                <span className="font-data text-caption text-gray-900 tabular-nums shrink-0">{s.quantity} {s.unit}</span>
                <ChevronRight size={16} className="text-gray-300 shrink-0" />
              </motion.button>
            )
          })}
        </div>
      )}
      <StockRecordModal kind="feed" id={openId} onClose={() => setOpenId(null)} />
    </ConsultScreen>
  )
}
