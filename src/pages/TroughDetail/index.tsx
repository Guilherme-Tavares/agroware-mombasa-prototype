import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Droplets, Pencil, Trash2, RotateCcw, Gauge } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { formatDate, formatWeight } from '@/utils/format'
import { TROUGH_MATERIAL_LABEL } from '@/utils/labels'
import { troughStatus } from '@/domain/feedTrough'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import RefillRecordModal from '@/components/records/RefillRecord.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Modal from '@/components/ui/Modal.tsx'

const HP_VARIANT: Record<'ok' | 'warning' | 'alert', 'ok' | 'warning' | 'alert'> = {
  ok: 'ok', warning: 'warning', alert: 'alert',
}

export default function TroughDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const toast    = useToast()
  const { can }  = useAccess()

  const trough    = useFarmStore((s) => s.feedTroughs.find((t) => t.id === id))
  const divisions = useFarmStore((s) => s.divisions)
  const feeds     = useFarmStore((s) => s.feeds)
  const allRefills = useFarmStore((s) => s.feedTroughRefills)
  const updateFeedTrough = useFarmStore((s) => s.updateFeedTrough)

  const [confirmRemove, setConfirmRemove] = useState(false)
  const [openRefill, setOpenRefill] = useState<string | null>(null)

  if (!trough) {
    return <DetailNotFound icon={<Droplets size={28} />} title="Cocho não encontrado" backTo="/troughs" />
  }

  const inactive = trough.active === false
  const refills = allRefills
    .filter((r) => r.troughId === trough.id && r.active !== false)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  const division = divisions.find((d) => d.id === trough.divisionId)
  const feedName = (fid?: string) => (fid ? feeds.find((f) => f.id === fid)?.name : undefined)
  const { percentage: pct, level: status, remainingKg, autonomyDays: days, exhaustionDate } = troughStatus(trough, new Date())

  function handleRemove() {
    updateFeedTrough(trough!.id, { active: false, updatedAt: new Date().toISOString() })
    setConfirmRemove(false)
    toast.success('Cocho removido (exclusão lógica). O histórico foi preservado.')
  }
  function handleRestore() {
    updateFeedTrough(trough!.id, { active: true, updatedAt: new Date().toISOString() })
    toast.success('Cocho restaurado.')
  }

  return (
    <DetailPage
      title={trough.identifier}
      subtitle={division?.name ?? 'Sem divisão'}
      backTo="/troughs"
      badge={inactive ? <Badge variant="neutral">Removido</Badge> : undefined}
      actions={can.writeHusbandry && (inactive ? (
        <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={handleRestore} fullWidth>Restaurar</Button>
      ) : (
        <>
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/troughs/${trough.id}/edit`)}>Editar</Button>
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmRemove(true)} className="text-alert">Remover</Button>
        </>
      ))}
      footer={<AuditFooter createdAt={trough.createdAt} updatedAt={trough.updatedAt} />}
    >
      <DetailSection>
        <DetailRow label="Nível estimado hoje" value={<Badge variant={HP_VARIANT[status]} size="sm">{Math.round(pct)}%</Badge>} />
        <DetailRow label="Conteúdo" value={`${Math.round(remainingKg)} / ${trough.capacity} kg`} mono />
        <DetailRow label="Alimento atual" value={feedName(trough.currentFeedId)} />
        <DetailRow label="Consumo" value={`${trough.consumptionRate} kg/dia`} mono />
        <DetailRow label="Autonomia" value={days != null ? `~${days} dias${exhaustionDate ? ` (até ${formatDate(exhaustionDate)})` : ''}` : 'Sem taxa de consumo'} />
        <DetailRow label="Último abastecimento" value={trough.lastRefillDate ? formatDate(trough.lastRefillDate) : undefined} />
        <DetailRow label="Divisão" value={division && <Link to={`/divisions/${division.id}`} className="text-primary hover:underline">{division.name}</Link>} />
      </DetailSection>

      <MoreDetails rows={[
        ['Material', TROUGH_MATERIAL_LABEL[trough.material] ?? trough.material],
        ['Coberto', trough.covered == null ? undefined : trough.covered ? 'Sim' : 'Não'],
        ['Observações', trough.notes],
      ]} />

      {/* Operacional: autonomia do cocho e abastecimento (RF77) */}
      <button
        onClick={() => navigate(`/feed-troughs/${trough.id}`)}
        className="w-full flex items-center gap-3 p-4 rounded-2xl border border-primary/20 bg-primary-bg text-left hover:bg-primary/10 transition-colors"
      >
        <Gauge size={18} className="text-primary shrink-0" />
        <span className="flex-1 text-body text-gray-900">Autonomia e abastecimento</span>
        <span className="text-caption text-primary font-medium">Abrir</span>
      </button>

      <DetailSection title={`Histórico de abastecimentos (${refills.length})`}>
        <RelatedList
          empty="Nenhum abastecimento registrado."
          items={refills.map((r) => ({
            id: r.id,
            icon: <Droplets size={14} />,
            primary: `${formatWeight(r.initialKg)} · ${feedName(r.feedId) ?? 'Alimento'}`,
            secondary: `${formatDate(r.date)}${r.addedKg != null ? ` · colocou ${formatWeight(r.addedKg)}` : ''}`,
            onClick: () => setOpenRefill(r.id),
          }))}
        />
      </DetailSection>

      <RefillRecordModal id={openRefill} onClose={() => setOpenRefill(null)} />

      <Modal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remover cocho?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={handleRemove}>Remover</Button>
          </>
        }
      >
        <p className="text-body text-gray-600">
          O cocho será desativado por <strong>exclusão lógica</strong>. O histórico de
          abastecimentos é preservado e ele pode ser restaurado depois.
        </p>
      </Modal>
    </DetailPage>
  )
}
