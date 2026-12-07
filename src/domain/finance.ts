import type { CashRegister, FinancialEntry, FinancialEntryOrigin, FinancialEntryType, PaymentMethod, Sale } from '@/types/domain'
import { round2 } from '@/domain/weight'

// Lançamentos financeiros (escopo v2.6, §8.13; RF80). Regras puras:
//  - liquidar exige caixa aberto e grava a data e o caixa;
//  - estornar cria o lançamento inverso, liquidado no caixa aberto, com origem
//    `estorno`; o original permanece liquidado e aparece como estornado;
//  - desfazer o lançamento de uma origem (despesa removida, venda cancelada)
//    cancela o pendente ou estorna o liquidado;
//  - despesa e aquisição de bovino mantêm um lançamento vinculado em sincronia
//    com o registro de origem (`syncLinkedEntry`).
// O store aplica o que estas funções devolvem; ids e datas vêm de quem chama.

type RegisterRef = Pick<CashRegister, 'id' | 'propertyId' | 'status' | 'active'>

/** Caixa aberto da propriedade (no máximo um, pela regra de abertura). */
export function openRegisterOf<R extends RegisterRef>(registers: R[], propertyId: string): R | undefined {
  return registers.find((r) => r.propertyId === propertyId && r.status === 'aberto' && r.active !== false)
}

/** Estorno ativo que anula o lançamento, se houver. */
export function reversalOf(entryId: string, entries: FinancialEntry[]): FinancialEntry | undefined {
  return entries.find((e) => e.origin === 'estorno' && e.reversedEntryId === entryId && e.active !== false && e.status !== 'cancelado')
}

/** Situação mostrada na interface: o status gravado, mais "vencido" e "estornado". */
export type EntryState = 'pendente' | 'vencido' | 'liquidado' | 'estornado' | 'cancelado'

export function isOverdue(entry: Pick<FinancialEntry, 'status' | 'dueDate' | 'active'>, today: string): boolean {
  return entry.active !== false && entry.status === 'pendente' && !!entry.dueDate && entry.dueDate < today
}

export function entryState(entry: FinancialEntry, entries: FinancialEntry[], today: string): EntryState {
  if (entry.status === 'cancelado') return 'cancelado'
  if (entry.status === 'liquidado') return reversalOf(entry.id, entries) ? 'estornado' : 'liquidado'
  return isOverdue(entry, today) ? 'vencido' : 'pendente'
}

/** Valor com sinal: entrada soma, saída subtrai. */
export function signedAmount(entry: Pick<FinancialEntry, 'type' | 'amount'>): number {
  return entry.type === 'entrada' ? entry.amount : -entry.amount
}

// ─── Liquidar ────────────────────────────────────────────────────────────────

export function settleBlockers(entry: FinancialEntry, open: RegisterRef | undefined): string[] {
  if (entry.active === false) return ['O lançamento foi removido.']
  if (entry.status !== 'pendente') return ['Só lançamentos pendentes podem ser liquidados.']
  if (!open) return ['Abra o caixa para liquidar o lançamento.']
  return []
}

export function settlePatch(
  register: Pick<CashRegister, 'id'>, date: string, paymentMethod?: PaymentMethod,
): Pick<FinancialEntry, 'status' | 'settledAt' | 'cashRegisterId'> & { paymentMethod?: PaymentMethod } {
  return { status: 'liquidado', settledAt: date, cashRegisterId: register.id, ...(paymentMethod ? { paymentMethod } : {}) }
}

// ─── Estornar ────────────────────────────────────────────────────────────────

export function reverseBlockers(entry: FinancialEntry, entries: FinancialEntry[], open: RegisterRef | undefined): string[] {
  if (entry.active === false) return ['O lançamento foi removido.']
  if (entry.origin === 'estorno') return ['Um estorno não pode ser estornado.']
  if (entry.status !== 'liquidado') return ['Só lançamentos liquidados podem ser estornados; o pendente se cancela.']
  if (reversalOf(entry.id, entries)) return ['Este lançamento já foi estornado.']
  if (!open) return ['Abra o caixa para registrar o estorno.']
  return []
}

export interface EntryContext {
  id: string
  userId: string
  /** Data do movimento (AAAA-MM-DD). */
  date: string
  /** Carimbo de auditoria (ISO). */
  now: string
}

/** Lançamento inverso, liquidado no caixa aberto, que anula o original. */
export function buildReversal(entry: FinancialEntry, register: Pick<CashRegister, 'id'>, ctx: EntryContext): FinancialEntry {
  return {
    id: ctx.id,
    propertyId: entry.propertyId,
    cashRegisterId: register.id,
    userId: ctx.userId,
    saleId: entry.saleId,
    expenseId: entry.expenseId,
    bovineId: entry.bovineId,
    reversedEntryId: entry.id,
    type: entry.type === 'entrada' ? 'saida' : 'entrada',
    origin: 'estorno',
    description: `Estorno: ${entry.description}`.slice(0, 150),
    amount: entry.amount,
    accrualDate: ctx.date,
    settledAt: ctx.date,
    status: 'liquidado',
    paymentMethod: entry.paymentMethod,
    active: true,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  }
}

// ─── Desfazer o lançamento de uma origem ──────────────────────────────────────

export interface UndoEffects {
  errors: string[]
  /** Lançamento pendente a cancelar. */
  cancelId?: string
  /** Estorno a gravar (o original estava liquidado). */
  reversal?: FinancialEntry
}

/**
 * Despesa removida, venda cancelada, aquisição desfeita: o pendente é
 * cancelado; o liquidado é estornado no caixa aberto (sem caixa aberto, erro).
 * Lançamento já cancelado ou já estornado não pede nada.
 */
export function undoEntryEffects(
  entry: FinancialEntry | undefined, entries: FinancialEntry[], open: RegisterRef | undefined, ctx: EntryContext,
): UndoEffects {
  if (!entry || entry.active === false || entry.status === 'cancelado') return { errors: [] }
  if (entry.status === 'pendente') return { errors: [], cancelId: entry.id }
  if (reversalOf(entry.id, entries)) return { errors: [] }
  if (!open) return { errors: ['O lançamento já foi liquidado: abra o caixa para registrar o estorno.'] }
  return { errors: [], reversal: buildReversal(entry, open, ctx) }
}

// ─── Lançamento vinculado (despesa e aquisição de bovino) ──────────────────────

export interface LinkedEntryTarget {
  type: FinancialEntryType
  origin: Extract<FinancialEntryOrigin, 'despesa' | 'aquisicao_bovino'>
  description: string
  amount: number
  accrualDate: string
  dueDate?: string
  paymentMethod?: PaymentMethod
}

export interface LinkContext extends EntryContext {
  propertyId: string
  link: { expenseId?: string; bovineId?: string }
  open: RegisterRef | undefined
  /** "Já paga": liquida no caixa aberto ao criar. */
  settleNow: boolean
  /** Gerador de ids para quando são criados dois lançamentos (estorno e novo). */
  nextId: () => string
}

export interface LinkedEntrySync {
  errors: string[]
  entries: FinancialEntry[]
}

/** Lançamento vivo (não cancelado nem estornado) vinculado à origem. */
export function linkedEntryOf(entries: FinancialEntry[], link: { expenseId?: string; bovineId?: string }, origin: FinancialEntryOrigin): FinancialEntry | undefined {
  return entries.find((e) =>
    e.origin === origin && e.active !== false && e.status !== 'cancelado'
    && (link.expenseId ? e.expenseId === link.expenseId : e.bovineId === link.bovineId)
    && !reversalOf(e.id, entries))
}

/**
 * Mantém o lançamento da origem coerente com ela:
 *  - sem lançamento e com valor: cria (pendente, ou liquidado se "já paga");
 *  - pendente: atualiza descrição, valor e datas (ou liquida, se "já paga");
 *  - liquidado com outro valor: estorna e cria um novo, liquidado, com o valor certo;
 *  - liquidado com o mesmo valor: só atualiza a descrição;
 *  - origem sem valor ou removida (`target` nulo): cancela ou estorna.
 */
export function syncLinkedEntry(
  entries: FinancialEntry[], target: LinkedEntryTarget | null, origin: LinkedEntryTarget['origin'], ctx: LinkContext,
): LinkedEntrySync {
  const current = linkedEntryOf(entries, ctx.link, origin)

  if (!target || !(target.amount > 0)) {
    const fx = undoEntryEffects(current, entries, ctx.open, ctx)
    if (fx.errors.length) return { errors: fx.errors, entries }
    return { errors: [], entries: applyUndo(entries, fx, ctx.now) }
  }

  const fresh = (id: string, settle: boolean): FinancialEntry => ({
    id,
    propertyId: ctx.propertyId,
    userId: ctx.userId,
    ...ctx.link,
    type: target.type,
    origin,
    description: target.description.slice(0, 150),
    amount: round2(target.amount),
    accrualDate: target.accrualDate,
    dueDate: target.dueDate,
    paymentMethod: target.paymentMethod,
    status: settle ? 'liquidado' : 'pendente',
    settledAt: settle ? ctx.date : undefined,
    cashRegisterId: settle ? ctx.open?.id : undefined,
    active: true,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  })

  if (!current) {
    if (ctx.settleNow && !ctx.open) return { errors: ['Abra o caixa para registrar como já paga.'], entries }
    return { errors: [], entries: [...entries, fresh(ctx.id, ctx.settleNow)] }
  }

  if (current.status === 'pendente') {
    if (ctx.settleNow && !ctx.open) return { errors: ['Abra o caixa para registrar como já paga.'], entries }
    const patch: Partial<FinancialEntry> = {
      description: target.description.slice(0, 150),
      amount: round2(target.amount),
      accrualDate: target.accrualDate,
      dueDate: target.dueDate,
      paymentMethod: target.paymentMethod ?? current.paymentMethod,
      ...(ctx.settleNow && ctx.open ? settlePatch(ctx.open, ctx.date) : {}),
      updatedAt: ctx.now,
    }
    return { errors: [], entries: entries.map((e) => (e.id === current.id ? { ...e, ...patch } : e)) }
  }

  // Liquidado
  if (round2(target.amount) === current.amount) {
    return {
      errors: [],
      entries: entries.map((e) => (e.id === current.id ? { ...e, description: target.description.slice(0, 150), updatedAt: ctx.now } : e)),
    }
  }
  if (!ctx.open) return { errors: ['O valor já foi pago: abra o caixa para estornar o anterior e registrar o novo valor.'], entries }
  const reversal = buildReversal(current, ctx.open, ctx)
  return { errors: [], entries: [...entries, reversal, fresh(ctx.nextId(), true)] }
}

/** Aplica cancelamento ou estorno devolvidos por `undoEntryEffects`. */
export function applyUndo(entries: FinancialEntry[], fx: UndoEffects, now: string): FinancialEntry[] {
  let out = entries
  if (fx.cancelId) out = out.map((e) => (e.id === fx.cancelId ? { ...e, status: 'cancelado' as const, updatedAt: now } : e))
  if (fx.reversal) out = [...out, fx.reversal]
  return out
}

// ─── Lançamento da venda ──────────────────────────────────────────────────────

/** Venda à vista é a que não tem vencimento posterior à data da venda. */
export function isCashSale(sale: Pick<Sale, 'date' | 'dueDate'>): boolean {
  return !sale.dueDate || sale.dueDate <= sale.date
}

/**
 * Lançamento de entrada gerado ao confirmar a venda: liquidado se for à vista e
 * houver caixa aberto (e quem confirma pediu para liquidar); senão pendente,
 * vencendo no vencimento informado ou, à vista sem caixa, na data da venda.
 */
export function saleEntry(
  sale: Pick<Sale, 'id' | 'propertyId' | 'code' | 'date' | 'dueDate' | 'totalValue' | 'paymentMethod'>,
  clientName: string | undefined,
  open: RegisterRef | undefined,
  settle: boolean,
  ctx: EntryContext,
): FinancialEntry {
  const liquid = isCashSale(sale) && !!open && settle
  return {
    id: ctx.id,
    propertyId: sale.propertyId,
    userId: ctx.userId,
    saleId: sale.id,
    type: 'entrada',
    origin: 'venda',
    description: `Venda ${sale.code}${clientName ? ` · ${clientName}` : ''}`.slice(0, 150),
    amount: round2(sale.totalValue ?? 0),
    accrualDate: sale.date,
    dueDate: liquid ? undefined : (sale.dueDate ?? sale.date),
    status: liquid ? 'liquidado' : 'pendente',
    settledAt: liquid ? ctx.date : undefined,
    cashRegisterId: liquid ? open!.id : undefined,
    paymentMethod: sale.paymentMethod,
    active: true,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  }
}

// ─── Lançamento manual ────────────────────────────────────────────────────────

export interface ManualEntryInput {
  type: FinancialEntryType
  description: string
  amount: number
  accrualDate: string
  dueDate?: string
  paymentMethod?: PaymentMethod
}

export function validateManualEntry(input: ManualEntryInput): string[] {
  const errors: string[] = []
  if (!input.description.trim()) errors.push('Informe a descrição.')
  if (!(input.amount > 0)) errors.push('O valor deve ser maior que zero.')
  if (!input.accrualDate) errors.push('Informe a data de competência.')
  if (input.dueDate && input.accrualDate && input.dueDate < input.accrualDate) errors.push('O vencimento não pode ser antes da competência.')
  return errors
}
