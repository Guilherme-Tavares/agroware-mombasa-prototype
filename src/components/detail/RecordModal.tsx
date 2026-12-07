import { useState, type ReactNode } from 'react'
import { Pencil, Trash2, AlertTriangle, Info } from 'lucide-react'

import { useToast } from '@/hooks/useToast'
import Button from '@/components/ui/Button.tsx'
import Modal from '@/components/ui/Modal.tsx'
import { AuditFooter } from './DetailView'

// ──────────────────────────────────────────────────────────────────────────────
// Detalhe de registro de operação em modal (Etapa 4): exibição, correção e
// remoção lógica no mesmo lugar. A remoção pede confirmação e descreve os
// efeitos que serão desfeitos; a correção mostra os erros devolvidos pelo
// store (regras do domínio) sem fechar o modal.
// ──────────────────────────────────────────────────────────────────────────────

type Mode = 'view' | 'edit' | 'remove'

export interface RecordModalProps {
  isOpen: boolean
  onClose: () => void
  title: string
  subtitle?: string
  /** Registro removido (exclusão lógica): só leitura. */
  removed?: boolean
  canWrite: boolean
  /** Conteúdo da exibição detalhada. */
  view: ReactNode
  /** Formulário de correção; ausente, o registro não tem edição. */
  editForm?: ReactNode
  /** Chamado ao entrar na edição, para preencher o formulário com os valores atuais. */
  onStartEdit?: () => void
  /** Grava a correção; devolve os erros (vazio = gravou). */
  onSave?: () => string[]
  /** O que a remoção desfaz, mostrado na confirmação. */
  removeDescription?: ReactNode
  /** Motivo pelo qual a remoção não é possível agora. */
  removeBlocked?: string
  /** Remove; devolve os erros (vazio = removeu). */
  onRemove?: () => string[]
  savedMessage?: string
  removedMessage?: string
  createdAt?: string
  updatedAt?: string
}

export default function RecordModal(props: RecordModalProps) {
  const {
    isOpen, onClose, title, subtitle, removed, canWrite, view, editForm, onStartEdit, onSave,
    removeDescription, removeBlocked, onRemove, savedMessage = 'Registro corrigido.',
    removedMessage = 'Registro removido. Os efeitos foram desfeitos.', createdAt, updatedAt,
  } = props
  const toast = useToast()
  const [mode, setMode] = useState<Mode>('view')
  const [errors, setErrors] = useState<string[]>([])

  function close() {
    setMode('view')
    setErrors([])
    onClose()
  }
  function startEdit() {
    onStartEdit?.()
    setErrors([])
    setMode('edit')
  }
  function save() {
    const errs = onSave?.() ?? []
    if (errs.length > 0) { setErrors(errs); return }
    toast.success(savedMessage)
    setErrors([])
    setMode('view')
  }
  function confirmRemove() {
    const errs = onRemove?.() ?? []
    if (errs.length > 0) { setErrors(errs); return }
    toast.success(removedMessage)
    close()
  }

  const writable = canWrite && !removed
  const footer =
    mode === 'edit' ? (
      <>
        <Button variant="secondary" onClick={() => { setMode('view'); setErrors([]) }}>Cancelar</Button>
        <Button onClick={save}>Salvar correção</Button>
      </>
    ) : mode === 'remove' ? (
      <>
        <Button variant="secondary" onClick={() => { setMode('view'); setErrors([]) }}>Cancelar</Button>
        <Button variant="danger" icon={<Trash2 size={15} />} onClick={confirmRemove} disabled={!!removeBlocked}>Remover</Button>
      </>
    ) : (
      <>
        {writable && onRemove && (
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => { setErrors([]); setMode('remove') }} className="text-alert mr-auto">
            Remover
          </Button>
        )}
        {writable && editForm && (
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={startEdit}>Editar</Button>
        )}
        <Button variant={writable ? 'ghost' : 'secondary'} onClick={close}>Fechar</Button>
      </>
    )

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={mode === 'edit' ? `Corrigir ${title.toLowerCase()}` : mode === 'remove' ? `Remover ${title.toLowerCase()}?` : title}
      description={subtitle}
      size="md"
      footer={footer}
    >
      {errors.length > 0 && (
        <div className="mb-4 rounded-xl bg-alert-bg text-alert-dark p-3 text-caption flex gap-2" role="alert">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          <div>{errors.map((e) => <p key={e}>{e}</p>)}</div>
        </div>
      )}
      {mode === 'edit' && editForm}
      {mode === 'remove' && (
        <div className="space-y-3 text-body text-gray-600">
          {removeBlocked ? (
            <p className="rounded-xl bg-warning-bg text-warning-dark p-3 text-caption flex gap-2">
              <Info size={15} className="shrink-0 mt-0.5" />
              <span>{removeBlocked}</span>
            </p>
          ) : (
            <>
              <p>
                O registro será removido por <strong>exclusão lógica</strong>: sai do histórico, mas continua guardado
                para auditoria.
              </p>
              {removeDescription && <div className="rounded-xl bg-gray-50 p-3 text-caption text-gray-600">{removeDescription}</div>}
            </>
          )}
        </div>
      )}
      {mode === 'view' && (
        <>
          {removed && (
            <p className="mb-3 rounded-xl bg-gray-100 text-gray-600 p-3 text-caption flex gap-2">
              <Info size={15} className="shrink-0 mt-0.5" />
              <span>Registro removido (exclusão lógica). Os efeitos dele foram desfeitos.</span>
            </p>
          )}
          {view}
          <AuditFooter createdAt={createdAt} updatedAt={updatedAt} className="mt-4" />
        </>
      )}
    </Modal>
  )
}
