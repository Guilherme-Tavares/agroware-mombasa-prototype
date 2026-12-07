import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Pill, Pencil, Trash2, RotateCcw, Syringe } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { formatDate } from '@/utils/format'
import { todayISO } from '@/utils/dates'
import { ADMINISTRATION_ROUTE_LABEL, MEDICATION_TYPE_LABEL } from '@/utils/labels'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import ApplicationRecordModal from '@/components/records/ApplicationRecord.tsx'
import StockRecordModal from '@/components/records/StockRecord.tsx'
import Button from '@/components/ui/Button.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Modal from '@/components/ui/Modal.tsx'

export default function MedicationDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const toast    = useToast()
  const { can }  = useAccess()

  const medication   = useFarmStore((s) => s.medications.find((m) => m.id === id))
  const stocks       = useFarmStore((s) => s.medicationStocks)
  const applications = useFarmStore((s) => s.medicationApplications)
  const bovines      = useFarmStore((s) => s.bovines)
  const updateMedication = useFarmStore((s) => s.updateMedication)

  const [confirmRemove, setConfirmRemove] = useState(false)
  const [openApp, setOpenApp] = useState<string | null>(null)
  const [openStock, setOpenStock] = useState<string | null>(null)

  const stock = useMemo(() => stocks.find((s) => s.medicationId === id && s.active !== false), [stocks, id])
  const apps = useMemo(
    () => applications.filter((a) => a.medicationId === id && a.active !== false).sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)),
    [applications, id],
  )

  if (!medication) {
    return <DetailNotFound icon={<Pill size={28} />} title="Medicamento não encontrado" backTo="/medications" />
  }

  const inactive = medication.active === false
  const today = todayISO()
  const bovineLabel = (bid: string) => {
    const b = bovines.find((x) => x.id === bid)
    return b ? `${b.name}${b.earTag ? ` · ${b.earTag}` : ''}` : 'Bovino'
  }
  const inWithdrawal = apps.filter((a) => a.withdrawalEndDate && today < a.withdrawalEndDate).length

  function handleRemove() {
    updateMedication(medication!.id, { active: false, updatedAt: new Date().toISOString() })
    setConfirmRemove(false)
    toast.success('Medicamento removido (exclusão lógica). O histórico foi preservado.')
  }
  function handleRestore() {
    updateMedication(medication!.id, { active: true, updatedAt: new Date().toISOString() })
    toast.success('Medicamento restaurado.')
  }

  return (
    <DetailPage
      title={medication.commercialName}
      subtitle={MEDICATION_TYPE_LABEL[medication.type] ?? medication.type}
      backTo="/medications"
      badge={inactive ? <Badge variant="neutral">Removido</Badge> : undefined}
      actions={can.writeHusbandry && (inactive ? (
        <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={handleRestore} fullWidth>Restaurar</Button>
      ) : (
        <>
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/medications/${medication.id}/edit`)}>Editar</Button>
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmRemove(true)} className="text-alert">Remover</Button>
        </>
      ))}
      footer={<AuditFooter createdAt={medication.createdAt} updatedAt={medication.updatedAt} />}
    >
      <DetailSection>
        <DetailRow label="Tipo" value={<Badge variant="neutral" size="sm">{MEDICATION_TYPE_LABEL[medication.type] ?? medication.type}</Badge>} />
        <DetailRow label="Princípio ativo" value={medication.activeIngredient} />
        <DetailRow
          label="Carência"
          value={medication.withdrawalDays != null && medication.withdrawalDays > 0 ? `${medication.withdrawalDays} dias` : 'Sem carência informada'}
        />
        <DetailRow label="Bovinos em carência hoje" value={String(inWithdrawal)} mono />
      </DetailSection>

      <MoreDetails rows={[
        ['Fabricante', medication.manufacturer],
        ['Via de aplicação', medication.route ? ADMINISTRATION_ROUTE_LABEL[medication.route] : undefined],
        ['Registro no MAPA', medication.mapaRegistration],
        ['Observações', medication.notes],
      ]} />

      <DetailSection title="Estoque">
        {stock ? (
          <RelatedList
            empty=""
            items={[{
              id: stock.id,
              primary: <span className="font-data tabular-nums">{stock.quantity} {stock.unit}</span>,
              secondary: `Mínimo ${stock.minimumStock} ${stock.unit}${stock.batchNumber ? ` · lote ${stock.batchNumber}` : ''}${stock.expiryDate ? ` · validade ${formatDate(stock.expiryDate)}` : ''}`,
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

      <DetailSection title={`Aplicações recentes (${apps.length})`}>
        <RelatedList
          empty="Nenhuma aplicação registrada."
          items={apps.slice(0, 30).map((a) => ({
            id: a.id,
            icon: <Syringe size={14} />,
            primary: bovineLabel(a.bovineId),
            secondary: `${formatDate(a.appliedAt.slice(0, 10))} · ${a.dose} ${a.doseUnit}`,
            trailing: a.withdrawalEndDate && today < a.withdrawalEndDate
              ? <Badge variant="warning" size="sm">Carência até {formatDate(a.withdrawalEndDate)}</Badge>
              : undefined,
            onClick: () => setOpenApp(a.id),
          }))}
        />
      </DetailSection>

      <ApplicationRecordModal id={openApp} onClose={() => setOpenApp(null)} />
      <StockRecordModal kind="medication" id={openStock} onClose={() => setOpenStock(null)} />

      <Modal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remover medicamento?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={handleRemove}>Remover</Button>
          </>
        }
      >
        <p className="text-body text-gray-600">
          O medicamento será desativado por <strong>exclusão lógica</strong>. As aplicações e o
          estoque permanecem e ele pode ser restaurado depois.
        </p>
      </Modal>
    </DetailPage>
  )
}
