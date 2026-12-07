import { useMemo, useState } from 'react'
import { Syringe } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { formatDate } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import HistoryScreen, { HistoryRow } from '@/components/consult/HistoryScreen.tsx'
import ApplicationRecordModal from '@/components/records/ApplicationRecord.tsx'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'

export default function ApplicationHistory() {
  const farm         = useFarmStore((s) => s.farm)
  const applications = useFarmStore((s) => s.medicationApplications)
  const bovines      = useFarmStore((s) => s.bovines)
  const medications  = useFarmStore((s) => s.medications)
  const [search, setSearch] = useState('')
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const bovineLabel = (id: string) => {
    const b = bovines.find((x) => x.id === id)
    return b ? `${b.name}${b.earTag ? ` · ${b.earTag}` : ''}` : 'Bovino'
  }
  const medName = (id: string) => medications.find((m) => m.id === id)?.commercialName ?? 'Medicamento'
  const inProperty = useMemo(
    () => new Set(bovines.filter((b) => !b.propertyId || b.propertyId === farm?.id).map((b) => b.id)),
    [bovines, farm],
  )
  const today = todayISO()

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return applications
      .filter((a) => inProperty.has(a.bovineId) && (showRemoved || a.active !== false))
      .filter((a) => !q || bovineLabel(a.bovineId).toLowerCase().includes(q) || medName(a.medicationId).toLowerCase().includes(q))
      .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applications, inProperty, search, showRemoved])

  return (
    <HistoryScreen
      title="Aplicações de medicamento" count={rows.length} search={search} onSearch={setSearch} searchPlaceholder="Buscar por bovino ou medicamento..."
      showRemoved={showRemoved} onToggleRemoved={() => setShowRemoved((v) => !v)}
    >
      {rows.length === 0 ? (
        <EmptyState icon={<Syringe size={28} />} title="Nenhuma aplicação" description="As aplicações registradas aparecem aqui." />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((a) => (
            <HistoryRow
              key={a.id}
              icon={<Syringe size={16} />}
              primary={bovineLabel(a.bovineId)}
              secondary={`${medName(a.medicationId)} · ${formatDate(a.appliedAt.slice(0, 10))}`}
              removed={a.active === false}
              onClick={() => setOpenId(a.id)}
              trailing={<>
                {a.active !== false && a.withdrawalEndDate && today < a.withdrawalEndDate && <Badge variant="warning" size="sm">Carência</Badge>}
                <span className="font-data text-caption text-gray-900 tabular-nums">{a.dose} {a.doseUnit}</span>
              </>}
            />
          ))}
        </div>
      )}
      <ApplicationRecordModal id={openId} onClose={() => setOpenId(null)} />
    </HistoryScreen>
  )
}
