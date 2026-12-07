import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import FormScreen, { FormSection, MoreDetailsSection } from '@/components/form/FormScreen.tsx'
import Textarea from '@/components/ui/Textarea.tsx'
import { ADMINISTRATION_ROUTE_LABEL, labelOptions } from '@/utils/labels'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import type { SelectOption } from '@/components/ui/Select.tsx'
import type { AdministrationRoute, MedicationType } from '@/types/domain'

interface Fields {
  commercialName: string
  activeIngredient: string
  type: string
}

type FieldKey = keyof Fields

const TYPE_OPTIONS: SelectOption[] = [
  { value: 'antibiotico',     label: 'Antibiótico' },
  { value: 'antiparasitario', label: 'Antiparasitário' },
  { value: 'vitamina',        label: 'Vitamina' },
  { value: 'vacina',          label: 'Vacina' },
  { value: 'outro',           label: 'Outro' },
]

export default function MedicationRegister() {
  const navigate      = useNavigate()
  const { id }        = useParams<{ id: string }>()
  const isEdit        = Boolean(id)
  const farm          = useFarmStore((s) => s.farm)
  const medications   = useFarmStore((s) => s.medications)
  const existing      = useFarmStore((s) => s.medications.find((m) => m.id === id))
  const addMedication = useFarmStore((s) => s.addMedication)
  const updateMedication = useFarmStore((s) => s.updateMedication)
  const toast         = useToast()
  const { can }       = useAccess()

  const [saving, setSaving] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [fields, setFields] = useState<Fields>({
    commercialName: existing?.commercialName ?? '',
    activeIngredient: existing?.activeIngredient ?? '',
    type: existing?.type ?? '',
  })
  // Atributos da v2.6. A carência fica à vista: é a base do alerta na venda.
  const [withdrawalDays, setWithdrawalDays] = useState(existing?.withdrawalDays != null ? String(existing.withdrawalDays) : '')
  const [extra, setExtra] = useState({
    manufacturer: existing?.manufacturer ?? '',
    route: existing?.route ?? '',
    mapaRegistration: existing?.mapaRegistration ?? '',
    notes: existing?.notes ?? '',
  })
  const setX = (k: keyof typeof extra, v: string) => setExtra((x) => ({ ...x, [k]: v }))

  function validate(f: Fields): Partial<Record<FieldKey, string>> {
    const e: Partial<Record<FieldKey, string>> = {}
    if (!f.commercialName.trim()) e.commercialName = 'Nome comercial é obrigatório'
    else if (medications.some(
      (m) => m.id !== id && m.propertyId === farm?.id && m.commercialName.toLowerCase() === f.commercialName.trim().toLowerCase(),
    )) e.commercialName = 'Já existe um medicamento com este nome'
    if (!f.type) e.type = 'Tipo é obrigatório'
    return e
  }

  const errors = validate(fields)
  const withdrawalError = withdrawalDays !== '' && !(Number.isInteger(Number(withdrawalDays)) && Number(withdrawalDays) >= 0)
    ? 'Use um número inteiro de dias' : undefined
  const errorCount = Object.keys(errors).length + (withdrawalError ? 1 : 0)

  const set = (field: FieldKey, value: string) => setFields((f) => ({ ...f, [field]: value }))
  const touch = (field: FieldKey) => setTouched((t) => ({ ...t, [field]: true }))
  const err = (field: FieldKey) => (touched[field] || submitAttempted ? errors[field] : undefined)

  function handleSave() {
    setSubmitAttempted(true)
    if (errorCount > 0) return
    setSaving(true)
    setTimeout(() => {
      const now = new Date().toISOString()
      const common = {
        commercialName: fields.commercialName.trim(),
        activeIngredient: fields.activeIngredient.trim() || undefined,
        type: fields.type as MedicationType,
        withdrawalDays: withdrawalDays === '' ? undefined : Number(withdrawalDays),
        manufacturer: extra.manufacturer.trim() || undefined,
        route: (extra.route || undefined) as AdministrationRoute | undefined,
        mapaRegistration: extra.mapaRegistration.trim() || undefined,
        notes: extra.notes.trim() || undefined,
      }
      if (isEdit && id) {
        updateMedication(id, { ...common, updatedAt: now })
        toast.success('Medicamento atualizado com sucesso')
      } else {
        addMedication({
          id: crypto.randomUUID(),
          propertyId: farm?.id ?? '',
          ...common,
          active: true,
          createdAt: now,
          updatedAt: now,
        })
        toast.success('Medicamento cadastrado com sucesso')
      }
      setSaving(false)
      navigate(-1)
    }, 600)
  }

  return (
    <FormScreen
      title={isEdit ? 'Editar medicamento' : 'Novo medicamento'}
      subtitle="Catálogo de medicamentos da propriedade"
      submitLabel={isEdit ? 'Atualizar' : 'Cadastrar medicamento'}
      onSubmit={handleSave}
      saving={saving}
      errorCount={submitAttempted ? errorCount : 0}
      canWrite={can.writeHusbandry}
      blockedMessage="Apenas produtor ou colaborador podem cadastrar medicamentos."
    >
      <FormSection title="Identificação">
        <Input
          label="Nome comercial"
          required
          value={fields.commercialName}
          onChange={(e) => set('commercialName', e.target.value)}
          onBlur={() => touch('commercialName')}
          error={err('commercialName')}
          helperText="Ex: Ivomec Gold, Botuvacina"
        />
        <Input
          label="Princípio ativo"
          value={fields.activeIngredient}
          onChange={(e) => set('activeIngredient', e.target.value)}
          helperText="Opcional — ex: Ivermectina 3,15%"
        />
        <Select
          label="Tipo"
          required
          value={fields.type}
          options={TYPE_OPTIONS}
          placeholder="Selecione..."
          onChange={(e) => set('type', e.target.value)}
          onBlur={() => touch('type')}
          error={err('type')}
        />
        <Input
          label="Carência (dias)"
          type="number"
          min="0"
          step="1"
          value={withdrawalDays}
          onChange={(e) => setWithdrawalDays(e.target.value)}
          error={submitAttempted ? withdrawalError : undefined}
          helperText="Dias sem abate ou venda após a aplicação. Vazio = sem carência informada."
        />
      </FormSection>

      <MoreDetailsSection defaultOpen={!!(existing?.manufacturer || existing?.route || existing?.mapaRegistration || existing?.notes)} hint="Fabricante, via de aplicação, registro no MAPA, observações">
        <Input label="Fabricante" value={extra.manufacturer} onChange={(e) => setX('manufacturer', e.target.value)} />
        <Select
          label="Via de aplicação"
          placeholder=""
          value={extra.route}
          options={[{ value: '', label: 'Não informada' }, ...labelOptions(ADMINISTRATION_ROUTE_LABEL)]}
          onChange={(e) => setX('route', e.target.value)}
          helperText="Sugerida nas aplicações deste medicamento"
        />
        <Input label="Registro no MAPA" value={extra.mapaRegistration} onChange={(e) => setX('mapaRegistration', e.target.value)} />
        <Textarea label="Observações" rows={2} value={extra.notes} onChange={(e) => setX('notes', e.target.value)} />
      </MoreDetailsSection>
    </FormScreen>
  )
}
