import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { troughRefillChain } from '@/domain/refill'
import { formatDate, formatWeight } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow } from '@/components/detail/DetailView.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'

/** Detalhe do abastecimento de cocho (RF56): corrigir ou remover acerta o estoque e o estado do cocho. */
export default function RefillRecordModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const refill = useFarmStore((s) => s.feedTroughRefills.find((r) => r.id === id))
  const refills = useFarmStore((s) => s.feedTroughRefills)
  const trough = useFarmStore((s) => s.feedTroughs.find((t) => t.id === refill?.troughId))
  const division = useFarmStore((s) => s.divisions.find((d) => d.id === trough?.divisionId))
  const feeds = useFarmStore((s) => s.feeds)
  const update = useFarmStore((s) => s.updateFeedTroughRefill)
  const remove = useFarmStore((s) => s.removeFeedTroughRefill)
  const [f, setF] = useState({ date: '', initialKg: '', feedId: '', rate: '' })

  if (!refill) return null
  const feed = feeds.find((x) => x.id === refill.feedId)
  const chain = troughRefillChain(refills, refill.troughId)
  const isLatest = chain.at(-1)?.id === refill.id
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const feedOptions = feeds
    .filter((x) => x.id === refill.feedId || (x.active !== false && (!x.propertyId || x.propertyId === division?.farmId)))
    .map((x) => ({ value: x.id, label: x.name }))

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Abastecimento"
      subtitle={trough ? `Cocho ${trough.identifier}${division ? ` · ${division.name}` : ''}` : undefined}
      removed={refill.active === false}
      canWrite={can.writeHusbandry}
      createdAt={refill.createdAt}
      updatedAt={refill.updatedAt}
      view={
        <>
          <DetailRow label="Cocho" value={trough && <Link to={`/feed-troughs/${trough.id}`} className="text-primary hover:underline">{trough.identifier}</Link>} />
          <DetailRow label="Alimento" value={feed && <Link to={`/feeds/${feed.id}`} className="text-primary hover:underline">{feed.name}</Link>} />
          <DetailRow label="Data" value={formatDate(refill.date)} />
          <DetailRow label="Total no cocho após abastecer" value={formatWeight(refill.initialKg)} mono />
          <DetailRow label="Colocado (debitado do estoque)" value={refill.addedKg != null ? formatWeight(refill.addedKg) : undefined} mono />
          <DetailRow label="Consumo" value={refill.consumptionRate != null ? `${refill.consumptionRate} kg/dia` : undefined} mono />
          <DetailRow
            label={isLatest ? 'Situação' : 'Restava no próximo abastecimento'}
            value={isLatest
              ? <Badge variant="ok" size="sm">Abastecimento atual do cocho</Badge>
              : <span className="inline-flex items-center gap-2">{formatWeight(refill.remainingKg)}{refill.depleted && <Badge variant="alert" size="sm">Esgotou</Badge>}</span>}
          />
        </>
      }
      onStartEdit={() => setF({
        date: refill.date,
        initialKg: String(refill.initialKg),
        feedId: refill.feedId,
        rate: refill.consumptionRate != null ? String(refill.consumptionRate) : '',
      })}
      editForm={
        <div className="flex flex-col gap-4">
          <Select label="Alimento" value={f.feedId} options={feedOptions} onChange={(e) => set('feedId', e.target.value)} />
          <div className="grid grid-cols-3 gap-3">
            <Input label="Data" type="date" max={todayISO()} value={f.date} onChange={(e) => set('date', e.target.value)} />
            <Input label="Encheu até (kg)" type="number" min="0" value={f.initialKg} onChange={(e) => set('initialKg', e.target.value)} />
            <Input label="Consumo (kg/dia)" type="number" min="0" step="0.1" value={f.rate} onChange={(e) => set('rate', e.target.value)} />
          </div>
          <p className="text-caption text-gray-400">
            O que foi colocado é recalculado pelo saldo estimado do cocho; o estoque recebe a diferença. Os abastecimentos vizinhos
            são ajustados.
          </p>
        </div>
      }
      onSave={() => update(refill.id, {
        date: f.date,
        initialKg: Number(f.initialKg),
        feedId: f.feedId,
        consumptionRate: f.rate === '' ? undefined : Number(f.rate),
      })}
      savedMessage="Abastecimento corrigido. Estoque e cocho recalculados."
      removeDescription={
        <>
          {refill.addedKg != null
            ? <>Devolve <strong>{formatWeight(refill.addedKg)}</strong> de {feed?.name ?? 'alimento'} ao estoque. </>
            : 'Registro antigo, sem a quantidade colocada: o estoque não muda. '}
          {isLatest
            ? 'O cocho volta ao estado do abastecimento anterior.'
            : 'O abastecimento seguinte é recalculado com o saldo que o cocho teria.'}
        </>
      }
      onRemove={() => { remove(refill.id); return [] }}
      removedMessage="Abastecimento removido. Estoque e cocho recalculados."
    />
  )
}
