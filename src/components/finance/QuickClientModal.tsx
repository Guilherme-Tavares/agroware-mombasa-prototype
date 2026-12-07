import { useState } from 'react'
import { UserPlus } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useToast } from '@/hooks/useToast'
import { maskPersonDocument } from '@/domain/personDocument'
import { PERSON_TYPE_LABEL, labelOptions } from '@/utils/labels'
import type { Client, PersonType } from '@/types/domain'
import Modal from '@/components/ui/Modal.tsx'
import Button from '@/components/ui/Button.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import { EMPTY_CLIENT, clientPayload, validateClient, type ClientFields } from './clientValidation'

/**
 * "Novo cliente" sem sair da venda (brief §9.1): nome, tipo, documento e
 * telefone. O restante se completa depois no cadastro do cliente.
 */
export default function QuickClientModal({ isOpen, onClose, onCreated, initialName = '' }: {
  isOpen: boolean
  onClose: () => void
  onCreated: (client: Client) => void
  initialName?: string
}) {
  const toast = useToast()
  const farm = useFarmStore((s) => s.farm)
  const clients = useFarmStore((s) => s.clients)
  const addClient = useFarmStore((s) => s.addClient)
  const [f, setF] = useState<ClientFields>({ ...EMPTY_CLIENT, name: initialName })
  const [attempted, setAttempted] = useState(false)

  const errors = validateClient(f, clients, farm?.id)
  const kind = (f.personType || undefined) as PersonType | undefined
  const err = (k: keyof ClientFields) => (attempted ? errors[k] : undefined)

  function close() { setF({ ...EMPTY_CLIENT }); setAttempted(false); onClose() }
  function submit() {
    setAttempted(true)
    if (Object.keys(errors).length) return
    const now = new Date().toISOString()
    const client: Client = {
      id: crypto.randomUUID(), propertyId: farm?.id ?? '', ...clientPayload(f), active: true, createdAt: now, updatedAt: now,
    }
    addClient(client)
    toast.success(`Cliente ${client.name} cadastrado.`)
    onCreated(client)
    close()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Novo cliente"
      size="sm"
      footer={<>
        <Button variant="secondary" onClick={close}>Cancelar</Button>
        <Button icon={<UserPlus size={15} />} onClick={submit}>Cadastrar</Button>
      </>}
    >
      <div className="flex flex-col gap-4">
        <Input label="Nome" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={err('name')} />
        <Select
          label="Tipo de pessoa"
          value={f.personType}
          placeholder=""
          options={[{ value: '', label: 'Não informado' }, ...labelOptions(PERSON_TYPE_LABEL)]}
          onChange={(e) => setF({ ...f, personType: e.target.value, document: maskPersonDocument(f.document, (e.target.value || undefined) as PersonType | undefined) })}
        />
        <Input
          label={kind === 'juridica' ? 'CNPJ' : kind === 'fisica' ? 'CPF' : 'CPF ou CNPJ'}
          inputMode="numeric"
          value={f.document}
          onChange={(e) => setF({ ...f, document: maskPersonDocument(e.target.value, kind) })}
          error={err('document')}
        />
        <Input label="Telefone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <p className="text-caption text-gray-400">E-mail, município e observações podem ser completados depois no cadastro do cliente.</p>
      </div>
    </Modal>
  )
}
