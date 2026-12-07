import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CirclePile, Pencil, Trash2, RotateCcw, Beef, TrendingUp, ArrowLeftRight, CalendarCheck } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { isBovineActive } from '@/domain/bovine'
import { isOpenInterval } from '@/domain/intervals'
import { averageGMDByHeads } from '@/domain/gmd'
import { calculateStockingRate, weightToUA } from '@/domain/stocking'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { formatDate, formatWeight, formatGMD, formatStockingRate } from '@/utils/format'
import { HERD_PURPOSE_LABEL as PURPOSE_LABEL, SANITARY_STATUS_LABEL } from '@/utils/labels'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import { SeasonGmdChart } from '@/components/detail/DetailCharts.tsx'
import PassageRecordModal from '@/components/records/PassageRecord.tsx'
import AllocationRecordModal from '@/components/records/AllocationRecord.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Modal from '@/components/ui/Modal.tsx'

type OpenRecord = { kind: 'passage' | 'allocation'; id: string } | null

export default function HerdDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const toast    = useToast()
  const { can }  = useAccess()

  const herd        = useFarmStore((s) => s.herds.find((h) => h.id === id))
  const bovines     = useFarmStore((s) => s.bovines)
  const seasons     = useFarmStore((s) => s.seasons)
  const passages    = useFarmStore((s) => s.seasonPassages)
  const allocations = useFarmStore((s) => s.allocations)
  const divisions   = useFarmStore((s) => s.divisions)
  const events      = useFarmStore((s) => s.sanitaryEvents)
  const updateHerd  = useFarmStore((s) => s.updateHerd)

  const [confirmRemove, setConfirmRemove] = useState(false)
  const [open, setOpen] = useState<OpenRecord>(null)

  const members = useMemo(
    () => bovines.filter((b) => b.herdId === id && isBovineActive(b)).sort((a, b) => (a.earTag ?? a.name).localeCompare(b.earTag ?? b.name)),
    [bovines, id],
  )
  const avgWeight = members.length ? members.reduce((s, b) => s + b.currentWeight, 0) / members.length : 0
  const seasonStart = (sid: string) => seasons.find((s) => s.id === sid)?.startDate ?? ''
  // Mais recente primeiro, pela data de início da temporada (o id é aleatório).
  const herdPassages = useMemo(
    () => passages
      .filter((p) => p.herdId === id && p.active !== false)
      .sort((a, b) => seasonStart(b.seasonId).localeCompare(seasonStart(a.seasonId))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [passages, seasons, id],
  )
  const herdAllocations = useMemo(
    () => allocations.filter((a) => a.herdId === id && a.active !== false).sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [allocations, id],
  )
  const herdEvents = useMemo(
    () => events.filter((e) => e.herdId === id && e.active !== false).sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate)),
    [events, id],
  )

  if (!herd) {
    return <DetailNotFound icon={<CirclePile size={28} />} title="Rebanho não encontrado" backTo="/herds" />
  }

  const inactive = herd.active === false
  const seasonName = (sid: string) => seasons.find((s) => s.id === sid)?.name ?? 'Temporada'
  const divName = (did: string) => divisions.find((d) => d.id === did)?.name ?? 'Divisão'
  const activeAlloc = herdAllocations.find(isOpenInterval)
  const allocDivision = activeAlloc ? divisions.find((d) => d.id === activeAlloc.divisionId) : undefined
  const totalUA = members.length * weightToUA(avgWeight)
  const uaHa = allocDivision ? calculateStockingRate(members.length, avgWeight, allocDivision.area) : null
  const avgGmd = herdPassages.length ? averageGMDByHeads(herdPassages) : null
  const chartBars = [...herdPassages].reverse().map((p) => ({ label: seasonName(p.seasonId), gmd: p.gmd }))

  function handleRemove() {
    updateHerd(herd!.id, { active: false, updatedAt: new Date().toISOString() })
    setConfirmRemove(false)
    toast.success('Rebanho removido (exclusão lógica). O histórico foi preservado.')
  }
  function handleRestore() {
    updateHerd(herd!.id, { active: true, updatedAt: new Date().toISOString() })
    toast.success('Rebanho restaurado.')
  }

  return (
    <DetailPage
      title={herd.name}
      subtitle={PURPOSE_LABEL[herd.purpose] ?? herd.purpose}
      backTo="/herds"
      badge={inactive ? <Badge variant="neutral">Removido</Badge> : herd.closedAt ? <Badge variant="neutral">Encerrado</Badge> : undefined}
      actions={can.writeHusbandry && (inactive ? (
        <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={handleRestore} fullWidth>Restaurar</Button>
      ) : (
        <>
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/herds/${herd.id}/edit`)}>Editar</Button>
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmRemove(true)} className="text-alert">Remover</Button>
        </>
      ))}
      footer={<AuditFooter createdAt={herd.createdAt} updatedAt={herd.updatedAt} />}
    >
      <DetailSection>
        <DetailRow label="Finalidade" value={
          <Badge variant={herd.purpose === 'engorda' ? 'warning' : 'info'} size="sm">{PURPOSE_LABEL[herd.purpose] ?? herd.purpose}</Badge>
        } />
        <DetailRow label="Formação" value={formatDate(herd.formedAt)} />
        <DetailRow label="Cabeças ativas" value={String(members.length)} mono />
        <DetailRow label="Peso médio" value={members.length > 0 ? formatWeight(avgWeight) : undefined} mono />
        <DetailRow label="Unidades animais" value={members.length > 0 ? `${totalUA.toFixed(1).replace('.', ',')} UA` : undefined} mono />
        <DetailRow
          label="Lotação atual"
          value={allocDivision
            ? <Link to={`/divisions/${allocDivision.id}`} className="text-primary hover:underline">{allocDivision.name}{uaHa !== null ? ` · ${formatStockingRate(uaHa)}` : ''}</Link>
            : 'Não alocado'}
        />
        <DetailRow label="GMD médio (passagens)" value={avgGmd !== null ? formatGMD(avgGmd) : undefined} mono />
      </DetailSection>

      <MoreDetails rows={[
        ['Meta de peso de saída', herd.targetExitWeightKg != null ? formatWeight(herd.targetExitWeightKg) : undefined],
        ['Meta de GMD', herd.targetGmdKg != null ? formatGMD(herd.targetGmdKg) : undefined],
        ['Encerramento', herd.closedAt ? formatDate(herd.closedAt) : undefined],
        ['Observações', herd.notes],
      ]} />

      <DetailSection title={`Desempenho por temporada (${herdPassages.length})`}>
        {chartBars.length >= 2 && <div className="mb-3"><SeasonGmdChart bars={chartBars} /></div>}
        <RelatedList
          empty="Nenhuma passagem registrada."
          items={herdPassages.map((p) => ({
            id: p.id,
            icon: <TrendingUp size={14} />,
            primary: seasonName(p.seasonId),
            secondary: `${p.initialWeight}→${p.finalWeight} kg · ${p.days} dias`,
            trailing: <Badge variant="ok" size="sm">{formatGMD(p.gmd)}</Badge>,
            onClick: () => setOpen({ kind: 'passage', id: p.id }),
          }))}
        />
      </DetailSection>

      <DetailSection title={`Animais (${members.length})`}>
        <RelatedList
          empty="Nenhum bovino ativo no rebanho."
          items={members.map((b) => ({
            id: b.id,
            icon: <Beef size={14} />,
            primary: `${b.name}${b.earTag ? ` · ${b.earTag}` : ''}`,
            trailing: <span className="font-data text-caption text-gray-500 tabular-nums">{formatWeight(b.currentWeight)}</span>,
            onClick: () => navigate(`/bovines/${b.id}`),
          }))}
        />
      </DetailSection>

      <DetailSection title={`Histórico de lotação (${herdAllocations.length})`}>
        <RelatedList
          empty="Nenhuma lotação registrada."
          items={herdAllocations.map((a) => ({
            id: a.id,
            icon: <ArrowLeftRight size={14} />,
            primary: divName(a.divisionId),
            secondary: `${formatDate(a.startDate)}${a.endDate ? ` a ${formatDate(a.endDate)}` : ' até hoje'}`,
            trailing: isOpenInterval(a) ? <Badge variant="ok" size="sm">Atual</Badge> : undefined,
            onClick: () => setOpen({ kind: 'allocation', id: a.id }),
          }))}
        />
      </DetailSection>

      <DetailSection title={`Eventos sanitários (${herdEvents.length})`}>
        <RelatedList
          empty="Nenhum evento sanitário para o rebanho."
          items={herdEvents.map((e) => ({
            id: e.id,
            icon: <CalendarCheck size={14} />,
            primary: e.type,
            secondary: formatDate(e.scheduledDate),
            trailing: <Badge variant={e.status === 'executado' ? 'ok' : e.status === 'pendente' ? 'warning' : 'neutral'} size="sm">{SANITARY_STATUS_LABEL[e.status]}</Badge>,
            onClick: () => navigate(`/sanitary-events/${e.id}`),
          }))}
        />
      </DetailSection>

      <PassageRecordModal id={open?.kind === 'passage' ? open.id : null} onClose={() => setOpen(null)} />
      <AllocationRecordModal id={open?.kind === 'allocation' ? open.id : null} onClose={() => setOpen(null)} />

      <Modal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remover rebanho?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={handleRemove}>Remover</Button>
          </>
        }
      >
        <p className="text-body text-gray-600">
          O rebanho será desativado por <strong>exclusão lógica</strong>. O histórico
          (passagens, lotações) é preservado e ele pode ser restaurado. Os bovinos não são afetados.
        </p>
      </Modal>
    </DetailPage>
  )
}
