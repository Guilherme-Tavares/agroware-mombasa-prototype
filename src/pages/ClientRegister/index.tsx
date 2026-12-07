import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { maskPersonDocument } from '@/domain/personDocument'
import { PERSON_TYPE_LABEL, labelOptions } from '@/utils/labels'
import FormScreen, { FormSection, MoreDetailsSection } from '@/components/form/FormScreen.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import Textarea from '@/components/ui/Textarea.tsx'
import {
  clientFieldsOf, clientPayload, validateClient, type ClientFields,
} from '@/components/finance/clientValidation'
import type { PersonType } from '@/types/domain'

/** Cadastro e edição de cliente (RF78). Só o nome é obrigatório. */
export default function ClientRegister() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const isEdit   = Boolean(id)
  const farm     = useFarmStore((s) => s.farm)
  const clients  = useFarmStore((s) => s.clients)
  const existing = clients.find((c) => c.id === id)
  const addClient = useFarmStore((s) => s.addClient)
  const updateClient = useFarmStore((s) => s.updateClient)
  const toast    = useToast()
  const { can }  = useAccess()

  const [saving, setSaving] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<keyof ClientFields, boolean>>>({})
  const [f, setF] = useState<ClientFields>(() => {
    const base = clientFieldsOf(existing)
    return { ...base, document: base.document ? maskPersonDocument(base.document, (base.personType || undefined) as PersonType | undefined) : '' }
  })

  const errors = validateClient(f, clients, farm?.id, id)
  const errorCount = Object.keys(errors).length
  const set = (k: keyof ClientFields, v: string) => setF((x) => ({ ...x, [k]: v }))
  const touch = (k: keyof ClientFields) => setTouched((t) => ({ ...t, [k]: true }))
  const err = (k: keyof ClientFields) => (touched[k] || submitAttempted ? errors[k] : undefined)
  const kind = (f.personType || undefined) as PersonType | undefined

  function handleSave() {
    setSubmitAttempted(true)
    if (errorCount > 0) return
    setSaving(true)
    setTimeout(() => {
      const now = new Date().toISOString()
      if (isEdit && id) {
        updateClient(id, { ...clientPayload(f), updatedAt: now })
        toast.success('Cliente atualizado')
        setSaving(false)
        navigate(-1)
      } else {
        const newId = crypto.randomUUID()
        addClient({ id: newId, propertyId: farm?.id ?? '', ...clientPayload(f), active: true, createdAt: now, updatedAt: now })
        toast.success('Cliente cadastrado')
        setSaving(false)
        navigate(`/clients/${newId}`, { replace: true })
      }
    }, 400)
  }

  return (
    <FormScreen
      title={isEdit ? 'Editar cliente' : 'Novo cliente'}
      subtitle="Comprador dos animais"
      submitLabel={isEdit ? 'Atualizar' : 'Cadastrar cliente'}
      onSubmit={handleSave}
      saving={saving}
      errorCount={submitAttempted ? errorCount : 0}
      canWrite={can.finance}
      blockedMessage="Apenas o produtor acessa o financeiro da propriedade."
    >
      <FormSection title="Identificação">
        <Input
          label="Nome"
          required
          value={f.name}
          onChange={(e) => set('name', e.target.value)}
          onBlur={() => touch('name')}
          error={err('name')}
          helperText="Pessoa ou empresa que compra os animais"
        />
        <div className="grid grid-cols-2 gap-4">
          <Select
            label="Tipo de pessoa"
            value={f.personType}
            placeholder=""
            options={[{ value: '', label: 'Não informado' }, ...labelOptions(PERSON_TYPE_LABEL)]}
            onChange={(e) => setF((x) => ({ ...x, personType: e.target.value, document: maskPersonDocument(x.document, (e.target.value || undefined) as PersonType | undefined) }))}
          />
          <Input
            label={kind === 'juridica' ? 'CNPJ' : kind === 'fisica' ? 'CPF' : 'CPF ou CNPJ'}
            inputMode="numeric"
            value={f.document}
            onChange={(e) => set('document', maskPersonDocument(e.target.value, kind))}
            onBlur={() => touch('document')}
            error={err('document')}
          />
        </div>
      </FormSection>

      <FormSection title="Contato">
        <div className="grid grid-cols-2 gap-4">
          <Input label="Telefone" type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} />
          <Input label="E-mail" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} onBlur={() => touch('email')} error={err('email')} />
        </div>
      </FormSection>

      <MoreDetailsSection defaultOpen={!!(existing?.city || existing?.state || existing?.notes)} hint="Município, UF e observações">
        <div className="grid grid-cols-[1fr_80px] gap-3">
          <Input label="Município" value={f.city} onChange={(e) => set('city', e.target.value)} />
          <Input label="UF" maxLength={2} value={f.state} onChange={(e) => set('state', e.target.value.toUpperCase())} onBlur={() => touch('state')} error={err('state')} />
        </div>
        <Textarea label="Observações" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
      </MoreDetailsSection>
    </FormScreen>
  )
}
