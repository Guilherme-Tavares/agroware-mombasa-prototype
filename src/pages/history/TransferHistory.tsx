import { useMemo, useState } from 'react'
import { Truck } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { formatDate } from '@/utils/format'
import HistoryScreen, { HistoryRow } from '@/components/consult/HistoryScreen.tsx'
import TransferRecordModal from '@/components/records/TransferRecord.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

export default function TransferHistory() {
  const activePropertyId = useFarmStore((s) => s.activePropertyId)
  const transfers = useFarmStore((s) => s.bovineTransfers)
  const bovines   = useFarmStore((s) => s.bovines)
  const farms     = useFarmStore((s) => s.farms)
  const [search, setSearch] = useState('')
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const bovineLabel = (id: string) => {
    const b = bovines.find((x) => x.id === id)
    return b ? `${b.name}${b.earTag ? ` · ${b.earTag}` : ''}` : 'Bovino'
  }
  const farmName = (id: string) => farms.find((f) => f.id === id)?.name ?? 'Propriedade'

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return transfers
      .filter((t) => (t.originPropertyId === activePropertyId || t.destinationPropertyId === activePropertyId) && (showRemoved || t.active !== false))
      .filter((t) => !q || bovineLabel(t.bovineId).toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transfers, activePropertyId, search, showRemoved])

  return (
    <HistoryScreen
      title="Transferências de bovino" count={rows.length} search={search} onSearch={setSearch} searchPlaceholder="Buscar por bovino..."
      showRemoved={showRemoved} onToggleRemoved={() => setShowRemoved((v) => !v)}
    >
      {rows.length === 0 ? (
        <EmptyState icon={<Truck size={28} />} title="Nenhuma transferência" description="As transferências entre propriedades aparecem aqui." />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((t) => (
            <HistoryRow
              key={t.id}
              icon={<Truck size={16} />}
              primary={bovineLabel(t.bovineId)}
              secondary={`${farmName(t.originPropertyId)} → ${farmName(t.destinationPropertyId)} · ${formatDate(t.date)}`}
              removed={t.active === false}
              onClick={() => setOpenId(t.id)}
            />
          ))}
        </div>
      )}
      <TransferRecordModal id={openId} onClose={() => setOpenId(null)} />
    </HistoryScreen>
  )
}
