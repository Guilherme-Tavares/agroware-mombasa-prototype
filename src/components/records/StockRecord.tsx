import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { formatDate } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import RecordModal from '@/components/detail/RecordModal.tsx'
import { DetailRow } from '@/components/detail/DetailView.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Input from '@/components/ui/Input.tsx'

export type StockKind = 'medication' | 'feed'

/**
 * Detalhe do estoque de um insumo (saldo, mínimo, lote de fabricação,
 * validade), com link para o insumo. A edição corrige o saldo (inventário),
 * o mínimo, o lote e a validade.
 */
export default function StockRecordModal({ kind, id, onClose }: { kind: StockKind; id: string | null; onClose: () => void }) {
  const { can } = useAccess()
  const medStock = useFarmStore((s) => (kind === 'medication' ? s.medicationStocks.find((x) => x.id === id) : undefined))
  const feedStock = useFarmStore((s) => (kind === 'feed' ? s.feedStocks.find((x) => x.id === id) : undefined))
  const medications = useFarmStore((s) => s.medications)
  const feeds = useFarmStore((s) => s.feeds)
  const updateMed = useFarmStore((s) => s.updateMedicationStock)
  const removeMed = useFarmStore((s) => s.removeMedicationStock)
  const updateFeed = useFarmStore((s) => s.updateFeedStock)
  const removeFeed = useFarmStore((s) => s.removeFeedStock)
  const [f, setF] = useState({ quantity: '', minimum: '', batch: '', expiry: '' })

  const stock = medStock ?? feedStock
  if (!stock) return null
  const item = medStock
    ? { name: medications.find((m) => m.id === medStock.medicationId)?.commercialName ?? 'Medicamento', to: `/medications/${medStock.medicationId}` }
    : { name: feeds.find((x) => x.id === feedStock!.feedId)?.name ?? 'Alimento', to: `/feeds/${feedStock!.feedId}` }
  const low = stock.quantity <= stock.minimumStock
  const today = todayISO()
  const expired = !!stock.expiryDate && stock.expiryDate < today
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))

  function save(): string[] {
    const quantity = Number(f.quantity)
    const minimumStock = Number(f.minimum)
    if (f.quantity === '' || quantity < 0) return ['O saldo não pode ser negativo.']
    if (f.minimum === '' || minimumStock < 0) return ['O estoque mínimo não pode ser negativo.']
    const changes = { quantity, minimumStock, expiryDate: f.expiry || undefined }
    if (medStock) updateMed(medStock.id, { ...changes, batchNumber: f.batch.trim() || undefined })
    else updateFeed(stock!.id, changes)
    return []
  }

  return (
    <RecordModal
      isOpen={!!id}
      onClose={onClose}
      title="Estoque"
      subtitle={item.name}
      removed={stock.active === false}
      canWrite={can.writeHusbandry}
      createdAt={stock.createdAt}
      updatedAt={stock.updatedAt}
      view={
        <>
          <DetailRow label={medStock ? 'Medicamento' : 'Alimento'} value={<Link to={item.to} className="text-primary hover:underline">{item.name}</Link>} />
          <DetailRow
            label="Saldo"
            value={<span className="inline-flex items-center gap-2">{stock.quantity} {stock.unit}{low && <Badge variant="alert" size="sm">Abaixo do mínimo</Badge>}</span>}
            mono
          />
          <DetailRow label="Estoque mínimo" value={`${stock.minimumStock} ${stock.unit}`} mono />
          <DetailRow label="Última entrada" value={formatDate(stock.entryDate)} />
          {medStock && <DetailRow label="Lote de fabricação" value={medStock.batchNumber} />}
          <DetailRow
            label="Validade"
            value={stock.expiryDate && <span className="inline-flex items-center gap-2">{formatDate(stock.expiryDate)}{expired && <Badge variant="alert" size="sm">Vencido</Badge>}</span>}
          />
        </>
      }
      onStartEdit={() => setF({
        quantity: String(stock.quantity),
        minimum: String(stock.minimumStock),
        batch: medStock?.batchNumber ?? '',
        expiry: stock.expiryDate ?? '',
      })}
      editForm={
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <Input label={`Saldo (${stock.unit})`} type="number" min="0" step="0.01" value={f.quantity} onChange={(e) => set('quantity', e.target.value)} helperText="Correção de inventário" />
            <Input label={`Mínimo (${stock.unit})`} type="number" min="0" step="0.01" value={f.minimum} onChange={(e) => set('minimum', e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            {medStock && <Input label="Lote de fabricação" value={f.batch} onChange={(e) => set('batch', e.target.value)} />}
            <Input label="Validade" type="date" value={f.expiry} onChange={(e) => set('expiry', e.target.value)} />
          </div>
          <p className="text-caption text-gray-400">Entradas novas continuam pelo registro de entrada de estoque, que soma ao saldo.</p>
        </div>
      }
      onSave={save}
      savedMessage="Estoque corrigido."
      removeDescription="O saldo deixa de ser usado nas aplicações e abastecimentos. Uma entrada nova cria outro estoque para o insumo."
      onRemove={() => { if (medStock) removeMed(medStock.id); else removeFeed(stock.id); return [] }}
      removedMessage="Estoque removido."
    />
  )
}
