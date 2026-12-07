import { useMemo, useState } from 'react'
import { Link2 } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { isOpenInterval } from '@/domain/intervals'
import { formatDate, formatWeight } from '@/utils/format'
import HistoryScreen, { HistoryRow } from '@/components/consult/HistoryScreen.tsx'
import MembershipRecordModal from '@/components/records/MembershipRecord.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

export default function MembershipHistory() {
  const farm        = useFarmStore((s) => s.farm)
  const memberships = useFarmStore((s) => s.memberships)
  const bovines     = useFarmStore((s) => s.bovines)
  const herds       = useFarmStore((s) => s.herds)
  const [search, setSearch] = useState('')
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const bovineLabel = (id: string) => {
    const b = bovines.find((x) => x.id === id)
    return b ? `${b.name}${b.earTag ? ` · ${b.earTag}` : ''}` : 'Bovino'
  }
  const herdName = (id: string) => herds.find((h) => h.id === id)?.name ?? 'Rebanho'
  // Pertencimentos aos rebanhos da propriedade ativa (o bovino pode ter sido
  // transferido depois; o histórico fica com a propriedade do rebanho).
  const inProperty = useMemo(
    () => new Set(herds.filter((h) => !farm || h.farmId === farm.id).map((h) => h.id)),
    [herds, farm],
  )

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return memberships
      .filter((m) => inProperty.has(m.herdId) && (showRemoved || m.active !== false))
      .filter((m) => !q || bovineLabel(m.bovineId).toLowerCase().includes(q) || herdName(m.herdId).toLowerCase().includes(q))
      .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberships, inProperty, search, showRemoved])

  return (
    <HistoryScreen
      title="Histórico de pertencimento" count={rows.length} search={search} onSearch={setSearch} searchPlaceholder="Buscar por bovino ou rebanho..."
      showRemoved={showRemoved} onToggleRemoved={() => setShowRemoved((v) => !v)}
    >
      {rows.length === 0 ? (
        <EmptyState icon={<Link2 size={28} />} title="Nenhum pertencimento" description="Os vínculos de bovinos a rebanhos aparecem aqui." />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((m) => (
            <HistoryRow
              key={m.id}
              icon={<Link2 size={16} />}
              primary={`${bovineLabel(m.bovineId)} · ${herdName(m.herdId)}`}
              secondary={`${formatDate(m.startDate)}${m.endDate ? ` a ${formatDate(m.endDate)}` : ' até hoje'}${m.entryWeightKg != null ? ` · entrada ${formatWeight(m.entryWeightKg)}` : ''}`}
              removed={m.active === false}
              onClick={() => setOpenId(m.id)}
              trailing={isOpenInterval(m) ? <Badge variant="ok" size="sm">Atual</Badge> : undefined}
            />
          ))}
        </div>
      )}
      <MembershipRecordModal id={openId} onClose={() => setOpenId(null)} />
    </HistoryScreen>
  )
}
