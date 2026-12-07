import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Wheat, Pencil, Trash2, RotateCcw, Droplets } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { formatDate, formatWeight } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import { FEED_TYPE_LABEL } from '@/utils/labels'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import RefillRecordModal from '@/components/records/RefillRecord.tsx'
import StockRecordModal from '@/components/records/StockRecord.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Modal from '@/components/ui/Modal.tsx'

export default function FeedDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const toast    = useToast()
  const { can }  = useAccess()

  const feed        = useFarmStore((s) => s.feeds.find((f) => f.id === id))
  const feedStocks  = useFarmStore((s) => s.feedStocks)
  const feedTroughs = useFarmStore((s) => s.feedTroughs)
  const refills     = useFarmStore((s) => s.feedTroughRefills)
  const updateFeed  = useFarmStore((s) => s.updateFeed)

  const [confirmRemove, setConfirmRemove] = useState(false)
  const [openRefill, setOpenRefill] = useState<string | null>(null)
  const [openStock, setOpenStock] = useState<string | null>(null)

  const stock = useMemo(() => feedStocks.find((s) => s.feedId === id && s.active !== false), [feedStocks, id])
  const usingTroughs = useMemo(() => feedTroughs.filter((t) => t.currentFeedId === id && t.active !== false), [feedTroughs, id])
  const feedRefills = useMemo(
    () => refills.filter((r) => r.feedId === id && r.active !== false).sort((a, b) => b.date.localeCompare(a.date)),
    [refills, id],
  )

  if (!feed) {
    return <DetailNotFound icon={<Wheat size={28} />} title="Alimento não encontrado" backTo="/feeds" />
  }

  const inactive = feed.active === false
  const today = todayISO()
  const troughLabel = (tid: string) => feedTroughs.find((t) => t.id === tid)?.identifier ?? 'Cocho'

  function handleRemove() {
    updateFeed(feed!.id, { active: false, updatedAt: new Date().toISOString() })
    setConfirmRemove(false)
    toast.success('Alimento removido (exclusão lógica). O histórico foi preservado.')
  }
  function handleRestore() {
    updateFeed(feed!.id, { active: true, updatedAt: new Date().toISOString() })
    toast.success('Alimento restaurado.')
  }

  return (
    <DetailPage
      title={feed.name}
      subtitle={feed.type ? (FEED_TYPE_LABEL[feed.type] ?? feed.type) : 'Alimento'}
      backTo="/feeds"
      badge={inactive ? <Badge variant="neutral">Removido</Badge> : undefined}
      actions={can.writeHusbandry && (inactive ? (
        <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={handleRestore} fullWidth>Restaurar</Button>
      ) : (
        <>
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/feeds/${feed.id}/edit`)}>Editar</Button>
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmRemove(true)} className="text-alert">Remover</Button>
        </>
      ))}
      footer={<AuditFooter createdAt={feed.createdAt} updatedAt={feed.updatedAt} />}
    >
      <DetailSection>
        <DetailRow label="Tipo" value={feed.type && <Badge variant="neutral" size="sm">{FEED_TYPE_LABEL[feed.type] ?? feed.type}</Badge>} />
        <DetailRow label="Proteína" value={feed.proteinPercentage != null ? `${feed.proteinPercentage}% PB` : undefined} />
        <DetailRow label="Cochos usando agora" value={String(usingTroughs.length)} mono />
      </DetailSection>

      <MoreDetails rows={[
        ['Fabricante', feed.manufacturer],
        ['Observações', feed.notes],
      ]} />

      <DetailSection title="Estoque">
        {stock ? (
          <RelatedList
            empty=""
            items={[{
              id: stock.id,
              primary: <span className="font-data tabular-nums">{stock.quantity} {stock.unit}</span>,
              secondary: `Mínimo ${stock.minimumStock} ${stock.unit}${stock.expiryDate ? ` · validade ${formatDate(stock.expiryDate)}` : ''}`,
              trailing: <>
                {stock.quantity <= stock.minimumStock && <Badge variant="alert" size="sm">Baixo</Badge>}
                {stock.expiryDate && stock.expiryDate < today && <Badge variant="alert" size="sm">Vencido</Badge>}
              </>,
              onClick: () => setOpenStock(stock.id),
            }]}
          />
        ) : (
          <p className="text-caption text-gray-400">Sem estoque registrado.</p>
        )}
      </DetailSection>

      {usingTroughs.length > 0 && (
        <DetailSection title="Cochos com este alimento">
          <RelatedList
            empty=""
            items={usingTroughs.map((t) => ({
              id: t.id,
              icon: <Droplets size={14} />,
              primary: t.identifier,
              onClick: () => navigate(`/feed-troughs/${t.id}`),
            }))}
          />
        </DetailSection>
      )}

      <DetailSection title={`Abastecimentos recentes (${feedRefills.length})`}>
        <RelatedList
          empty="Nenhum abastecimento com este alimento."
          items={feedRefills.slice(0, 30).map((r) => ({
            id: r.id,
            icon: <Droplets size={14} />,
            primary: `Cocho ${troughLabel(r.troughId)}`,
            secondary: formatDate(r.date),
            trailing: r.addedKg != null ? <span className="font-data text-caption text-gray-500 tabular-nums">+{formatWeight(r.addedKg)}</span> : undefined,
            onClick: () => setOpenRefill(r.id),
          }))}
        />
      </DetailSection>

      <RefillRecordModal id={openRefill} onClose={() => setOpenRefill(null)} />
      <StockRecordModal kind="feed" id={openStock} onClose={() => setOpenStock(null)} />

      <Modal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remover alimento?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={handleRemove}>Remover</Button>
          </>
        }
      >
        <p className="text-body text-gray-600">
          O alimento será desativado por <strong>exclusão lógica</strong>. O estoque e os
          abastecimentos permanecem e ele pode ser restaurado depois.
        </p>
      </Modal>
    </DetailPage>
  )
}
