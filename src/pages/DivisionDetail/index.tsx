import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Layers, Pencil, Trash2, RotateCcw, Droplets, ArrowLeftRight, CirclePile } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { isBovineActive } from '@/domain/bovine'
import { isOpenInterval } from '@/domain/intervals'
import { divisionStockingRate, getStockingStatus, supportCapacity } from '@/domain/stocking'
import { troughStatus } from '@/domain/feedTrough'
import { formatArea, formatDate, formatStockingRate } from '@/utils/format'
import { DIVISION_TYPE_LABEL } from '@/utils/labels'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import PolygonPreview from '@/components/detail/PolygonPreview.tsx'
import AllocationRecordModal from '@/components/records/AllocationRecord.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Modal from '@/components/ui/Modal.tsx'

const STATUS_BADGE = { ok: 'ok', warning: 'warning', alert: 'alert' } as const

export default function DivisionDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const toast    = useToast()
  const { can }  = useAccess()

  const division    = useFarmStore((s) => s.divisions.find((d) => d.id === id))
  const farms       = useFarmStore((s) => s.farms)
  const forages     = useFarmStore((s) => s.forages)
  const feedTroughs = useFarmStore((s) => s.feedTroughs)
  const herds       = useFarmStore((s) => s.herds)
  const bovines     = useFarmStore((s) => s.bovines)
  const allocations = useFarmStore((s) => s.allocations)
  const updateDivision = useFarmStore((s) => s.updateDivision)

  const [confirmRemove, setConfirmRemove] = useState(false)
  const [openAlloc, setOpenAlloc] = useState<string | null>(null)

  const troughs = useMemo(() => feedTroughs.filter((t) => t.divisionId === id && t.active !== false), [feedTroughs, id])
  const divAllocations = useMemo(
    () => allocations
      .filter((a) => a.divisionId === id && a.active !== false)
      .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? '')),
    [allocations, id],
  )
  // Rebanhos lotados agora, com cabeças e peso médio dos bovinos ativos.
  const loads = useMemo(() => divAllocations.filter(isOpenInterval).map((a) => {
    const members = bovines.filter((b) => b.herdId === a.herdId && isBovineActive(b))
    const avg = members.length ? members.reduce((s, b) => s + b.currentWeight, 0) / members.length : 0
    return { allocation: a, herd: herds.find((h) => h.id === a.herdId), headCount: members.length, averageWeightKg: avg }
  }), [divAllocations, bovines, herds])

  if (!division) {
    return <DetailNotFound icon={<Layers size={28} />} title="Divisão não encontrada" backTo="/divisions" />
  }

  const inactive = division.active === false
  const farm = farms.find((f) => f.id === division.farmId)
  const forage = division.forageId ? forages.find((f) => f.id === division.forageId) : undefined
  const herdName = (hid: string) => herds.find((h) => h.id === hid)?.name ?? 'Rebanho'
  const capacity = supportCapacity(division, forage?.name)
  const stocking = divisionStockingRate(loads, division.area)
  const stockingStatus = getStockingStatus(stocking, capacity)
  const today = new Date()

  function handleRemove() {
    updateDivision(division!.id, { active: false, updatedAt: new Date().toISOString() })
    setConfirmRemove(false)
    toast.success('Divisão removida (exclusão lógica). O histórico foi preservado.')
  }
  function handleRestore() {
    updateDivision(division!.id, { active: true, updatedAt: new Date().toISOString() })
    toast.success('Divisão restaurada.')
  }

  return (
    <DetailPage
      title={division.name}
      subtitle={DIVISION_TYPE_LABEL[division.type] ?? division.type}
      backTo="/divisions"
      badge={inactive ? <Badge variant="neutral">Removida</Badge> : undefined}
      actions={can.writeHusbandry && (inactive ? (
        <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={handleRestore} fullWidth>Restaurar</Button>
      ) : (
        <>
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/divisions/${division.id}/edit`)}>Editar</Button>
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmRemove(true)} className="text-alert">Remover</Button>
        </>
      ))}
      footer={<AuditFooter createdAt={division.createdAt} updatedAt={division.updatedAt} />}
    >
      <DetailSection>
        <PolygonPreview
          outline={farm ? { geo: farm.geoPolygon, plane: farm.polygon } : undefined}
          area={{ geo: division.geoPolygon, plane: division.polygon }}
        />
        <div className="mt-3">
          <DetailRow label="Área" value={formatArea(division.area)} mono />
          <DetailRow label="Situação" value={<Badge variant={division.status === 'active' ? 'ok' : 'neutral'} size="sm">{division.status === 'active' ? 'Ativa' : 'Inativa'}</Badge>} />
          <DetailRow label="Forragem ativa" value={forage ? `${forage.name}${division.forageStartDate ? ` desde ${formatDate(division.forageStartDate)}` : ''}` : 'Sem forrageira'} />
          <DetailRow
            label="Capacidade de suporte"
            value={`${formatStockingRate(capacity)}${division.supportCapacityUaHa ? ' (informada)' : ' (referência da forrageira)'}`}
          />
          <DetailRow
            label="Lotação praticada"
            value={<span className="inline-flex items-center gap-2 font-data tabular-nums">
              {formatStockingRate(stocking)}
              {loads.length > 0 && <Badge variant={STATUS_BADGE[stockingStatus]} size="sm">{Math.round((stocking / capacity) * 100)}% da capacidade</Badge>}
            </span>}
          />
        </div>
      </DetailSection>

      <MoreDetails rows={[
        ['Capacidade informada', division.supportCapacityUaHa ? formatStockingRate(division.supportCapacityUaHa) : undefined],
        ['Propriedade', farm?.name],
        ['Observações', division.notes],
      ]} />

      <DetailSection title={`Rebanhos lotados (${loads.length})`}>
        <RelatedList
          empty="Nenhum rebanho nesta divisão agora."
          items={loads.map((l) => ({
            id: l.allocation.id,
            icon: <CirclePile size={14} />,
            primary: l.herd?.name ?? 'Rebanho',
            secondary: `Desde ${formatDate(l.allocation.startDate)} · ${l.headCount} cab.`,
            onClick: l.herd ? () => navigate(`/herds/${l.herd!.id}`) : undefined,
          }))}
        />
      </DetailSection>

      <DetailSection title={`Cochos (${troughs.length})`}>
        <RelatedList
          empty="Nenhum cocho nesta divisão."
          items={troughs.map((t) => {
            const st = troughStatus(t, today)
            return {
              id: t.id,
              icon: <Droplets size={14} />,
              primary: t.identifier,
              secondary: `${Math.round(st.remainingKg)} de ${t.capacity} kg estimados hoje`,
              trailing: <Badge variant={STATUS_BADGE[st.level]} size="sm">{Math.round(st.percentage)}%</Badge>,
              onClick: () => navigate(`/feed-troughs/${t.id}`),
            }
          })}
        />
      </DetailSection>

      <DetailSection title={`Histórico de lotação (${divAllocations.length})`}>
        <RelatedList
          empty="Nenhuma lotação registrada."
          items={divAllocations.map((a) => ({
            id: a.id,
            icon: <ArrowLeftRight size={14} />,
            primary: herdName(a.herdId),
            secondary: `${formatDate(a.startDate)}${a.endDate ? ` a ${formatDate(a.endDate)}` : ' até hoje'}${a.headCount != null ? ` · ${a.headCount} cab.` : ''}`,
            trailing: isOpenInterval(a) ? <Badge variant="ok" size="sm">Atual</Badge> : undefined,
            onClick: () => setOpenAlloc(a.id),
          }))}
        />
      </DetailSection>

      {farm && <p className="text-[11px] text-gray-400 text-center">Propriedade: <Link to={`/properties/${farm.id}`} className="text-primary hover:underline">{farm.name}</Link></p>}

      <AllocationRecordModal id={openAlloc} onClose={() => setOpenAlloc(null)} />

      <Modal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remover divisão?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={handleRemove}>Remover</Button>
          </>
        }
      >
        <p className="text-body text-gray-600">
          A divisão será desativada por <strong>exclusão lógica</strong>: sai das listas
          ativas, mas o histórico (lotações, cochos) é preservado e ela pode ser restaurada.
        </p>
      </Modal>
    </DetailPage>
  )
}
