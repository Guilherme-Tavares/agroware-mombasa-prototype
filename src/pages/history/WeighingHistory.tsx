import { useMemo, useState } from 'react'
import { Scale } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { formatDate, formatWeight } from '@/utils/format'
import { WEIGHING_METHOD_LABEL } from '@/utils/labels'
import HistoryScreen, { HistoryRow } from '@/components/consult/HistoryScreen.tsx'
import WeighingRecordModal from '@/components/records/WeighingRecord.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

export default function WeighingHistory() {
  const farm      = useFarmStore((s) => s.farm)
  const weighings = useFarmStore((s) => s.weighings)
  const bovines   = useFarmStore((s) => s.bovines)
  const [search, setSearch] = useState('')
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const bovineLabel = (id: string) => {
    const b = bovines.find((x) => x.id === id)
    return b ? `${b.name}${b.earTag ? ` · ${b.earTag}` : ''}` : 'Bovino'
  }
  const inProperty = useMemo(
    () => new Set(bovines.filter((b) => !b.propertyId || b.propertyId === farm?.id).map((b) => b.id)),
    [bovines, farm],
  )

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return weighings
      .filter((w) => inProperty.has(w.bovineId) && (showRemoved || w.active !== false))
      .filter((w) => !q || bovineLabel(w.bovineId).toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weighings, inProperty, search, showRemoved])

  return (
    <HistoryScreen
      title="Pesagens" count={rows.length} search={search} onSearch={setSearch} searchPlaceholder="Buscar por bovino ou brinco..."
      showRemoved={showRemoved} onToggleRemoved={() => setShowRemoved((v) => !v)}
    >
      {rows.length === 0 ? (
        <EmptyState icon={<Scale size={28} />} title="Nenhuma pesagem" description="As pesagens registradas aparecem aqui." />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((w) => (
            <HistoryRow
              key={w.id}
              icon={<Scale size={16} />}
              primary={bovineLabel(w.bovineId)}
              secondary={formatDate(w.date)}
              removed={w.active === false}
              onClick={() => setOpenId(w.id)}
              trailing={<>
                <span className="font-data text-caption text-gray-900 tabular-nums">{formatWeight(w.weightKg)}</span>
                <Badge variant="neutral" size="sm">{WEIGHING_METHOD_LABEL[w.method] ?? w.method}</Badge>
              </>}
            />
          ))}
        </div>
      )}
      <WeighingRecordModal id={openId} onClose={() => setOpenId(null)} />
    </HistoryScreen>
  )
}
