import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { formatGMD } from '@/utils/format'
import HistoryScreen, { HistoryRow } from '@/components/consult/HistoryScreen.tsx'
import PassageRecordModal from '@/components/records/PassageRecord.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

export default function PassageHistory() {
  const farm     = useFarmStore((s) => s.farm)
  const passages = useFarmStore((s) => s.seasonPassages)
  const herds    = useFarmStore((s) => s.herds)
  const seasons  = useFarmStore((s) => s.seasons)
  const [search, setSearch] = useState('')
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const herdName = (id: string) => herds.find((h) => h.id === id)?.name ?? 'Rebanho'
  const season = (id: string) => seasons.find((s) => s.id === id)
  const inProperty = useMemo(
    () => new Set(herds.filter((h) => !farm || h.farmId === farm.id).map((h) => h.id)),
    [herds, farm],
  )

  // Mais recente primeiro, pela temporada; no mesmo período, pelo rebanho.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return passages
      .filter((p) => inProperty.has(p.herdId) && (showRemoved || p.active !== false))
      .filter((p) => !q || herdName(p.herdId).toLowerCase().includes(q) || (season(p.seasonId)?.name ?? '').toLowerCase().includes(q))
      .sort((a, b) =>
        (season(b.seasonId)?.startDate ?? '').localeCompare(season(a.seasonId)?.startDate ?? '')
        || herdName(a.herdId).localeCompare(herdName(b.herdId)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passages, inProperty, search, showRemoved, seasons])

  return (
    <HistoryScreen
      title="Passagens por temporada (GMD)" count={rows.length} search={search} onSearch={setSearch} searchPlaceholder="Buscar por rebanho ou temporada..."
      showRemoved={showRemoved} onToggleRemoved={() => setShowRemoved((v) => !v)}
    >
      {rows.length === 0 ? (
        <EmptyState icon={<TrendingUp size={28} />} title="Nenhuma passagem" description="O desempenho por temporada aparece aqui." />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((p) => (
            <HistoryRow
              key={p.id}
              icon={<TrendingUp size={16} />}
              primary={herdName(p.herdId)}
              secondary={`${season(p.seasonId)?.name ?? 'Temporada'} · ${p.initialWeight}→${p.finalWeight} kg · ${p.days} dias${p.headCount ? ` · ${p.headCount} cab.` : ''}`}
              removed={p.active === false}
              onClick={() => setOpenId(p.id)}
              trailing={<Badge variant="ok" size="sm">{formatGMD(p.gmd)}</Badge>}
            />
          ))}
        </div>
      )}
      <PassageRecordModal id={openId} onClose={() => setOpenId(null)} />
    </HistoryScreen>
  )
}
