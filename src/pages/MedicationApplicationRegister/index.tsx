import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Syringe, AlertTriangle } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { isBovineActive } from '@/domain/bovine'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import FormScreen, { FormSection, MoreDetailsSection } from '@/components/form/FormScreen.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import Textarea from '@/components/ui/Textarea.tsx'
import type { SelectOption } from '@/components/ui/Select.tsx'
import type { AdministrationRoute, MedicationApplication, DoseUnit } from '@/types/domain'
import { ADMINISTRATION_ROUTE_LABEL, labelOptions } from '@/utils/labels'
import { todayISO } from '@/utils/dates'

interface Fields {
  bovineId: string
  medicationId: string
  date: string
  dose: string
  doseUnit: string
}

type FieldKey = keyof Fields

const DOSE_UNIT_OPTIONS: SelectOption[] = [
  { value: 'ml', label: 'ml' },
  { value: 'g', label: 'g' },
  { value: 'doses', label: 'doses' },
]

export default function MedicationApplicationRegister() {
  const navigate    = useNavigate()
  const farm        = useFarmStore((s) => s.farm)
  const bovines     = useFarmStore((s) => s.bovines)
  const medications = useFarmStore((s) => s.medications)
  const stocks      = useFarmStore((s) => s.medicationStocks)
  const applyMedication = useFarmStore((s) => s.applyMedication)
  const toast       = useToast()
  const { can }     = useAccess()

  const today = todayISO()
  const [saving, setSaving] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [fields, setFields] = useState<Fields>({
    bovineId: '', medicationId: '', date: today, dose: '', doseUnit: 'ml',
  })

  function validate(f: Fields): Partial<Record<FieldKey, string>> {
    const e: Partial<Record<FieldKey, string>> = {}
    if (!f.bovineId)     e.bovineId = 'Bovino é obrigatório'
    if (!f.medicationId) e.medicationId = 'Medicamento é obrigatório'
    if (!f.date)         e.date = 'Data é obrigatória'
    if (!f.dose || Number(f.dose) <= 0) e.dose = 'Dose deve ser maior que zero'
    if (!f.doseUnit)     e.doseUnit = 'Unidade é obrigatória'
    return e
  }

  // Atributos da v2.6: via (vazia usa a do medicamento), motivo e observações.
  const [extra, setExtra] = useState({ route: '', reason: '', notes: '' })
  const setX = (k: keyof typeof extra, v: string) => setExtra((x) => ({ ...x, [k]: v }))
  const selectedMed = medications.find((m) => m.id === fields.medicationId)

  const errors = validate(fields)
  const errorCount = Object.keys(errors).length
  const set = (k: FieldKey, v: string) => setFields((f) => ({ ...f, [k]: v }))
  const touch = (k: FieldKey) => setTouched((t) => ({ ...t, [k]: true }))
  const err = (k: FieldKey) => (touched[k] || submitAttempted ? errors[k] : undefined)

  const bovineOptions: SelectOption[] = bovines
    .filter((b) => (!b.propertyId || b.propertyId === farm?.id) && isBovineActive(b))
    .map((b) => ({ value: b.id, label: `${b.name}${b.earTag ? ` · ${b.earTag}` : ''}` }))
  const medOptions: SelectOption[] = medications
    .filter((m) => m.propertyId === farm?.id)
    .map((m) => ({ value: m.id, label: m.commercialName }))

  // Estoque atual do medicamento selecionado (para aviso de saldo).
  const currentStock = fields.medicationId
    ? stocks.find((s) => s.medicationId === fields.medicationId && s.propertyId === farm?.id)
    : undefined
  const insufficient = currentStock
    && currentStock.unit === fields.doseUnit
    && Number(fields.dose) > currentStock.quantity

  function handleSave() {
    setSubmitAttempted(true)
    if (errorCount > 0) return
    setSaving(true)
    setTimeout(() => {
      const now = new Date().toISOString()
      const application: MedicationApplication = {
        id: crypto.randomUUID(),
        bovineId: fields.bovineId,
        medicationId: fields.medicationId,
        appliedAt: `${fields.date}T00:00:00`,
        dose: Number(fields.dose),
        doseUnit: fields.doseUnit as DoseUnit,
        route: (extra.route || undefined) as AdministrationRoute | undefined,
        reason: extra.reason.trim() || undefined,
        notes: extra.notes.trim() || undefined,
        active: true,
        createdAt: now,
        updatedAt: now,
      }
      applyMedication(application)
      toast.success('Aplicação registrada · estoque debitado')
      setSaving(false)
      navigate(-1)
    }, 600)
  }

  return (
    <FormScreen
      title="Aplicação de medicamento"
      subtitle="Registra a aplicação e debita o estoque"
      submitLabel="Registrar aplicação"
      onSubmit={handleSave}
      saving={saving}
      errorCount={submitAttempted ? errorCount : 0}
      canWrite={can.writeHusbandry}
      blockedMessage="Apenas produtor ou colaborador podem registrar aplicações."
    >
      <FormSection title="Aplicação">
        <Select
          label="Bovino"
          required
          value={fields.bovineId}
          options={bovineOptions}
          placeholder="Selecione..."
          onChange={(e) => set('bovineId', e.target.value)}
          onBlur={() => touch('bovineId')}
          error={err('bovineId')}
        />
        <Select
          label="Medicamento"
          required
          value={fields.medicationId}
          options={medOptions}
          placeholder="Selecione..."
          onChange={(e) => set('medicationId', e.target.value)}
          onBlur={() => touch('medicationId')}
          error={err('medicationId')}
        />
        {currentStock && (
          <p className="text-caption text-gray-400 -mt-1">
            Estoque atual: <span className="font-data tabular-nums">{currentStock.quantity} {currentStock.unit}</span>
          </p>
        )}
      </FormSection>

      <FormSection title="Dose">
        <div className="grid grid-cols-[1fr_1fr_1fr] gap-4">
          <Input
            label="Data"
            type="date"
            required
            max={today}
            value={fields.date}
            onChange={(e) => set('date', e.target.value)}
            onBlur={() => touch('date')}
            error={err('date')}
          />
          <Input
            label="Dose"
            type="number"
            required
            min="0"
            step="0.1"
            value={fields.dose}
            onChange={(e) => set('dose', e.target.value)}
            onBlur={() => touch('dose')}
            error={err('dose')}
          />
          <Select
            label="Unidade"
            required
            value={fields.doseUnit}
            options={DOSE_UNIT_OPTIONS}
            onChange={(e) => set('doseUnit', e.target.value)}
            onBlur={() => touch('doseUnit')}
            error={err('doseUnit')}
          />
        </div>

        {insufficient && (
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-warning-bg text-warning-dark">
            <AlertTriangle size={15} />
            <span className="text-caption">
              Dose acima do estoque disponível ({currentStock?.quantity} {currentStock?.unit}). O saldo ficará zerado.
            </span>
          </div>
        )}
        {!insufficient && Number(fields.dose) > 0 && (
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-primary-bg text-primary">
            <Syringe size={15} />
            <span className="text-caption">Debita {fields.dose} {fields.doseUnit} do estoque ao registrar.</span>
          </div>
        )}
      </FormSection>

      <MoreDetailsSection hint="Via de aplicação, motivo e observações">
        <Select
          label="Via de aplicação"
          value={extra.route}
          placeholder=""
          options={[
            { value: '', label: selectedMed?.route ? `Do medicamento (${ADMINISTRATION_ROUTE_LABEL[selectedMed.route]})` : 'Não informada' },
            ...labelOptions(ADMINISTRATION_ROUTE_LABEL),
          ]}
          onChange={(e) => setX('route', e.target.value)}
        />
        <Input label="Motivo" value={extra.reason} onChange={(e) => setX('reason', e.target.value)} helperText="Ex: vermifugação de rotina, tratamento de miíase" />
        <Textarea label="Observações" rows={3} value={extra.notes} onChange={(e) => setX('notes', e.target.value)} />
      </MoreDetailsSection>
    </FormScreen>
  )
}
