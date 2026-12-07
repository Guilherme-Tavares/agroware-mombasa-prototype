import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import FormScreen, { FormSection, MoreDetailsSection } from '@/components/form/FormScreen.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import Textarea from '@/components/ui/Textarea.tsx'
import type { SelectOption } from '@/components/ui/Select.tsx'
import type { HerdPurpose } from '@/types/domain'
import { todayISO } from '@/utils/dates'

interface Fields {
  name: string
  purpose: string
  formedAt: string
  notes: string
}

type FieldKey = keyof Fields

function validate(f: Fields): Partial<Record<FieldKey, string>> {
  const e: Partial<Record<FieldKey, string>> = {}
  if (!f.name.trim()) e.name     = 'Nome é obrigatório'
  if (!f.purpose)     e.purpose  = 'Finalidade é obrigatória'
  if (!f.formedAt)    e.formedAt = 'Data de formação é obrigatória'
  return e
}

const PURPOSE_OPTIONS: SelectOption[] = [
  { value: 'recria',  label: 'Recria' },
  { value: 'engorda', label: 'Engorda' },
  { value: 'misto',   label: 'Misto' },
]

export default function HerdRegister() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const isEdit   = Boolean(id)
  const farm     = useFarmStore((s) => s.farm)
  const existing = useFarmStore((s) => s.herds.find((h) => h.id === id))
  const addHerd  = useFarmStore((s) => s.addHerd)
  const updateHerd = useFarmStore((s) => s.updateHerd)
  const toast    = useToast()
  const { can }  = useAccess()

  const today = todayISO()

  const [saving, setSaving] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [submitAttempted, setSubmitAttempted] = useState(false)

  const [fields, setFields] = useState<Fields>({
    name: existing?.name ?? '',
    purpose: existing?.purpose ?? '',
    formedAt: existing?.formedAt ?? today,
    notes: existing?.notes ?? '',
  })

  // Atributos da v2.6 (metas e encerramento do lote).
  const [extra, setExtra] = useState({
    targetExitWeight: existing?.targetExitWeightKg != null ? String(existing.targetExitWeightKg) : '',
    targetGmd: existing?.targetGmdKg != null ? String(existing.targetGmdKg) : '',
    closedAt: existing?.closedAt ?? '',
  })
  const setX = (k: keyof typeof extra, v: string) => setExtra((x) => ({ ...x, [k]: v }))
  const closedError = extra.closedAt && fields.formedAt && extra.closedAt < fields.formedAt
    ? 'O encerramento não pode ser antes da formação' : undefined

  const errors = validate(fields)
  const errorCount = Object.keys(errors).length + (closedError ? 1 : 0)

  function set(field: FieldKey, value: string) {
    setFields((f) => ({ ...f, [field]: value }))
  }
  function touch(field: FieldKey) {
    setTouched((t) => ({ ...t, [field]: true }))
  }
  function err(field: FieldKey): string | undefined {
    return touched[field] || submitAttempted ? errors[field] : undefined
  }

  function handleSave() {
    setSubmitAttempted(true)
    if (errorCount > 0) return
    setSaving(true)
    setTimeout(() => {
      const now = new Date().toISOString()
      const common = {
        name: fields.name.trim(),
        purpose: fields.purpose as HerdPurpose,
        formedAt: fields.formedAt,
        notes: fields.notes.trim() || undefined,
        targetExitWeightKg: Number(extra.targetExitWeight) > 0 ? Number(extra.targetExitWeight) : undefined,
        targetGmdKg: Number(extra.targetGmd) > 0 ? Number(extra.targetGmd) : undefined,
        closedAt: extra.closedAt || undefined,
      }
      if (isEdit && id) {
        updateHerd(id, { ...common, updatedAt: now })
        toast.success('Rebanho atualizado com sucesso')
      } else {
        addHerd({
          id: crypto.randomUUID(),
          farmId: farm?.id ?? '',
          ...common,
          active: true,
          createdAt: now,
          updatedAt: now,
        })
        toast.success('Rebanho cadastrado com sucesso')
      }
      setSaving(false)
      navigate(-1)
    }, 600)
  }

  return (
    <FormScreen
      title={isEdit ? 'Editar rebanho' : 'Novo rebanho'}
      subtitle={isEdit ? 'Atualize os dados do lote' : 'Crie um lote para agrupar bovinos'}
      submitLabel={isEdit ? 'Atualizar' : 'Cadastrar rebanho'}
      onSubmit={handleSave}
      saving={saving}
      errorCount={submitAttempted ? errorCount : 0}
      canWrite={can.writeHusbandry}
      blockedMessage="Apenas produtor ou colaborador podem cadastrar rebanhos."
    >
      <FormSection title="Identificação">
        <Input
          label="Nome do rebanho"
          required
          value={fields.name}
          onChange={(e) => set('name', e.target.value)}
          onBlur={() => touch('name')}
          error={err('name')}
          helperText="Ex: Lote D, Recria Junho, Engorda 2026"
        />
        <Select
          label="Finalidade"
          required
          value={fields.purpose}
          options={PURPOSE_OPTIONS}
          placeholder="Selecione..."
          onChange={(e) => set('purpose', e.target.value)}
          onBlur={() => touch('purpose')}
          error={err('purpose')}
        />
      </FormSection>

      <FormSection title="Formação">
        <Input
          label="Data de formação do lote"
          type="date"
          required
          max={today}
          value={fields.formedAt}
          onChange={(e) => set('formedAt', e.target.value)}
          onBlur={() => touch('formedAt')}
          error={err('formedAt')}
        />
      </FormSection>

      <FormSection title="Observações">
        <Textarea
          label="Notas adicionais"
          rows={3}
          value={fields.notes}
          onChange={(e) => set('notes', e.target.value)}
          helperText="Opcional — informações relevantes sobre o lote"
        />
      </FormSection>

      <MoreDetailsSection defaultOpen={!!(existing?.targetExitWeightKg || existing?.targetGmdKg || existing?.closedAt)} hint="Metas de peso de saída e de GMD, encerramento do lote">
        <div className="grid grid-cols-2 gap-4">
          <Input label="Meta de peso de saída (kg)" type="number" min="0" step="1" value={extra.targetExitWeight} onChange={(e) => setX('targetExitWeight', e.target.value)} />
          <Input label="Meta de GMD (kg/dia)" type="number" min="0" step="0.01" value={extra.targetGmd} onChange={(e) => setX('targetGmd', e.target.value)} />
        </div>
        <Input
          label="Encerramento do lote"
          type="date"
          max={today}
          value={extra.closedAt}
          onChange={(e) => setX('closedAt', e.target.value)}
          error={submitAttempted ? closedError : undefined}
          helperText="Data em que o lote deixou de existir (vendido, desfeito)"
        />
      </MoreDetailsSection>
    </FormScreen>
  )
}
