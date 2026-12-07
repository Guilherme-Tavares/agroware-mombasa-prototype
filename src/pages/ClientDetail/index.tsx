import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Contact, Pencil, Trash2, RotateCcw, Tag, Plus } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { maskPersonDocument } from '@/domain/personDocument'
import { formatArrobas, formatCurrency, formatDate } from '@/utils/format'
import { PERSON_TYPE_LABEL, SALE_STATUS_LABEL } from '@/utils/labels'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Modal from '@/components/ui/Modal.tsx'

/** Detalhe do cliente (RF81): dados e histórico de compras com totais. */
export default function ClientDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const toast    = useToast()
  const { can }  = useAccess()

  const client = useFarmStore((s) => s.clients.find((c) => c.id === id))
  const allSales = useFarmStore((s) => s.sales)
  const updateClient = useFarmStore((s) => s.updateClient)
  const [confirmRemove, setConfirmRemove] = useState(false)

  if (!can.finance) return <AccessDenied title="Cliente" width="wide" />
  if (!client) return <DetailNotFound icon={<Contact size={28} />} title="Cliente não encontrado" backTo="/clients" />

  const sales = allSales
    .filter((v) => v.clientId === client.id && v.active !== false)
    .sort((a, b) => b.date.localeCompare(a.date))
  const confirmed = sales.filter((v) => v.status === 'confirmada')
  const totalValue = confirmed.reduce((s, v) => s + (v.totalValue ?? 0), 0)
  const totalArrobas = confirmed.reduce((s, v) => s + (v.totalArrobas ?? 0), 0)
  const inactive = client.active === false

  function setActive(active: boolean) {
    updateClient(client!.id, { active, updatedAt: new Date().toISOString() })
    setConfirmRemove(false)
    toast.success(active ? 'Cliente restaurado.' : 'Cliente removido (exclusão lógica). As vendas continuam com ele.')
  }

  return (
    <DetailPage
      title={client.name}
      subtitle={client.personType ? PERSON_TYPE_LABEL[client.personType] : 'Cliente'}
      backTo="/clients"
      badge={inactive ? <Badge variant="neutral">Removido</Badge> : undefined}
      actions={inactive ? (
        <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={() => setActive(true)} fullWidth>Restaurar</Button>
      ) : (
        <>
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/clients/${client.id}/edit`)}>Editar</Button>
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmRemove(true)} className="text-alert">Remover</Button>
        </>
      )}
      footer={<AuditFooter createdAt={client.createdAt} updatedAt={client.updatedAt} />}
    >
      <DetailSection>
        <DetailRow label={client.personType === 'juridica' ? 'CNPJ' : client.personType === 'fisica' ? 'CPF' : 'CPF/CNPJ'} value={client.document ? maskPersonDocument(client.document, client.personType) : undefined} mono />
        <DetailRow label="Telefone" value={client.phone} />
        <DetailRow label="E-mail" value={client.email} />
        <DetailRow label="Vendas confirmadas" value={String(confirmed.length)} mono />
        <DetailRow label="Total comprado" value={<span className="font-data tabular-nums text-primary">{formatCurrency(totalValue)}</span>} />
        <DetailRow label="Arrobas compradas" value={confirmed.length ? formatArrobas(totalArrobas) : undefined} mono />
      </DetailSection>

      <MoreDetails rows={[
        ['Município', client.city],
        ['UF', client.state],
        ['Observações', client.notes],
      ]} />

      <DetailSection
        title={`Histórico de vendas (${sales.length})`}
        action={!inactive ? (
          <button onClick={() => navigate(`/sales/new?client=${client.id}`)} className="flex items-center gap-1 text-caption font-medium text-primary hover:underline">
            <Plus size={14} /> Nova venda
          </button>
        ) : undefined}
      >
        <RelatedList
          empty="Nenhuma venda para este cliente."
          items={sales.map((v) => ({
            id: v.id,
            icon: <Tag size={14} />,
            primary: v.status === 'rascunho' ? 'Rascunho' : v.code,
            secondary: `${formatDate(v.date)}${v.totalArrobas ? ` · ${formatArrobas(v.totalArrobas)}` : ''}`,
            trailing: (
              <span className="flex items-center gap-2">
                <span className="font-data text-caption text-gray-700 tabular-nums">{formatCurrency(v.totalValue ?? 0)}</span>
                <Badge variant={v.status === 'confirmada' ? 'ok' : v.status === 'rascunho' ? 'warning' : 'neutral'} size="sm">{SALE_STATUS_LABEL[v.status]}</Badge>
              </span>
            ),
            onClick: () => navigate(`/sales/${v.id}`),
          }))}
        />
      </DetailSection>

      <Modal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remover cliente?"
        size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
          <Button variant="danger" icon={<Trash2 size={15} />} onClick={() => setActive(false)}>Remover</Button>
        </>}
      >
        <p className="text-body text-gray-600">
          O cliente sai das listas por <strong>exclusão lógica</strong>. As vendas já registradas
          continuam vinculadas a ele, e ele pode ser restaurado depois.
        </p>
      </Modal>
    </DetailPage>
  )
}
