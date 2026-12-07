import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { passageGMD } from '@/domain/gmd'
import { formatDate, formatGMD, formatWeight } from '@/utils/format'
import { SEASON_TYPE_LABEL } from '@/utils/labels'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow } from '@/components/detail/DetailView.tsx'
import Input from '@/components/ui/Input.tsx'

/** Detalhe da passagem por temporada (RF59): fonte do GMD do rebanho. */
export default function PassageRecordModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const passage = useFarmStore((s) => s.seasonPassages.find((p) => p.id === id))
  const herd = useFarmStore((s) => s.herds.find((h) => h.id === passage?.herdId))
  const season = useFarmStore((s) => s.seasons.find((x) => x.id === passage?.seasonId))
  const update = useFarmStore((s) => s.updateSeasonPassage)
  const remove = useFarmStore((s) => s.removeSeasonPassage)
  const [f, setF] = useState({ initialWeight: '', finalWeight: '', days: '', headCount: '' })

  if (!passage) return null
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const previewGmd = passageGMD(Number(f.initialWeight), Number(f.finalWeight), Number(f.days))

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Passagem por temporada"
      subtitle={`${herd?.name ?? 'Rebanho'} · ${season?.name ?? 'Temporada'}`}
      removed={passage.active === false}
      canWrite={can.writeHusbandry}
      createdAt={passage.createdAt}
      updatedAt={passage.updatedAt}
      view={
        <>
          <DetailRow label="Rebanho" value={herd && <Link to={`/herds/${herd.id}`} className="text-primary hover:underline">{herd.name}</Link>} />
          <DetailRow
            label="Temporada"
            value={season && <Link to={`/seasons/${season.id}`} className="text-primary hover:underline">
              {season.name} ({SEASON_TYPE_LABEL[season.type]}, {formatDate(season.startDate)} a {formatDate(season.endDate)})
            </Link>}
          />
          <DetailRow label="Peso médio inicial" value={formatWeight(passage.initialWeight, 1)} mono />
          <DetailRow label="Peso médio final" value={formatWeight(passage.finalWeight, 1)} mono />
          <DetailRow label="Dias" value={String(passage.days)} mono />
          <DetailRow label="Cabeças" value={passage.headCount != null ? String(passage.headCount) : undefined} mono />
          <DetailRow label="GMD" value={formatGMD(passage.gmd)} mono />
        </>
      }
      onStartEdit={() => setF({
        initialWeight: String(passage.initialWeight),
        finalWeight: String(passage.finalWeight),
        days: String(passage.days),
        headCount: passage.headCount != null ? String(passage.headCount) : '',
      })}
      editForm={
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <Input label="Peso inicial (kg)" type="number" min="0" step="0.1" value={f.initialWeight} onChange={(e) => set('initialWeight', e.target.value)} />
            <Input label="Peso final (kg)" type="number" min="0" step="0.1" value={f.finalWeight} onChange={(e) => set('finalWeight', e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Dias" type="number" min="1" value={f.days} onChange={(e) => set('days', e.target.value)} />
            <Input label="Cabeças" type="number" min="0" value={f.headCount} onChange={(e) => set('headCount', e.target.value)} />
          </div>
          <p className="text-caption text-gray-500">
            GMD recalculado: <strong className="font-data tabular-nums">{previewGmd !== null ? formatGMD(previewGmd) : 'sem dias válidos'}</strong>
          </p>
        </div>
      }
      onSave={() => update(passage.id, {
        initialWeight: Number(f.initialWeight),
        finalWeight: Number(f.finalWeight),
        days: Number(f.days),
        headCount: f.headCount === '' ? undefined : Number(f.headCount),
      })}
      savedMessage="Passagem corrigida. GMD recalculado."
      removeDescription="O GMD desta temporada deixa de entrar na média do rebanho e na projeção de peso."
      onRemove={() => { remove(passage.id); return [] }}
      removedMessage="Passagem removida."
    />
  )
}
