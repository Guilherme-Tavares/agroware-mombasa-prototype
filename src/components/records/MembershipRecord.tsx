import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { isOpenInterval } from '@/domain/intervals'
import { formatDate, formatWeight } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow } from '@/components/detail/DetailView.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Input from '@/components/ui/Input.tsx'

/** Detalhe do pertencimento (RF58): bovino num rebanho, com período. */
export default function MembershipRecordModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const membership = useFarmStore((s) => s.memberships.find((m) => m.id === id))
  const memberships = useFarmStore((s) => s.memberships)
  const bovine = useFarmStore((s) => s.bovines.find((b) => b.id === membership?.bovineId))
  const herds = useFarmStore((s) => s.herds)
  const update = useFarmStore((s) => s.updateMembership)
  const remove = useFarmStore((s) => s.removeMembership)
  const [f, setF] = useState({ startDate: '', endDate: '', entryWeight: '' })

  if (!membership) return null
  const herd = herds.find((h) => h.id === membership.herdId)
  const open = isOpenInterval(membership)
  const previous = memberships
    .filter((m) => m.bovineId === membership.bovineId && m.id !== membership.id && m.active !== false && m.endDate === membership.startDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .at(-1)
  const previousHerd = previous ? herds.find((h) => h.id === previous.herdId) : undefined
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const departed = bovine && bovine.status !== 'ativo'

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Pertencimento"
      subtitle={`${bovine?.name ?? 'Bovino'} · ${herd?.name ?? 'Rebanho'}`}
      removed={membership.active === false}
      canWrite={can.writeHusbandry}
      createdAt={membership.createdAt}
      updatedAt={membership.updatedAt}
      view={
        <>
          <DetailRow label="Bovino" value={bovine && <Link to={`/bovines/${bovine.id}`} className="text-primary hover:underline">{bovine.name}{bovine.earTag ? ` · ${bovine.earTag}` : ''}</Link>} />
          <DetailRow label="Rebanho" value={herd && <Link to={`/herds/${herd.id}`} className="text-primary hover:underline">{herd.name}</Link>} />
          <DetailRow label="Entrada" value={formatDate(membership.startDate)} />
          <DetailRow label="Saída" value={membership.endDate ? formatDate(membership.endDate) : <Badge variant="ok" size="sm">Rebanho atual</Badge>} />
          <DetailRow label="Peso na entrada" value={membership.entryWeightKg != null ? formatWeight(membership.entryWeightKg) : undefined} mono />
        </>
      }
      onStartEdit={() => setF({
        startDate: membership.startDate,
        endDate: membership.endDate ?? '',
        entryWeight: membership.entryWeightKg != null ? String(membership.entryWeightKg) : '',
      })}
      editForm={
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <Input label="Entrada" type="date" max={todayISO()} value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
            <Input label="Saída" type="date" max={todayISO()} value={f.endDate} onChange={(e) => set('endDate', e.target.value)} helperText="Vazio = rebanho atual" />
          </div>
          <Input label="Peso na entrada (kg)" type="number" min="0" step="0.1" value={f.entryWeight} onChange={(e) => set('entryWeight', e.target.value)} />
          <p className="text-caption text-gray-400">O pertencimento vizinho ligado a este acompanha a mudança de data; o rebanho atual do bovino é recalculado.</p>
        </div>
      }
      onSave={() => update(membership.id, {
        startDate: f.startDate,
        endDate: f.endDate || null,
        entryWeightKg: f.entryWeight === '' ? undefined : Number(f.entryWeight),
      })}
      savedMessage="Pertencimento corrigido."
      removeDescription={previous
        ? <>O pertencimento anterior em <strong>{previousHerd?.name ?? 'outro rebanho'}</strong>, encerrado por este,{' '}
            {open && !departed ? 'volta a valer: o bovino retorna a esse rebanho.' : 'passa a ir até o fim deste.'}</>
        : open && !departed ? 'O bovino fica sem rebanho.' : 'Os demais pertencimentos do bovino não mudam.'}
      onRemove={() => { remove(membership.id); return [] }}
      removedMessage="Pertencimento removido."
    />
  )
}
