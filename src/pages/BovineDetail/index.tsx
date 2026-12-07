import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CircleSmall, Pencil, Trash2, RotateCcw, Scale, Link2, Syringe, Truck, Receipt, HeartOff, Undo2 } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import {
  ADMINISTRATION_ROUTE_LABEL, BOVINE_CATEGORY_LABEL, BOVINE_ORIGIN_LABEL, BOVINE_STATUS_LABEL,
  SALE_STATUS_LABEL, WEIGHING_METHOD_LABEL,
} from '@/utils/labels'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { gmdFromWeighings } from '@/domain/gmd'
import { isOpenInterval } from '@/domain/intervals'
import { withdrawalUntil } from '@/domain/withdrawal'
import { formatWeight, formatDate, formatAge, formatGMD, formatCurrency } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import { WeightChart } from '@/components/detail/DetailCharts.tsx'
import WeighingRecordModal from '@/components/records/WeighingRecord.tsx'
import MembershipRecordModal from '@/components/records/MembershipRecord.tsx'
import ApplicationRecordModal from '@/components/records/ApplicationRecord.tsx'
import TransferRecordModal from '@/components/records/TransferRecord.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Modal from '@/components/ui/Modal.tsx'
import Input from '@/components/ui/Input.tsx'

type OpenRecord = { kind: 'weighing' | 'membership' | 'application' | 'transfer'; id: string } | null

export default function BovineDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const toast    = useToast()
  const { can }  = useAccess()

  const bovine       = useFarmStore((s) => s.bovines.find((b) => b.id === id))
  const herds        = useFarmStore((s) => s.herds)
  const divisions    = useFarmStore((s) => s.divisions)
  const allocations  = useFarmStore((s) => s.allocations)
  const weighings    = useFarmStore((s) => s.weighings)
  const memberships  = useFarmStore((s) => s.memberships)
  const applications = useFarmStore((s) => s.medicationApplications)
  const medications  = useFarmStore((s) => s.medications)
  const transfers    = useFarmStore((s) => s.bovineTransfers)
  const farms        = useFarmStore((s) => s.farms)
  const sales        = useFarmStore((s) => s.sales)
  const saleItems    = useFarmStore((s) => s.saleItems)
  const updateBovine = useFarmStore((s) => s.updateBovine)
  const registerDeath = useFarmStore((s) => s.registerDeath)
  const undoDeath    = useFarmStore((s) => s.undoDeath)

  const [confirmRemove, setConfirmRemove] = useState(false)
  const [deathOpen, setDeathOpen] = useState(false)
  const [deathDate, setDeathDate] = useState(todayISO())
  const [deathCause, setDeathCause] = useState('')
  const [deathErrors, setDeathErrors] = useState<string[]>([])
  const [confirmUndoDeath, setConfirmUndoDeath] = useState(false)
  const [open, setOpen] = useState<OpenRecord>(null)

  const history = useMemo(
    () => weighings
      .filter((w) => w.bovineId === id && w.active !== false)
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
    [weighings, id],
  )
  const bovineMemberships = useMemo(
    () => memberships.filter((m) => m.bovineId === id && m.active !== false).sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [memberships, id],
  )
  const bovineApps = useMemo(
    () => applications.filter((a) => a.bovineId === id && a.active !== false).sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)),
    [applications, id],
  )
  const bovineTransfers = useMemo(
    () => transfers.filter((t) => t.bovineId === id && t.active !== false).sort((a, b) => b.date.localeCompare(a.date)),
    [transfers, id],
  )
  // Vendas em que o bovino é item (a confirmada, se houver, vem primeiro).
  const bovineSales = useMemo(() => {
    const saleIds = new Set(saleItems.filter((i) => i.bovineId === id && i.active !== false).map((i) => i.saleId))
    return sales
      .filter((s) => saleIds.has(s.id) && s.active !== false)
      .sort((a, b) => Number(b.status === 'confirmada') - Number(a.status === 'confirmada') || b.date.localeCompare(a.date))
  }, [sales, saleItems, id])

  if (!bovine) {
    return <DetailNotFound icon={<CircleSmall size={28} />} title="Bovino não encontrado" backTo="/bovines" />
  }

  // Removido = exclusão lógica (pode restaurar). Vendido, óbito ou
  // transferido = saiu da propriedade; o registro fica só para consulta.
  const inactive = bovine.active === false
  const departed = bovine.status !== 'ativo'
  const herd = bovine.herdId ? herds.find((h) => h.id === bovine.herdId) : undefined
  const alloc = herd ? allocations.find((a) => a.herdId === herd.id && isOpenInterval(a)) : undefined
  const division = alloc ? divisions.find((d) => d.id === alloc.divisionId) : undefined
  const gmd = gmdFromWeighings(history)
  const today = todayISO()
  const withdrawal = withdrawalUntil(applications, bovine.id, today)
  const medName = (mid: string) => medications.find((m) => m.id === mid)?.commercialName ?? 'Medicamento'
  const farmName = (fid: string) => farms.find((f) => f.id === fid)?.name ?? 'Propriedade'
  const herdName = (hid: string) => herds.find((h) => h.id === hid)?.name ?? 'Rebanho'
  const soldIn = bovineSales.find((s) => s.status === 'confirmada')

  function handleRemove() {
    updateBovine(bovine!.id, { active: false, updatedAt: new Date().toISOString() })
    setConfirmRemove(false)
    toast.success('Bovino removido (exclusão lógica). O histórico foi preservado.')
  }
  function handleRegisterDeath() {
    const errors = registerDeath(bovine!.id, { date: deathDate, cause: deathCause })
    if (errors.length) { setDeathErrors(errors); return }
    setDeathOpen(false)
    toast.success('Óbito registrado. O bovino saiu do rebanho.')
  }
  function handleUndoDeath() {
    const errors = undoDeath(bovine!.id)
    setConfirmUndoDeath(false)
    if (errors.length) { toast.error(errors[0]); return }
    toast.success('Óbito desfeito. Inclua o bovino num rebanho, se for o caso.')
  }
  function handleRestore() {
    updateBovine(bovine!.id, { active: true, updatedAt: new Date().toISOString() })
    toast.success('Bovino restaurado.')
  }

  const link = (to: string, text: string) => <Link to={to} className="text-primary hover:underline">{text}</Link>

  return (
    <DetailPage
      title={bovine.name}
      subtitle={bovine.earTag ? `Brinco ${bovine.earTag}` : 'Sem brinco'}
      backTo="/bovines"
      badge={inactive
        ? <Badge variant="neutral">Removido</Badge>
        : <Badge variant={departed ? 'neutral' : 'ok'}>{BOVINE_STATUS_LABEL[bovine.status]}{bovine.exitDate ? ` em ${formatDate(bovine.exitDate)}` : ''}</Badge>}
      actions={can.writeHusbandry && (
        inactive ? (
          <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={handleRestore} fullWidth>Restaurar</Button>
        ) : bovine.status === 'obito' ? (
          <Button variant="secondary" icon={<Undo2 size={15} />} onClick={() => setConfirmUndoDeath(true)}>Desfazer óbito</Button>
        ) : !departed && (
          <>
            <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/bovines/${bovine.id}/edit`)}>Editar</Button>
            <Button
              variant="ghost"
              icon={<HeartOff size={15} />}
              onClick={() => { setDeathDate(todayISO()); setDeathCause(''); setDeathErrors([]); setDeathOpen(true) }}
            >
              Registrar óbito
            </Button>
            <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmRemove(true)} className="text-alert">Remover</Button>
          </>
        )
      )}
      footer={<AuditFooter createdAt={bovine.createdAt} updatedAt={bovine.updatedAt} />}
    >
      {/* Identificação */}
      <DetailSection>
        <div className="flex items-center gap-4 pb-3 mb-1 border-b border-gray-100">
          <span className="w-20 h-20 rounded-xl bg-gray-100 overflow-hidden flex items-center justify-center shrink-0">
            {bovine.photoBase64
              ? <img src={bovine.photoBase64} alt="" className="w-full h-full object-cover" />
              : <CircleSmall size={28} className="text-gray-300" />}
          </span>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="info" size="sm">{bovine.sex === 'M' ? 'Macho' : 'Fêmea'}</Badge>
            <Badge variant="neutral" size="sm">{bovine.breed}</Badge>
            {bovine.category && <Badge variant="neutral" size="sm">{BOVINE_CATEGORY_LABEL[bovine.category]}</Badge>}
            <Badge variant="neutral" size="sm">{BOVINE_ORIGIN_LABEL[bovine.origin] ?? bovine.origin}</Badge>
          </div>
        </div>
        <DetailRow label="Rebanho atual" value={herd ? link(`/herds/${herd.id}`, herd.name) : 'Sem rebanho'} />
        <DetailRow label="Divisão atual" value={division ? link(`/divisions/${division.id}`, division.name) : 'Sem lotação'} />
        <DetailRow label="Peso atual" value={`${formatWeight(bovine.currentWeight)}${bovine.lastWeighDate ? ` em ${formatDate(bovine.lastWeighDate)}` : ''}`} mono />
        <DetailRow label="GMD individual" value={gmd !== null ? formatGMD(gmd) : 'Precisa de duas pesagens'} mono={gmd !== null} />
        <DetailRow label="Nascimento" value={bovine.birthDate ? `${formatDate(bovine.birthDate)} · ${formatAge(bovine.birthDate)}` : undefined} />
        <DetailRow
          label="Carência"
          value={withdrawal ? <Badge variant="warning" size="sm">Em carência até {formatDate(withdrawal)}</Badge> : 'Liberado'}
        />
        {soldIn && <DetailRow label="Venda" value={link(`/sales/${soldIn.id}`, `${soldIn.code} · ${formatDate(soldIn.date)}`)} />}
      </DetailSection>

      <MoreDetails rows={[
        ['Categoria', bovine.category ? BOVINE_CATEGORY_LABEL[bovine.category] : undefined],
        ['Pelagem', bovine.coatColor],
        ['Marca a ferro', bovine.brandMark],
        ['Procedência', bovine.provenance],
        ['Data de entrada', bovine.entryDate ? formatDate(bovine.entryDate) : undefined],
        ['Peso de entrada', bovine.entryWeightKg != null ? formatWeight(bovine.entryWeightKg) : undefined],
        ['Valor de aquisição', bovine.acquisitionValue != null ? formatCurrency(bovine.acquisitionValue) : undefined],
        ['Data de baixa', bovine.exitDate ? formatDate(bovine.exitDate) : undefined],
        ['Observações', bovine.notes],
      ]} />

      <DetailSection title={`Pesagens (${history.length})`}>
        {history.length >= 2 && <div className="mb-3"><WeightChart points={history} /></div>}
        <RelatedList
          empty="Nenhuma pesagem registrada."
          items={history.map((w) => ({
            id: w.id,
            icon: <Scale size={14} />,
            primary: formatWeight(w.weightKg, 1),
            secondary: formatDate(w.date),
            trailing: <Badge variant="neutral" size="sm">{WEIGHING_METHOD_LABEL[w.method] ?? w.method}</Badge>,
            onClick: () => setOpen({ kind: 'weighing', id: w.id }),
          }))}
        />
      </DetailSection>

      <DetailSection title={`Pertencimentos (${bovineMemberships.length})`}>
        <RelatedList
          empty="Nunca esteve em rebanho."
          items={bovineMemberships.map((m) => ({
            id: m.id,
            icon: <Link2 size={14} />,
            primary: herdName(m.herdId),
            secondary: `${formatDate(m.startDate)}${m.endDate ? ` a ${formatDate(m.endDate)}` : ' até hoje'}`,
            trailing: isOpenInterval(m) ? <Badge variant="ok" size="sm">Atual</Badge> : undefined,
            onClick: () => setOpen({ kind: 'membership', id: m.id }),
          }))}
        />
      </DetailSection>

      <DetailSection title={`Aplicações (${bovineApps.length})`}>
        <RelatedList
          empty="Nenhuma aplicação registrada."
          items={bovineApps.map((a) => ({
            id: a.id,
            icon: <Syringe size={14} />,
            primary: medName(a.medicationId),
            secondary: `${formatDate(a.appliedAt.slice(0, 10))} · ${a.dose} ${a.doseUnit}${a.route ? ` · ${ADMINISTRATION_ROUTE_LABEL[a.route]}` : ''}`,
            trailing: a.withdrawalEndDate && today < a.withdrawalEndDate
              ? <Badge variant="warning" size="sm">Carência até {formatDate(a.withdrawalEndDate)}</Badge>
              : undefined,
            onClick: () => setOpen({ kind: 'application', id: a.id }),
          }))}
        />
      </DetailSection>

      {bovineTransfers.length > 0 && (
        <DetailSection title={`Transferências (${bovineTransfers.length})`}>
          <RelatedList
            empty=""
            items={bovineTransfers.map((t) => ({
              id: t.id,
              icon: <Truck size={14} />,
              primary: `${farmName(t.originPropertyId)} → ${farmName(t.destinationPropertyId)}`,
              secondary: formatDate(t.date),
              onClick: () => setOpen({ kind: 'transfer', id: t.id }),
            }))}
          />
        </DetailSection>
      )}

      {bovineSales.length > 0 && (
        <DetailSection title="Vendas">
          <RelatedList
            empty=""
            items={bovineSales.map((s) => ({
              id: s.id,
              icon: <Receipt size={14} />,
              primary: s.code,
              secondary: formatDate(s.date),
              trailing: <Badge variant={s.status === 'confirmada' ? 'ok' : 'neutral'} size="sm">{SALE_STATUS_LABEL[s.status]}</Badge>,
              onClick: () => navigate(`/sales/${s.id}`),
            }))}
          />
        </DetailSection>
      )}

      <WeighingRecordModal id={open?.kind === 'weighing' ? open.id : null} onClose={() => setOpen(null)} />
      <MembershipRecordModal id={open?.kind === 'membership' ? open.id : null} onClose={() => setOpen(null)} />
      <ApplicationRecordModal id={open?.kind === 'application' ? open.id : null} onClose={() => setOpen(null)} />
      <TransferRecordModal id={open?.kind === 'transfer' ? open.id : null} onClose={() => setOpen(null)} />

      <Modal
        isOpen={deathOpen}
        onClose={() => setDeathOpen(false)}
        title="Registrar óbito"
        description={`${bovine.name}${bovine.earTag ? ` · brinco ${bovine.earTag}` : ''}`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeathOpen(false)}>Cancelar</Button>
            <Button variant="danger" icon={<HeartOff size={15} />} onClick={handleRegisterDeath}>Registrar óbito</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input label="Data do óbito" type="date" required max={todayISO()} value={deathDate} onChange={(e) => { setDeathDate(e.target.value); setDeathErrors([]) }} />
          <Input label="Causa" maxLength={120} value={deathCause} onChange={(e) => setDeathCause(e.target.value)} helperText="Opcional. Fica nas observações do bovino." />
          {deathErrors.length > 0 && (
            <ul role="alert" className="text-caption text-alert-dark list-disc pl-4">
              {deathErrors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
          <p className="text-caption text-gray-500">
            O bovino passa a "Óbito", sai do rebanho e deixa de contar nas cabeças. Pesagens e aplicações continuam no histórico.
          </p>
        </div>
      </Modal>

      <Modal
        isOpen={confirmUndoDeath}
        onClose={() => setConfirmUndoDeath(false)}
        title="Desfazer óbito?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmUndoDeath(false)}>Cancelar</Button>
            <Button icon={<Undo2 size={15} />} onClick={handleUndoDeath}>Desfazer óbito</Button>
          </>
        }
      >
        <p className="text-body text-gray-600">
          O bovino volta a ativo. O pertencimento encerrado no óbito <strong>não</strong> é reaberto:
          inclua-o num rebanho pelo pertencimento, se for o caso.
        </p>
      </Modal>

      <Modal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remover bovino?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={handleRemove}>Remover</Button>
          </>
        }
      >
        <p className="text-body text-gray-600">
          O bovino será desativado por <strong>exclusão lógica</strong>: sai das listas
          ativas, mas o histórico (pesagens, aplicações, pertencimentos) é preservado e
          ele pode ser restaurado depois.
        </p>
      </Modal>
    </DetailPage>
  )
}
