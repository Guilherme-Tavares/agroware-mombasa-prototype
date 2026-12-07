import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { useFarmStore } from '@/store/useFarmStore'
import { useAccess } from '@/hooks/useAccess'
import { useToast } from '@/hooks/useToast'
import FormScreen, { FormSection } from '@/components/form/FormScreen.tsx'
import Input from '@/components/ui/Input.tsx'
import Select from '@/components/ui/Select.tsx'
import type { SelectOption } from '@/components/ui/Select.tsx'
import { todayISO } from '@/utils/dates'
import { openRegisterOf } from '@/domain/finance'

interface Fields {
  categoryId: string
  description: string
  amount: string
  date: string
  divisionId: string
  herdId: string
}

type FieldKey = keyof Fields

export default function ExpenseRegister() {
  const navigate   = useNavigate()
  const { id }     = useParams<{ id: string }>()
  const isEdit     = Boolean(id)
  const farm       = useFarmStore((s) => s.farm)
  const categories = useFarmStore((s) => s.expenseCategories)
  const divisions  = useFarmStore((s) => s.divisions)
  const herds      = useFarmStore((s) => s.herds)
  const existing   = useFarmStore((s) => s.expenses.find((e) => e.id === id))
  const addExpense = useFarmStore((s) => s.addExpense)
  const updateExpense = useFarmStore((s) => s.updateExpense)
  const toast      = useToast()
  const { can }    = useAccess()
  const registers  = useFarmStore((s) => s.cashRegisters)
  const linked     = useFarmStore((s) => s.financialEntries.find((e) => e.expenseId === id && e.origin === 'despesa' && e.active !== false && e.status !== 'cancelado'))
  const openCash   = openRegisterOf(registers, farm?.id ?? '')
  const [paid, setPaid] = useState(false)
  const [storeErrors, setStoreErrors] = useState<string[]>([])

  const today = todayISO()
  const [saving, setSaving] = useState(false)
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [fields, setFields] = useState<Fields>({
    categoryId: existing?.categoryId ?? '',
    description: existing?.description ?? '',
    amount: existing?.amount != null ? String(existing.amount) : '',
    date: existing?.date ?? today,
    divisionId: existing?.divisionId ?? '',
    herdId: existing?.herdId ?? '',
  })

  function validate(f: Fields): Partial<Record<FieldKey, string>> {
    const e: Partial<Record<FieldKey, string>> = {}
    if (!f.categoryId)  e.categoryId = 'Categoria é obrigatória'
    if (!f.description.trim()) e.description = 'Descrição é obrigatória'
    if (!f.amount || Number(f.amount) <= 0) e.amount = 'Valor deve ser maior que zero'
    if (!f.date) e.date = 'Data é obrigatória'
    return e
  }

  const errors = validate(fields)
  const errorCount = Object.keys(errors).length
  const set = (k: FieldKey, v: string) => setFields((f) => ({ ...f, [k]: v }))
  const touch = (k: FieldKey) => setTouched((t) => ({ ...t, [k]: true }))
  const err = (k: FieldKey) => (touched[k] || submitAttempted ? errors[k] : undefined)

  const catOptions: SelectOption[] = categories
    .filter((c) => c.propertyId === farm?.id)
    .map((c) => ({ value: c.id, label: c.name }))
  const divisionOptions: SelectOption[] = [
    { value: '', label: 'Nenhuma' },
    ...divisions.map((d) => ({ value: d.id, label: d.name })),
  ]
  const herdOptions: SelectOption[] = [
    { value: '', label: 'Nenhum' },
    ...herds.map((h) => ({ value: h.id, label: h.name })),
  ]

  function handleSave() {
    setSubmitAttempted(true)
    if (errorCount > 0) return
    setSaving(true)
    setTimeout(() => {
      const now = new Date().toISOString()
      const common = {
        categoryId: fields.categoryId,
        divisionId: fields.divisionId || undefined,
        herdId: fields.herdId || undefined,
        description: fields.description.trim(),
        amount: Number(fields.amount),
        date: fields.date,
      }
      const errs = isEdit && id
        ? updateExpense(id, { ...common, updatedAt: now })
        : addExpense({
          id: crypto.randomUUID(),
          propertyId: farm?.id ?? '',
          ...common,
          active: true,
          createdAt: now,
          updatedAt: now,
        }, { settleNow: paid && !!openCash })
      setSaving(false)
      if (errs.length) { setStoreErrors(errs); return }
      toast.success(isEdit ? 'Despesa atualizada' : paid && openCash ? `Despesa registrada e paga no caixa ${openCash.code}` : 'Despesa registrada; o pagamento ficou pendente')
      navigate(-1)
    }, 600)
  }

  return (
    <FormScreen
      title={isEdit ? 'Editar despesa' : 'Nova despesa'}
      subtitle="Registra um gasto e classifica por categoria"
      submitLabel={isEdit ? 'Atualizar' : 'Registrar despesa'}
      onSubmit={handleSave}
      saving={saving}
      errorCount={submitAttempted ? errorCount : 0}
      canWrite={can.finance}
      blockedMessage="Apenas o produtor acessa o financeiro da propriedade."
    >
      <FormSection title="Despesa">
        {catOptions.length === 0 ? (
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-gray-50 border border-dashed border-gray-200">
            <p className="text-caption text-gray-500">Nenhuma categoria cadastrada.</p>
            <button type="button" onClick={() => navigate('/expense-categories/new')} className="text-caption font-medium text-primary hover:underline shrink-0">
              Criar categoria
            </button>
          </div>
        ) : (
          <Select
            label="Categoria"
            required
            value={fields.categoryId}
            options={catOptions}
            placeholder="Selecione..."
            onChange={(e) => set('categoryId', e.target.value)}
            onBlur={() => touch('categoryId')}
            error={err('categoryId')}
          />
        )}
        <Input
          label="Descrição"
          required
          value={fields.description}
          onChange={(e) => set('description', e.target.value)}
          onBlur={() => touch('description')}
          error={err('description')}
          helperText="Ex: Compra de 1,5 t de ração"
        />
        <div className="grid grid-cols-2 gap-4">
          <Input
            label="Valor (R$)"
            type="number"
            required
            min="0"
            step="0.01"
            value={fields.amount}
            onChange={(e) => set('amount', e.target.value)}
            onBlur={() => touch('amount')}
            error={err('amount')}
          />
          <Input
            label="Data"
            type="date"
            required
            max={today}
            value={fields.date}
            onChange={(e) => set('date', e.target.value)}
            onBlur={() => touch('date')}
            error={err('date')}
          />
        </div>
      </FormSection>

      <FormSection title="Pagamento">
        {isEdit ? (
          <p className="text-caption text-gray-500">
            {linked
              ? linked.status === 'liquidado'
                ? 'A despesa já foi paga. Mudar o valor estorna o pagamento anterior e lança o novo valor como pago no caixa aberto.'
                : 'O pagamento está pendente; o lançamento acompanha a correção. Liquide-o em Caixa e lançamentos.'
              : 'Sem lançamento vinculado.'}
          </p>
        ) : (
          <label className={`flex items-start gap-2 text-caption ${openCash ? 'text-gray-700' : 'text-gray-400'}`}>
            <input type="checkbox" disabled={!openCash} checked={paid && !!openCash} onChange={(e) => setPaid(e.target.checked)} className="mt-0.5 accent-primary" />
            <span>
              {openCash
                ? <>Já paga: o lançamento de saída entra liquidado no caixa <strong>{openCash.code}</strong></>
                : 'Sem caixa aberto, a despesa entra como conta a pagar (pendente), vencendo na data informada.'}
            </span>
          </label>
        )}
        {storeErrors.length > 0 && (
          <div role="alert" className="px-3 py-2.5 rounded-xl bg-alert-bg text-alert-dark text-caption">
            {storeErrors.map((e) => <p key={e}>{e}</p>)}
          </div>
        )}
      </FormSection>

      <FormSection title="Vínculo (opcional)">
        <div className="grid grid-cols-2 gap-4">
          <Select
            label="Divisão"
            value={fields.divisionId}
            options={divisionOptions}
            onChange={(e) => set('divisionId', e.target.value)}
          />
          <Select
            label="Rebanho"
            value={fields.herdId}
            options={herdOptions}
            onChange={(e) => set('herdId', e.target.value)}
          />
        </div>
      </FormSection>
    </FormScreen>
  )
}
