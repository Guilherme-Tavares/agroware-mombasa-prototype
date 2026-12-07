import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { isOpenInterval } from '@/domain/intervals'
import { formatDate } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow } from '@/components/detail/DetailView.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'

/** Detalhe da lotação (RF57): rebanho numa divisão, com período. */
export default function AllocationRecordModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const alloc = useFarmStore((s) => s.allocations.find((a) => a.id === id))
  const allocations = useFarmStore((s) => s.allocations)
  const herd = useFarmStore((s) => s.herds.find((h) => h.id === alloc?.herdId))
  const divisions = useFarmStore((s) => s.divisions)
  const update = useFarmStore((s) => s.updateAllocation)
  const remove = useFarmStore((s) => s.removeAllocation)
  const [f, setF] = useState({ divisionId: '', startDate: '', endDate: '', headCount: '' })

  if (!alloc) return null
  const division = divisions.find((d) => d.id === alloc.divisionId)
  const open = isOpenInterval(alloc)
  // O vínculo anterior que esta lotação encerrou (mesma regra de src/domain/intervals.ts).
  const previous = allocations
    .filter((a) => a.herdId === alloc.herdId && a.id !== alloc.id && a.active !== false && a.endDate === alloc.startDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .at(-1)
  const previousDiv = previous ? divisions.find((d) => d.id === previous.divisionId) : undefined
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const divOptions = divisions
    .filter((d) => d.farmId === division?.farmId && (d.active !== false || d.id === alloc.divisionId))
    .map((d) => ({ value: d.id, label: d.name }))

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Lotação"
      subtitle={`${herd?.name ?? 'Rebanho'} → ${division?.name ?? 'Divisão'}`}
      removed={alloc.active === false}
      canWrite={can.writeHusbandry}
      createdAt={alloc.createdAt}
      updatedAt={alloc.updatedAt}
      view={
        <>
          <DetailRow label="Rebanho" value={herd && <Link to={`/herds/${herd.id}`} className="text-primary hover:underline">{herd.name}</Link>} />
          <DetailRow label="Divisão" value={division && <Link to={`/divisions/${division.id}`} className="text-primary hover:underline">{division.name}</Link>} />
          <DetailRow label="Entrada" value={formatDate(alloc.startDate)} />
          <DetailRow label="Saída" value={alloc.endDate ? formatDate(alloc.endDate) : <Badge variant="ok" size="sm">Lotação atual</Badge>} />
          <DetailRow label="Cabeças na entrada" value={alloc.headCount != null ? String(alloc.headCount) : undefined} mono />
        </>
      }
      onStartEdit={() => setF({
        divisionId: alloc.divisionId,
        startDate: alloc.startDate,
        endDate: alloc.endDate ?? '',
        headCount: alloc.headCount != null ? String(alloc.headCount) : '',
      })}
      editForm={
        <div className="flex flex-col gap-4">
          <Select label="Divisão" value={f.divisionId} options={divOptions} onChange={(e) => set('divisionId', e.target.value)} />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Entrada" type="date" max={todayISO()} value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
            <Input label="Saída" type="date" max={todayISO()} value={f.endDate} onChange={(e) => set('endDate', e.target.value)} helperText="Vazio = lotação atual" />
          </div>
          <Input label="Cabeças na entrada" type="number" min="0" value={f.headCount} onChange={(e) => set('headCount', e.target.value)} />
          <p className="text-caption text-gray-400">A lotação vizinha ligada a esta acompanha a mudança de data.</p>
        </div>
      }
      onSave={() => update(alloc.id, {
        divisionId: f.divisionId,
        startDate: f.startDate,
        endDate: f.endDate || null,
        headCount: f.headCount === '' ? undefined : Number(f.headCount),
      })}
      savedMessage="Lotação corrigida."
      removeDescription={previous
        ? <>A lotação anterior em <strong>{previousDiv?.name ?? 'outra divisão'}</strong>, encerrada por esta, {open ? 'volta a ser a lotação atual do rebanho' : 'passa a ir até o fim desta'}.</>
        : open ? 'O rebanho fica sem lotação.' : 'As demais lotações do rebanho não mudam.'}
      onRemove={() => { remove(alloc.id); return [] }}
      removedMessage="Lotação removida."
    />
  )
}
