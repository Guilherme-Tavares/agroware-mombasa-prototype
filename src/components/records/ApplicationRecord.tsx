import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { formatDate } from '@/utils/format'
import { ADMINISTRATION_ROUTE_LABEL, labelOptions } from '@/utils/labels'
import { todayISO } from '@/utils/dates'
import type { AdministrationRoute, DoseUnit } from '@/types/domain'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow, MoreDetails } from '@/components/detail/DetailView.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import Textarea from '@/components/ui/Textarea.tsx'

const DOSE_UNITS = [{ value: 'ml', label: 'ml' }, { value: 'g', label: 'g' }, { value: 'doses', label: 'doses' }]

/** Detalhe da aplicação de medicamento (RF55): corrigir ou remover acerta o estoque e a carência. */
export default function ApplicationRecordModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const app = useFarmStore((s) => s.medicationApplications.find((a) => a.id === id))
  const bovine = useFarmStore((s) => s.bovines.find((b) => b.id === app?.bovineId))
  const medications = useFarmStore((s) => s.medications)
  const users = useFarmStore((s) => s.users)
  const event = useFarmStore((s) => s.sanitaryEvents.find((e) => e.applicationId === app?.id))
  const update = useFarmStore((s) => s.updateMedicationApplication)
  const remove = useFarmStore((s) => s.removeMedicationApplication)
  const [f, setF] = useState({ medicationId: '', date: '', dose: '', doseUnit: 'ml', route: '', reason: '', notes: '' })

  if (!app) return null
  const med = medications.find((m) => m.id === app.medicationId)
  const user = users.find((u) => u.id === app.userId)
  const today = todayISO()
  const inWithdrawal = !!app.withdrawalEndDate && today < app.withdrawalEndDate && app.active !== false
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const medOptions = medications
    .filter((m) => m.propertyId === med?.propertyId && (m.active !== false || m.id === app.medicationId))
    .map((m) => ({ value: m.id, label: m.commercialName }))

  function save(): string[] {
    const dose = Number(f.dose)
    if (!f.medicationId) return ['Informe o medicamento.']
    if (!f.date) return ['Informe a data.']
    if (!(dose > 0)) return ['A dose deve ser maior que zero.']
    update(app!.id, {
      medicationId: f.medicationId,
      appliedAt: `${f.date}T00:00:00`,
      dose,
      doseUnit: f.doseUnit as DoseUnit,
      route: (f.route || undefined) as AdministrationRoute | undefined,
      reason: f.reason.trim() || undefined,
      notes: f.notes.trim() || undefined,
    })
    return []
  }

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Aplicação"
      subtitle={med?.commercialName}
      removed={app.active === false}
      canWrite={can.writeHusbandry}
      createdAt={app.createdAt}
      updatedAt={app.updatedAt}
      view={
        <>
          <DetailRow label="Bovino" value={bovine && <Link to={`/bovines/${bovine.id}`} className="text-primary hover:underline">{bovine.name}{bovine.earTag ? ` · ${bovine.earTag}` : ''}</Link>} />
          <DetailRow label="Medicamento" value={med && <Link to={`/medications/${med.id}`} className="text-primary hover:underline">{med.commercialName}</Link>} />
          <DetailRow label="Data" value={formatDate(app.appliedAt.slice(0, 10))} />
          <DetailRow label="Dose" value={`${app.dose} ${app.doseUnit}`} mono />
          <DetailRow
            label="Fim da carência"
            value={app.withdrawalEndDate
              ? <span className="inline-flex items-center gap-2">{formatDate(app.withdrawalEndDate)}{inWithdrawal && <Badge variant="warning" size="sm">Em carência</Badge>}</span>
              : 'Sem carência'}
          />
          {event && <DetailRow label="Evento sanitário" value={<Link to={`/sanitary-events/${event.id}`} className="text-primary hover:underline">{event.type}</Link>} />}
          <MoreDetails bare rows={[
            ['Via de aplicação', app.route ? ADMINISTRATION_ROUTE_LABEL[app.route] : undefined],
            ['Motivo', app.reason],
            ['Aplicado por', user?.name],
            ['Observações', app.notes],
          ]} />
        </>
      }
      onStartEdit={() => setF({
        medicationId: app.medicationId,
        date: app.appliedAt.slice(0, 10),
        dose: String(app.dose),
        doseUnit: app.doseUnit,
        route: app.route ?? '',
        reason: app.reason ?? '',
        notes: app.notes ?? '',
      })}
      editForm={
        <div className="flex flex-col gap-4">
          <Select label="Medicamento" value={f.medicationId} options={medOptions} onChange={(e) => set('medicationId', e.target.value)} />
          <div className="grid grid-cols-3 gap-3">
            <Input label="Data" type="date" max={today} value={f.date} onChange={(e) => set('date', e.target.value)} />
            <Input label="Dose" type="number" min="0" step="0.1" value={f.dose} onChange={(e) => set('dose', e.target.value)} />
            <Select label="Unidade" value={f.doseUnit} options={DOSE_UNITS} onChange={(e) => set('doseUnit', e.target.value)} />
          </div>
          <Select label="Via de aplicação" value={f.route} placeholder="" options={[{ value: '', label: 'Não informada' }, ...labelOptions(ADMINISTRATION_ROUTE_LABEL)]} onChange={(e) => set('route', e.target.value)} />
          <Input label="Motivo" value={f.reason} onChange={(e) => set('reason', e.target.value)} />
          <Textarea label="Observações" rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
          <p className="text-caption text-gray-400">
            O estoque recebe de volta a dose anterior e debita a nova. O fim da carência é recalculado pela data e pelo medicamento.
          </p>
        </div>
      }
      onSave={save}
      savedMessage="Aplicação corrigida. Estoque e carência recalculados."
      removeDescription={
        <>
          Devolve <strong>{app.dose} {app.doseUnit}</strong> ao estoque de {med?.commercialName ?? 'medicamento'} e encerra a carência
          desta aplicação.
          {event?.status === 'executado' && <> O evento sanitário <strong>{event.type}</strong> volta a pendente.</>}
        </>
      }
      onRemove={() => { remove(app.id); return [] }}
      removedMessage="Aplicação removida. Dose devolvida ao estoque."
    />
  )
}
