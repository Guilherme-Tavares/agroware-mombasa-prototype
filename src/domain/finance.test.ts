import { describe, expect, it } from 'vitest'
import type { FinancialEntry } from '@/types/domain'
import {
  buildReversal, entryState, isCashSale, linkedEntryOf, openRegisterOf, reverseBlockers, saleEntry,
  settleBlockers, settlePatch, syncLinkedEntry, undoEntryEffects, validateManualEntry,
  type LinkContext, type LinkedEntryTarget,
} from './finance'

const open = { id: 'cx2', propertyId: 'p1', status: 'aberto' as const, active: true }
const closed = { id: 'cx1', propertyId: 'p1', status: 'fechado' as const, active: true }
const ctx = { id: 'new', userId: 'u1', date: '2026-12-07', now: '2026-12-07T10:00:00.000Z' }

const entry = (over: Partial<FinancialEntry>): FinancialEntry => ({
  id: 'e1', propertyId: 'p1', userId: 'u1', type: 'saida', origin: 'despesa', description: 'Sal mineral',
  amount: 300, accrualDate: '2026-12-01', status: 'pendente', active: true, ...over,
})

describe('caixa aberto e situação', () => {
  it('encontra só o caixa aberto e ativo da propriedade', () => {
    expect(openRegisterOf([closed, open, { ...open, id: 'x', propertyId: 'p2' }], 'p1')?.id).toBe('cx2')
    expect(openRegisterOf([closed, { ...open, active: false }], 'p1')).toBeUndefined()
  })

  it('situação: vencido, estornado e cancelado', () => {
    const late = entry({ dueDate: '2026-12-01' })
    expect(entryState(late, [late], '2026-12-07')).toBe('vencido')
    expect(entryState(late, [late], '2026-12-01')).toBe('pendente')
    const paid = entry({ status: 'liquidado', settledAt: '2026-12-02', cashRegisterId: 'cx2' })
    const rev = buildReversal(paid, open, ctx)
    expect(entryState(paid, [paid], '2026-12-07')).toBe('liquidado')
    expect(entryState(paid, [paid, rev], '2026-12-07')).toBe('estornado')
    expect(entryState(entry({ status: 'cancelado' }), [], '2026-12-07')).toBe('cancelado')
  })
})

describe('liquidar e estornar', () => {
  it('liquidar exige pendente e caixa aberto', () => {
    expect(settleBlockers(entry({}), undefined)[0]).toMatch(/Abra o caixa/)
    expect(settleBlockers(entry({ status: 'liquidado' }), open)[0]).toMatch(/pendentes/)
    expect(settleBlockers(entry({}), open)).toEqual([])
    expect(settlePatch(open, '2026-12-07', 'pix')).toEqual({ status: 'liquidado', settledAt: '2026-12-07', cashRegisterId: 'cx2', paymentMethod: 'pix' })
  })

  it('estorno é o inverso, liquidado no caixa aberto e vinculado ao original', () => {
    const paid = entry({ type: 'entrada', origin: 'venda', status: 'liquidado', settledAt: '2026-12-02', cashRegisterId: 'cx1', saleId: 's1' })
    const rev = buildReversal(paid, open, ctx)
    expect(rev).toMatchObject({ type: 'saida', origin: 'estorno', reversedEntryId: 'e1', status: 'liquidado', cashRegisterId: 'cx2', amount: 300, saleId: 's1' })
    expect(reverseBlockers(paid, [paid, rev], open)[0]).toMatch(/já foi estornado/)
    expect(reverseBlockers(rev, [paid, rev], open)[0]).toMatch(/não pode ser estornado/)
    expect(reverseBlockers(entry({}), [], open)[0]).toMatch(/pendente se cancela/)
    expect(reverseBlockers(paid, [paid], undefined)[0]).toMatch(/Abra o caixa/)
  })

  it('TU33: desfazer cancela o pendente e estorna o liquidado; sem caixa, o liquidado é recusado', () => {
    expect(undoEntryEffects(entry({}), [], open, ctx)).toEqual({ errors: [], cancelId: 'e1' })
    const paid = entry({ status: 'liquidado', settledAt: '2026-12-02', cashRegisterId: 'cx1' })
    const fx = undoEntryEffects(paid, [paid], open, ctx)
    expect(fx.reversal).toMatchObject({ type: 'entrada', origin: 'estorno', reversedEntryId: 'e1' })
    expect(undoEntryEffects(paid, [paid], undefined, ctx).errors).toHaveLength(1)
    expect(undoEntryEffects(entry({ status: 'cancelado' }), [], open, ctx)).toEqual({ errors: [] })
  })
})

describe('lançamento da venda', () => {
  const sale = { id: 's1', propertyId: 'p1', code: 'VND-2026-0003', date: '2026-12-07', totalValue: 10200, paymentMethod: 'pix' as const }

  it('TU32: à vista com caixa aberto liquida; a prazo fica pendente com vencimento', () => {
    expect(saleEntry(sale, 'Frigorífico Exemplo', open, true, ctx)).toMatchObject({
      type: 'entrada', origin: 'venda', status: 'liquidado', settledAt: '2026-12-07', cashRegisterId: 'cx2', amount: 10200,
      description: 'Venda VND-2026-0003 · Frigorífico Exemplo',
    })
    expect(saleEntry({ ...sale, dueDate: '2027-01-06' }, undefined, open, true, ctx)).toMatchObject({ status: 'pendente', dueDate: '2027-01-06' })
  })

  it('à vista sem caixa aberto fica pendente, vencendo na data da venda', () => {
    expect(saleEntry(sale, undefined, undefined, true, ctx)).toMatchObject({ status: 'pendente', dueDate: '2026-12-07', cashRegisterId: undefined })
    expect(isCashSale({ date: '2026-12-07', dueDate: '2026-12-07' })).toBe(true)
  })
})

describe('lançamento vinculado (despesa)', () => {
  const target: LinkedEntryTarget = { type: 'saida', origin: 'despesa', description: 'Sal mineral', amount: 300, accrualDate: '2026-12-01' }
  let n = 0
  const link = (over: Partial<LinkContext> = {}): LinkContext => ({
    ...ctx, propertyId: 'p1', link: { expenseId: 'd1' }, open, settleNow: false, nextId: () => `gen${++n}`, ...over,
  })

  it('cria pendente; "já paga" liquida no caixa aberto; sem caixa, recusa', () => {
    expect(syncLinkedEntry([], target, 'despesa', link()).entries[0]).toMatchObject({ status: 'pendente', expenseId: 'd1', amount: 300 })
    expect(syncLinkedEntry([], target, 'despesa', link({ settleNow: true })).entries[0]).toMatchObject({ status: 'liquidado', cashRegisterId: 'cx2' })
    expect(syncLinkedEntry([], target, 'despesa', link({ settleNow: true, open: undefined })).errors).toHaveLength(1)
  })

  it('editar atualiza o pendente', () => {
    const pending = entry({ expenseId: 'd1' })
    const r = syncLinkedEntry([pending], { ...target, amount: 350, description: 'Sal mineral 25 kg' }, 'despesa', link())
    expect(r.entries).toHaveLength(1)
    expect(r.entries[0]).toMatchObject({ id: 'e1', amount: 350, description: 'Sal mineral 25 kg', status: 'pendente' })
  })

  it('TU34: despesa paga com outro valor: estorna a anterior e lança o novo valor, liquidado', () => {
    const paid = entry({ expenseId: 'd1', status: 'liquidado', settledAt: '2026-12-02', cashRegisterId: 'cx1' })
    const r = syncLinkedEntry([paid], { ...target, amount: 280 }, 'despesa', link())
    expect(r.errors).toEqual([])
    expect(r.entries).toHaveLength(3)
    expect(r.entries[1]).toMatchObject({ origin: 'estorno', type: 'entrada', reversedEntryId: 'e1', amount: 300 })
    expect(r.entries[2]).toMatchObject({ origin: 'despesa', status: 'liquidado', amount: 280, expenseId: 'd1' })
    expect(linkedEntryOf(r.entries, { expenseId: 'd1' }, 'despesa')?.amount).toBe(280)
  })

  it('despesa paga com o mesmo valor só muda a descrição', () => {
    const paid = entry({ expenseId: 'd1', status: 'liquidado', settledAt: '2026-12-02', cashRegisterId: 'cx1' })
    const r = syncLinkedEntry([paid], { ...target, description: 'Outro texto' }, 'despesa', link({ open: undefined }))
    expect(r.entries).toEqual([{ ...paid, description: 'Outro texto', updatedAt: ctx.now }])
  })

  it('remover a despesa cancela o pendente ou estorna o pago', () => {
    expect(syncLinkedEntry([entry({ expenseId: 'd1' })], null, 'despesa', link()).entries[0].status).toBe('cancelado')
    const paid = entry({ expenseId: 'd1', status: 'liquidado', settledAt: '2026-12-02', cashRegisterId: 'cx1' })
    const r = syncLinkedEntry([paid], null, 'despesa', link())
    expect(r.entries[1]).toMatchObject({ origin: 'estorno', reversedEntryId: 'e1' })
    expect(syncLinkedEntry([paid], null, 'despesa', link({ open: undefined })).errors).toHaveLength(1)
  })

  it('aquisição de bovino usa o vínculo pelo bovino', () => {
    const r = syncLinkedEntry([], { ...target, origin: 'aquisicao_bovino', description: 'Aquisição de Garrote 1' }, 'aquisicao_bovino', link({ link: { bovineId: 'b1' } }))
    expect(r.entries[0]).toMatchObject({ origin: 'aquisicao_bovino', bovineId: 'b1' })
    expect(r.entries[0].expenseId).toBeUndefined()
  })
})

describe('lançamento manual', () => {
  it('valida descrição, valor e vencimento', () => {
    expect(validateManualEntry({ type: 'entrada', description: '', amount: 0, accrualDate: '2026-12-07', dueDate: '2026-12-01' })).toHaveLength(3)
    expect(validateManualEntry({ type: 'saida', description: 'Frete', amount: 120, accrualDate: '2026-12-07' })).toEqual([])
  })
})
