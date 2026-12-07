import { useMemo, useState } from 'react'
import { Droplets } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { formatDate } from '@/utils/format'
import HistoryScreen, { HistoryRow } from '@/components/consult/HistoryScreen.tsx'
import RefillRecordModal from '@/components/records/RefillRecord.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

export default function RefillHistory() {
  const farm        = useFarmStore((s) => s.farm)
  const feedTroughs = useFarmStore((s) => s.feedTroughs)
  const divisions   = useFarmStore((s) => s.divisions)
  const refills     = useFarmStore((s) => s.feedTroughRefills)
  const feeds       = useFarmStore((s) => s.feeds)
  const [search, setSearch] = useState('')
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const troughLabel = (id: string) => feedTroughs.find((t) => t.id === id)?.identifier ?? 'Cocho'
  const feedName = (id: string) => feeds.find((f) => f.id === id)?.name ?? ''

  // Cochos da propriedade ativa, pela divisão. Cocho sem divisão (retirado do
  // mapa) não tem propriedade conhecida e continua aparecendo.
  const inProperty = useMemo(() => {
    const divIds = new Set(divisions.filter((d) => d.farmId === farm?.id).map((d) => d.id))
    const known = new Set(divisions.map((d) => d.id))
    return new Set(feedTroughs.filter((t) => divIds.has(t.divisionId) || !known.has(t.divisionId)).map((t) => t.id))
  }, [divisions, feedTroughs, farm])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return refills
      .filter((r) => inProperty.has(r.troughId) && (showRemoved || r.active !== false))
      .filter((r) => !q || troughLabel(r.troughId).toLowerCase().includes(q) || feedName(r.feedId).toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refills, inProperty, search, showRemoved])

  return (
    <HistoryScreen
      title="Abastecimentos de cocho" count={rows.length} search={search} onSearch={setSearch} searchPlaceholder="Buscar por cocho ou alimento..."
      showRemoved={showRemoved} onToggleRemoved={() => setShowRemoved((v) => !v)}
    >
      {rows.length === 0 ? (
        <EmptyState icon={<Droplets size={28} />} title="Nenhum abastecimento" description="Os abastecimentos registrados aparecem aqui." />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((r) => (
            <HistoryRow
              key={r.id}
              icon={<Droplets size={16} />}
              primary={`Cocho ${troughLabel(r.troughId)}`}
              secondary={`${feedName(r.feedId)} · ${formatDate(r.date)}`}
              removed={r.active === false}
              onClick={() => setOpenId(r.id)}
              trailing={
                <span className="font-data text-caption text-gray-900 tabular-nums text-right">
                  {r.initialKg} kg
                  {r.addedKg != null && <span className="block text-[11px] text-gray-400">+{r.addedKg} kg</span>}
                </span>
              }
            />
          ))}
        </div>
      )}
      <RefillRecordModal id={openId} onClose={() => setOpenId(null)} />
    </HistoryScreen>
  )
}
