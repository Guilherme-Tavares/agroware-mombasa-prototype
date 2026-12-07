import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Tag, Package, Pencil, Trash2, Check, Ban, AlertTriangle, Wallet } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import { entryState, isCashSale, openRegisterOf } from '@/domain/finance'
import { withdrawalUntil } from '@/domain/withdrawal'
import { formatDate, formatCurrency, formatWeight, formatArrobas } from '@/utils/format'
import { ENTRY_STATE_LABEL, ENTRY_STATE_VARIANT, PAYMENT_METHOD_LABEL, SALE_STATUS_LABEL } from '@/utils/labels'
import { todayISO } from '@/utils/dates'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import Badge from '@/components/ui/Badge.tsx'
import Button from '@/components/ui/Button.tsx'
import Modal from '@/components/ui/Modal.tsx'
import Textarea from '@/components/ui/Textarea.tsx'
import {
  AuditFooter, DetailNotFound, DetailPage, DetailRow, DetailSection, MoreDetails, RelatedList,
} from '@/components/detail/DetailView.tsx'
import { OpenCashModal } from '@/components/finance/CashModals.tsx'
import EntryModal from '@/components/finance/EntryModal.tsx'

/**
 * Detalhe da venda (brief §9.3). Rascunho: editar, remover ou confirmar.
 * Confirmada: cancelar com motivo (bovinos voltam a ativos, sem reabrir os
 * pertencimentos; o lançamento é cancelado ou estornado).
 */
export default function SaleDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const { can }  = useAccess()
  const toast    = useToast()

  const sale     = useFarmStore((s) => s.sales.find((x) => x.id === id))
  const saleLots = useFarmStore((s) => s.saleLots)
  const clients  = useFarmStore((s) => s.clients)
  const allItems = useFarmStore((s) => s.saleItems)
  const bovines  = useFarmStore((s) => s.bovines)
  const users    = useFarmStore((s) => s.users)
  const entries  = useFarmStore((s) => s.financialEntries)
  const registers = useFarmStore((s) => s.cashRegisters)
  const applications = useFarmStore((s) => s.medicationApplications)
  const confirmSale = useFarmStore((s) => s.confirmSale)
  const cancelSale = useFarmStore((s) => s.cancelSale)
  const removeSaleDraft = useFarmStore((s) => s.removeSaleDraft)

  const [modal, setModal] = useState<'none' | 'confirm' | 'cancel' | 'remove' | 'openCash'>('none')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [settleNow, setSettleNow] = useState(true)
  const [entryId, setEntryId] = useState<string | null>(null)

  if (!can.finance) return <AccessDenied title="Venda" width="wide" />
  if (!sale) return <DetailNotFound icon={<Tag size={28} />} title="Venda não encontrada" backTo="/sales" />

  const today = todayISO()
  const lot = saleLots.find((l) => l.id === sale.saleLotId)
  const client = clients.find((c) => c.id === sale.clientId)
  const items = allItems.filter((i) => i.saleId === sale.id && i.active !== false)
  const draft = sale.status === 'rascunho'
  const removed = sale.active === false
  const statusVariant = removed ? 'neutral' : sale.status === 'confirmada' ? 'ok' : sale.status === 'cancelada' ? 'neutral' : 'warning'
  const saleEntries = entries.filter((e) => e.saleId === sale.id && e.active !== false)
  const reversal = entries.filter((e) => e.origin === 'estorno' && saleEntries.some((s) => s.id === e.reversedEntryId))
  const linked = [...saleEntries, ...reversal]
  const open = openRegisterOf(registers, sale.propertyId)
  const cash = isCashSale(sale)
  const inWithdrawal = draft
    ? items.map((i) => ({ i, until: withdrawalUntil(applications, i.bovineId, sale.date) })).filter((x) => x.until)
    : []

  function close() { setModal('none'); setErrors([]); setReason('') }
  function doConfirm(settle: boolean) {
    const r = confirmSale(sale!.id, { settleNow: settle })
    if (!r.ok) { setErrors(r.errors); setModal('confirm'); return }
    toast.success(`Venda ${r.sale.code} confirmada.`)
    close()
  }
  function doCancel() {
    const errs = cancelSale(sale!.id, reason)
    if (errs.length) { setErrors(errs); return }
    toast.success('Venda cancelada. Os bovinos voltaram a ativos.')
    close()
  }
  function doRemove() {
    const errs = removeSaleDraft(sale!.id)
    if (errs.length) { setErrors(errs); return }
    toast.success('Rascunho removido.')
    navigate('/sales')
  }

  const actions = removed ? undefined : draft ? (
    <>
      <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => navigate(`/sales/${sale.id}/edit`)}>Editar</Button>
      <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setModal('remove')} className="text-alert">Remover</Button>
      <Button icon={<Check size={15} />} onClick={() => setModal('confirm')} fullWidth>Confirmar</Button>
    </>
  ) : sale.status === 'confirmada' ? (
    <Button variant="ghost" icon={<Ban size={15} />} onClick={() => setModal('cancel')} className="text-alert">Cancelar venda</Button>
  ) : undefined

  return (
    <DetailPage
      title={draft ? 'Rascunho de venda' : sale.code}
      subtitle={`${client?.name ?? 'Cliente'} · ${formatDate(sale.date)}`}
      backTo="/sales"
      badge={<Badge variant={statusVariant}>{removed ? 'Removido' : SALE_STATUS_LABEL[sale.status]}</Badge>}
      actions={actions}
      footer={<AuditFooter createdAt={sale.createdAt} updatedAt={sale.updatedAt} />}
    >
      <DetailSection>
        <DetailRow label="Valor total" value={<span className="font-data tabular-nums text-h2 text-primary">{formatCurrency(sale.totalValue ?? 0)}</span>} />
        <DetailRow label="Preço da arroba" value={sale.pricePerArroba ? formatCurrency(sale.pricePerArroba) : undefined} mono />
        <DetailRow label="Peso total" value={sale.totalWeightKg ? formatWeight(sale.totalWeightKg) : undefined} mono />
        <DetailRow label="Arrobas" value={sale.totalArrobas ? formatArrobas(sale.totalArrobas) : undefined} mono />
        <DetailRow label="Cliente" value={client ? (
          <button onClick={() => navigate(`/clients/${client.id}`)} className="text-primary hover:underline">{client.name}</button>
        ) : undefined} />
        <DetailRow label="Pagamento" value={cash ? 'À vista' : `A prazo, vence em ${formatDate(sale.dueDate!)}`} />
        <DetailRow label="Forma de pagamento" value={sale.paymentMethod ? PAYMENT_METHOD_LABEL[sale.paymentMethod] : undefined} />
        {draft && <DetailRow label="Código" value="Emitido na confirmação" />}
      </DetailSection>

      {sale.status === 'cancelada' && (
        <div className="flex items-start gap-2 px-4 py-3 rounded-2xl bg-gray-100 text-gray-700 text-caption">
          <Ban size={14} className="mt-0.5 shrink-0" />
          <span>Cancelada em {formatDate(sale.cancelledAt ?? sale.updatedAt ?? sale.date)}: {sale.cancellationReason}</span>
        </div>
      )}

      {inWithdrawal.length > 0 && (
        <div role="alert" className="flex items-start gap-2 px-4 py-3 rounded-2xl bg-alert-bg text-alert-dark text-caption">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>
            Em carência na data da venda:{' '}
            {inWithdrawal.map((x) => `${bovines.find((b) => b.id === x.i.bovineId)?.name ?? 'Bovino'} (até ${formatDate(x.until!)})`).join(', ')}.
          </span>
        </div>
      )}

      <MoreDetails rows={[
        ['Responsável', users.find((u) => u.id === sale.userId)?.name],
        ['Lote de origem', lot?.identifier],
        ['Número da GTA', sale.gtaNumber],
        ['Observações', sale.notes],
      ]} />

      <DetailSection title={`Bovinos (${items.length})`}>
        <RelatedList
          empty="Nenhum bovino na venda."
          items={items.map((item) => {
            const b = bovines.find((x) => x.id === item.bovineId)
            return {
              id: item.id,
              primary: `${b?.name ?? 'Bovino'}${b?.earTag ? ` · ${b.earTag}` : ''}`,
              secondary: `${formatWeight(item.weightKg)}${item.arrobas ? ` · ${formatArrobas(item.arrobas)}` : ''}`,
              trailing: <span className="font-data text-caption text-gray-700 tabular-nums">{formatCurrency(item.itemValue ?? 0)}</span>,
              onClick: () => navigate(`/bovines/${item.bovineId}`),
            }
          })}
        />
      </DetailSection>

      {!draft && (
        <DetailSection title="Lançamento financeiro">
          <RelatedList
            empty="Nenhum lançamento."
            items={linked.map((e) => {
              const st = entryState(e, entries, today)
              return {
                id: e.id,
                icon: <Wallet size={14} />,
                primary: e.description,
                secondary: e.status === 'liquidado' ? `Liquidado em ${formatDate(e.settledAt!)}` : e.dueDate ? `Vence em ${formatDate(e.dueDate)}` : undefined,
                trailing: (
                  <>
                    <span className="font-data text-caption text-gray-700 tabular-nums">{formatCurrency(e.amount)}</span>
                    <Badge variant={ENTRY_STATE_VARIANT[st]} size="sm">{ENTRY_STATE_LABEL[st]}</Badge>
                  </>
                ),
                onClick: () => setEntryId(e.id),
              }
            })}
          />
        </DetailSection>
      )}

      {lot && (
        <button
          onClick={() => navigate(`/sale-lots/${lot.id}`)}
          className="w-full flex items-center gap-3 p-4 rounded-2xl border border-gray-200 bg-white text-left hover:bg-gray-50 transition-colors"
        >
          <Package size={18} className="text-gray-400 shrink-0" />
          <span className="flex-1 text-body text-gray-900">{lot.identifier}</span>
          <span className="text-caption text-primary font-medium">Ver lote</span>
        </button>
      )}

      <Modal
        isOpen={modal === 'confirm'}
        onClose={close}
        title="Confirmar venda?"
        size="sm"
        footer={<>
          <Button variant="secondary" onClick={close}>Voltar</Button>
          {cash && !open
            ? <>
                <Button variant="secondary" onClick={() => doConfirm(false)}>Pendente</Button>
                <Button onClick={() => setModal('openCash')}>Abrir caixa</Button>
              </>
            : <Button icon={<Check size={15} />} onClick={() => doConfirm(cash && settleNow)}>Confirmar</Button>}
        </>}
      >
        <div className="flex flex-col gap-3">
          <p className="text-body text-gray-600">
            A venda recebe o código definitivo, os {items.length} bovino{items.length !== 1 ? 's' : ''} passam a vendidos
            e saem dos rebanhos{lot ? ', o lote passa a vendido' : ''}, e o lançamento de entrada de{' '}
            <strong>{formatCurrency(sale.totalValue ?? 0)}</strong> é criado.
          </p>
          {cash && open && (
            <label className="flex items-start gap-2 text-caption text-gray-700">
              <input type="checkbox" checked={settleNow} onChange={(e) => setSettleNow(e.target.checked)} className="mt-0.5 accent-primary" />
              <span>Receber agora no caixa <strong>{open.code}</strong></span>
            </label>
          )}
          {cash && !open && (
            <p className="text-caption text-warning-dark">Venda à vista sem caixa aberto: abra o caixa para receber agora, ou confirme com o lançamento pendente.</p>
          )}
          {errors.length > 0 && (
            <div role="alert" className="px-3 py-2.5 rounded-xl bg-alert-bg text-alert-dark text-caption">{errors.map((e) => <p key={e}>{e}</p>)}</div>
          )}
        </div>
      </Modal>

      <OpenCashModal
        isOpen={modal === 'openCash'}
        onClose={() => setModal((m) => (m === 'openCash' ? 'none' : m))}
        onOpened={() => doConfirm(true)}
        reason="Abra o caixa para receber a venda à vista agora."
      />

      <Modal
        isOpen={modal === 'cancel'}
        onClose={close}
        title={`Cancelar a venda ${sale.code}?`}
        size="sm"
        footer={<>
          <Button variant="secondary" onClick={close}>Voltar</Button>
          <Button variant="danger" icon={<Ban size={15} />} onClick={doCancel}>Cancelar venda</Button>
        </>}
      >
        <div className="flex flex-col gap-3">
          <p className="text-body text-gray-600">
            Os bovinos voltam a <strong>ativos</strong>, mas <strong>não</strong> voltam aos rebanhos: os pertencimentos
            encerrados na venda continuam encerrados; aloque-os de novo se for o caso. O lançamento da venda é
            cancelado (se pendente) ou estornado (se já recebido, exige caixa aberto).
          </p>
          <Textarea label="Motivo do cancelamento" required rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          {errors.length > 0 && (
            <div role="alert" className="px-3 py-2.5 rounded-xl bg-alert-bg text-alert-dark text-caption">{errors.map((e) => <p key={e}>{e}</p>)}</div>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={modal === 'remove'}
        onClose={close}
        title="Remover rascunho?"
        size="sm"
        footer={<>
          <Button variant="secondary" onClick={close}>Voltar</Button>
          <Button variant="danger" icon={<Trash2 size={15} />} onClick={doRemove}>Remover</Button>
        </>}
      >
        <p className="text-body text-gray-600">O rascunho não teve efeito sobre os bovinos nem sobre o caixa; ele só sai da lista.</p>
      </Modal>

      <EntryModal entryId={entryId} onClose={() => setEntryId(null)} />
    </DetailPage>
  )
}
