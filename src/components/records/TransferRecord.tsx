import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { transferReversalBlockers } from '@/domain/transfer'
import { formatDate } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow } from '@/components/detail/DetailView.tsx'
import Input from '@/components/ui/Input.tsx'
import Textarea from '@/components/ui/Textarea.tsx'

/** Detalhe da transferência de bovino (RF65); exclusiva do produtor. */
export default function TransferRecordModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const transfer = useFarmStore((s) => s.bovineTransfers.find((t) => t.id === id))
  const transfers = useFarmStore((s) => s.bovineTransfers)
  const bovine = useFarmStore((s) => s.bovines.find((b) => b.id === transfer?.bovineId))
  const memberships = useFarmStore((s) => s.memberships)
  const farms = useFarmStore((s) => s.farms)
  const users = useFarmStore((s) => s.users)
  const update = useFarmStore((s) => s.updateBovineTransfer)
  const remove = useFarmStore((s) => s.removeBovineTransfer)
  const [f, setF] = useState({ date: '', reason: '' })

  if (!transfer) return null
  const farmName = (fid: string) => farms.find((x) => x.id === fid)?.name ?? 'Propriedade'
  const user = users.find((u) => u.id === transfer.userId)
  const blockers = transferReversalBlockers(transfer, transfers, bovine, memberships)
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Transferência"
      subtitle={bovine ? `${bovine.name}${bovine.earTag ? ` · ${bovine.earTag}` : ''}` : undefined}
      removed={transfer.active === false}
      canWrite={can.transfer}
      createdAt={transfer.createdAt}
      updatedAt={transfer.updatedAt}
      view={
        <>
          <DetailRow label="Bovino" value={bovine && <Link to={`/bovines/${bovine.id}`} className="text-primary hover:underline">{bovine.name}</Link>} />
          <DetailRow label="Origem" value={farmName(transfer.originPropertyId)} />
          <DetailRow label="Destino" value={farmName(transfer.destinationPropertyId)} />
          <DetailRow label="Data" value={formatDate(transfer.date)} />
          <DetailRow label="Responsável" value={user?.name} />
          <DetailRow label="Motivo" value={transfer.reason} />
        </>
      }
      onStartEdit={() => setF({ date: transfer.date, reason: transfer.reason ?? '' })}
      editForm={
        <div className="flex flex-col gap-4">
          <Input label="Data" type="date" max={todayISO()} value={f.date} onChange={(e) => set('date', e.target.value)} />
          <Textarea label="Motivo" rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} />
          <p className="text-caption text-gray-400">
            O destino não se corrige: para isso, remova a transferência (o bovino volta à origem) e registre outra.
          </p>
        </div>
      }
      onSave={() => update(transfer.id, { date: f.date, reason: f.reason.trim() || undefined })}
      savedMessage="Transferência corrigida."
      removeBlocked={blockers[0]}
      removeDescription={<>O bovino volta para <strong>{farmName(transfer.originPropertyId)}</strong> e, se o rebanho de lá ainda existir, ao rebanho de onde saiu.</>}
      onRemove={() => remove(transfer.id)}
      removedMessage="Transferência desfeita. O bovino voltou à origem."
    />
  )
}
