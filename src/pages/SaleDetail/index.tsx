import { useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ChevronLeft, Tag, Package } from 'lucide-react'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import AccessDenied from '@/components/ui/AccessDenied.tsx'
import { formatDate, formatCurrency, formatWeight, formatArrobas } from '@/utils/format'
import { SALE_STATUS_LABEL } from '@/utils/labels'
import Badge from '@/components/ui/Badge.tsx'
import EmptyState from '@/components/ui/EmptyState.tsx'
import { AuditFooter, DetailRow as DataRow, MoreDetails } from '@/components/detail/DetailView.tsx'

export default function SaleDetail() {
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const { can }  = useAccess()

  const sale     = useFarmStore((s) => s.sales.find((x) => x.id === id))
  const saleLots = useFarmStore((s) => s.saleLots)
  const clients  = useFarmStore((s) => s.clients)
  const allItems = useFarmStore((s) => s.saleItems)
  const bovines  = useFarmStore((s) => s.bovines)
  const users    = useFarmStore((s) => s.users)

  // Financeiro é exclusivo do produtor (escopo §6.2): a leitura também, não
  // apenas o lançamento.
  if (!can.finance) {
    return <AccessDenied title="Venda" width="wide" />
  }

  if (!sale) {
    return (
      <div className="max-w-xl mx-auto">
        <EmptyState
          icon={<Tag size={28} />}
          title="Venda não encontrada"
          description="O registro pode ter sido removido em definitivo."
          action={{ label: 'Voltar à lista', onClick: () => navigate('/sales') }}
        />
      </div>
    )
  }

  const lot = saleLots.find((l) => l.id === sale.saleLotId)
  const client = clients.find((c) => c.id === sale.clientId)
  const items = allItems.filter((i) => i.saleId === sale.id && i.active !== false)
  const statusVariant = sale.status === 'confirmada' ? 'ok' : sale.status === 'cancelada' ? 'neutral' : 'warning'

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="max-w-xl mx-auto"
    >
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/sales')}
          className="flex items-center justify-center w-9 h-9 rounded-full hover:bg-gray-100 active:bg-gray-200 transition-colors text-gray-600 shrink-0"
          aria-label="Voltar"
        >
          <ChevronLeft size={22} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-title font-bold text-gray-900 truncate">{sale.code}</h1>
          <p className="text-caption text-gray-400">{client?.name ?? 'Cliente'} · {formatDate(sale.date)}</p>
        </div>
        <Badge variant={statusVariant}>{SALE_STATUS_LABEL[sale.status]}</Badge>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <DataRow label="Valor total" value={<span className="font-data tabular-nums text-h2 text-primary">{formatCurrency(sale.totalValue ?? 0)}</span>} />
        <DataRow label="Preço da arroba" value={formatCurrency(sale.pricePerArroba ?? 0)} />
        <DataRow label="Peso total" value={sale.totalWeightKg != null ? <span className="font-data tabular-nums">{formatWeight(sale.totalWeightKg)}</span> : undefined} />
        <DataRow label="Arrobas" value={sale.totalArrobas != null ? <span className="font-data tabular-nums">{formatArrobas(sale.totalArrobas)}</span> : undefined} />
        <DataRow label="Cliente" value={client?.name } />
        <DataRow label="Data" value={formatDate(sale.date)} />
        <DataRow label="Status" value={<Badge variant={sale.status === 'confirmada' ? 'ok' : 'neutral'} size="sm">{SALE_STATUS_LABEL[sale.status]}</Badge>} />
      </div>

      <div className="mt-4">
        <MoreDetails rows={[
          ['Responsável', users.find((u) => u.id === sale.userId)?.name],
          ['Lote de origem', lot?.identifier],
          ['Número da GTA', sale.gtaNumber],
          ['Forma de pagamento', sale.paymentMethod],
          ['Vencimento', sale.dueDate ? formatDate(sale.dueDate) : undefined],
          ['Observações', sale.notes],
          ['Cancelada em', sale.cancelledAt ? formatDate(sale.cancelledAt) : undefined],
          ['Motivo do cancelamento', sale.cancellationReason],
        ]} />
      </div>

      {items.length > 0 && (
        <div className="mt-4 bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400 mb-3">Bovinos vendidos ({items.length})</p>
          {items.map((item) => (
            <button
              key={item.id}
              onClick={() => navigate(`/bovines/${item.bovineId}`)}
              className="w-full flex items-center justify-between gap-3 py-2 border-b border-gray-100 last:border-0 text-left hover:bg-gray-50"
            >
              <span className="text-caption text-gray-900 truncate">{bovines.find((b) => b.id === item.bovineId)?.name ?? 'Bovino'}</span>
              <span className="font-data text-caption text-gray-500 tabular-nums shrink-0">
                {formatWeight(item.weightKg)} · {formatCurrency(item.itemValue ?? 0)}
              </span>
            </button>
          ))}
        </div>
      )}

      {lot && (
        <button
          onClick={() => navigate(`/sale-lots/${lot.id}`)}
          className="mt-4 w-full flex items-center gap-3 p-4 rounded-2xl border border-gray-200 bg-white text-left hover:bg-gray-50 transition-colors"
        >
          <Package size={18} className="text-gray-400 shrink-0" />
          <span className="flex-1 text-body text-gray-900">{lot.identifier}</span>
          <span className="text-caption text-primary font-medium">Ver lote</span>
        </button>
      )}

      <p className="text-caption text-gray-400 mt-4 px-1">
        Confirmar a venda marcou os bovinos como vendidos, com baixa na data da venda, e
        encerrou seus pertencimentos.
      </p>
      <AuditFooter createdAt={sale.createdAt} updatedAt={sale.updatedAt} className="mt-2 pb-4" />
    </motion.div>
  )
}
