import { useMemo, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { isOpenInterval } from '@/domain/intervals'
import { formatDate } from '@/utils/format'
import HistoryScreen, { HistoryRow } from '@/components/consult/HistoryScreen.tsx'
import AllocationRecordModal from '@/components/records/AllocationRecord.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

export default function AllocationHistory() {
  const farm        = useFarmStore((s) => s.farm)
  const allocations = useFarmStore((s) => s.allocations)
  const herds       = useFarmStore((s) => s.herds)
  const divisions   = useFarmStore((s) => s.divisions)
  const [search, setSearch] = useState('')
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const herdName = (id: string) => herds.find((h) => h.id === id)?.name ?? 'Rebanho'
  const divName = (id: string) => divisions.find((d) => d.id === id)?.name ?? 'Divisão'
  const inProperty = useMemo(
    () => new Set(divisions.filter((d) => !farm || d.farmId === farm.id).map((d) => d.id)),
    [divisions, farm],
  )

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allocations
      .filter((a) => inProperty.has(a.divisionId) && (showRemoved || a.active !== false))
      .filter((a) => !q || herdName(a.herdId).toLowerCase().includes(q) || divName(a.divisionId).toLowerCase().includes(q))
      .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allocations, inProperty, search, showRemoved])

  return (
    <HistoryScreen
      title="Histórico de lotação" count={rows.length} search={search} onSearch={setSearch} searchPlaceholder="Buscar por rebanho ou divisão..."
      showRemoved={showRemoved} onToggleRemoved={() => setShowRemoved((v) => !v)}
    >
      {rows.length === 0 ? (
        <EmptyState icon={<ArrowLeftRight size={28} />} title="Nenhuma lotação" description="As lotações registradas aparecem aqui." />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((a) => (
            <HistoryRow
              key={a.id}
              icon={<ArrowLeftRight size={16} />}
              primary={`${herdName(a.herdId)} → ${divName(a.divisionId)}`}
              secondary={`${formatDate(a.startDate)}${a.endDate ? ` a ${formatDate(a.endDate)}` : ' até hoje'}${a.headCount != null ? ` · ${a.headCount} cab.` : ''}`}
              removed={a.active === false}
              onClick={() => setOpenId(a.id)}
              trailing={isOpenInterval(a) ? <Badge variant="ok" size="sm">Atual</Badge> : undefined}
            />
          ))}
        </div>
      )}
      <AllocationRecordModal id={openId} onClose={() => setOpenId(null)} />
    </HistoryScreen>
  )
}
