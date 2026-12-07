import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { latestWeighing } from '@/domain/weighing'
import { formatDate, formatWeight } from '@/utils/format'
import { labelOptions, WEIGHING_METHOD_LABEL } from '@/utils/labels'
import { todayISO } from '@/utils/dates'
import type { WeighingMethod } from '@/types/domain'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow, MoreDetails } from '@/components/detail/DetailView.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import Textarea from '@/components/ui/Textarea.tsx'

/** Detalhe da pesagem (RF54): corrigir ou remover refaz o peso atual do bovino. */
export default function WeighingRecordModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const weighing = useFarmStore((s) => s.weighings.find((w) => w.id === id))
  const weighings = useFarmStore((s) => s.weighings)
  const bovine = useFarmStore((s) => s.bovines.find((b) => b.id === weighing?.bovineId))
  const updateWeighing = useFarmStore((s) => s.updateWeighing)
  const removeWeighing = useFarmStore((s) => s.removeWeighing)
  const [f, setF] = useState({ date: '', weightKg: '', method: '', carcass: '', yieldPct: '', notes: '' })

  if (!weighing) return null
  const isLatest = latestWeighing(weighings, weighing.bovineId)?.id === weighing.id
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))

  function save(): string[] {
    const weightKg = Number(f.weightKg)
    if (!f.date) return ['Informe a data.']
    if (!(weightKg > 0)) return ['O peso deve ser maior que zero.']
    updateWeighing(weighing!.id, {
      date: f.date,
      weightKg,
      method: f.method as WeighingMethod,
      carcassWeightKg: f.carcass ? Number(f.carcass) : undefined,
      yieldPercentage: f.yieldPct ? Number(f.yieldPct) : undefined,
      notes: f.notes.trim() || undefined,
    })
    return []
  }

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Pesagem"
      subtitle={bovine ? `${bovine.name}${bovine.earTag ? ` · ${bovine.earTag}` : ''}` : undefined}
      removed={weighing.active === false}
      canWrite={can.writeHusbandry}
      createdAt={weighing.createdAt}
      updatedAt={weighing.updatedAt}
      view={
        <>
          <DetailRow label="Bovino" value={bovine && <Link to={`/bovines/${bovine.id}`} className="text-primary hover:underline">{bovine.name}</Link>} />
          <DetailRow label="Data" value={formatDate(weighing.date)} />
          <DetailRow label="Peso vivo" value={formatWeight(weighing.weightKg, 1)} mono />
          <DetailRow label="Método" value={WEIGHING_METHOD_LABEL[weighing.method] ?? weighing.method} />
          <DetailRow label="Situação" value={isLatest ? 'Pesagem mais recente (define o peso atual)' : 'Histórico'} />
          <MoreDetails bare rows={[
            ['Peso de carcaça', weighing.carcassWeightKg != null ? formatWeight(weighing.carcassWeightKg, 1) : undefined],
            ['Rendimento', weighing.yieldPercentage != null ? `${weighing.yieldPercentage}%` : undefined],
            ['Observações', weighing.notes],
          ]} />
        </>
      }
      onStartEdit={() => setF({
        date: weighing.date,
        weightKg: String(weighing.weightKg),
        method: weighing.method,
        carcass: weighing.carcassWeightKg != null ? String(weighing.carcassWeightKg) : '',
        yieldPct: weighing.yieldPercentage != null ? String(weighing.yieldPercentage) : '',
        notes: weighing.notes ?? '',
      })}
      editForm={
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <Input label="Data" type="date" max={todayISO()} value={f.date} onChange={(e) => set('date', e.target.value)} />
            <Select label="Método" value={f.method} options={labelOptions(WEIGHING_METHOD_LABEL)} onChange={(e) => set('method', e.target.value)} />
          </div>
          <Input label="Peso vivo (kg)" type="number" min="0" step="0.1" value={f.weightKg} onChange={(e) => set('weightKg', e.target.value)} />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Carcaça (kg)" type="number" min="0" step="0.1" value={f.carcass} onChange={(e) => set('carcass', e.target.value)} />
            <Input label="Rendimento (%)" type="number" min="0" max="100" step="0.1" value={f.yieldPct} onChange={(e) => set('yieldPct', e.target.value)} />
          </div>
          <Textarea label="Observações" value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={2} />
          <p className="text-caption text-gray-400">O peso atual do bovino é recalculado pela pesagem mais recente.</p>
        </div>
      }
      onSave={save}
      savedMessage="Pesagem corrigida. Peso atual do bovino recalculado."
      removeDescription={isLatest
        ? 'É a pesagem mais recente: o peso atual do bovino volta para a pesagem anterior (ou para o peso de entrada).'
        : 'Não é a pesagem mais recente: o peso atual do bovino não muda.'}
      onRemove={() => { removeWeighing(weighing.id); return [] }}
      removedMessage="Pesagem removida. Peso atual do bovino recalculado."
    />
  )
}
