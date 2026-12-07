import { describe, expect, it } from 'vitest'
import { editTransferDateEffects, latestTransfer, reverseTransferEffects, transferReversalBlockers } from './transfer'

// Bovino b1 estava no rebanho h1 (propriedade A) e foi transferido para B em 10/11.
const herds = [{ id: 'h1', farmId: 'A', active: true }, { id: 'h2', farmId: 'B', active: true }]
const transfer = { id: 't1', bovineId: 'b1', originPropertyId: 'A', destinationPropertyId: 'B', date: '2026-11-10', active: true }
const bovine = { id: 'b1', propertyId: 'B', status: 'ativo' as const, active: true }
const closed = { id: 'm1', bovineId: 'b1', herdId: 'h1', startDate: '2026-05-01', endDate: '2026-11-10', active: true }

describe('latestTransfer', () => {
  it('ignora removidas e outros bovinos', () => {
    const older = { ...transfer, id: 't0', date: '2026-01-01' }
    const removed = { ...transfer, id: 't2', date: '2026-12-01', active: false }
    expect(latestTransfer([older, transfer, removed, { ...transfer, id: 'x', bovineId: 'b2', date: '2027-01-01' }], 'b1')?.id).toBe('t1')
  })
})

describe('reverseTransferEffects', () => {
  it('TU27: desfazer volta o bovino à origem e reabre o pertencimento encerrado', () => {
    const fx = reverseTransferEffects(transfer, [transfer], bovine, [closed], herds)
    expect(fx.errors).toEqual([])
    expect(fx.bovine).toEqual({ propertyId: 'A', herdId: 'h1' })
    expect(fx.memberships).toEqual([{ id: 'm1', endDate: null }])
  })

  it('rebanho de origem removido: volta à origem sem rebanho', () => {
    const fx = reverseTransferEffects(transfer, [transfer], bovine, [closed], [{ ...herds[0], active: false }])
    expect(fx.bovine).toEqual({ propertyId: 'A', herdId: undefined })
    expect(fx.memberships).toEqual([])
  })

  it('bloqueia quando há transferência posterior, bovino fora do destino ou já num rebanho do destino', () => {
    const later = { ...transfer, id: 't2', date: '2026-11-20', originPropertyId: 'B', destinationPropertyId: 'C' }
    expect(transferReversalBlockers(transfer, [transfer, later], bovine, [])[0]).toMatch(/mais recente/)
    expect(transferReversalBlockers(transfer, [transfer], { ...bovine, status: 'vendido' }, [])[0]).toMatch(/saiu/)
    expect(transferReversalBlockers(transfer, [transfer], { ...bovine, propertyId: 'A' }, [])[0]).toMatch(/destino/)
    const inDest = { id: 'm2', bovineId: 'b1', herdId: 'h2', startDate: '2026-11-12', active: true }
    expect(reverseTransferEffects(transfer, [transfer], bovine, [closed, inDest], herds).errors[0]).toMatch(/rebanho/)
  })
})

describe('editTransferDateEffects', () => {
  it('a nova data move o fim do pertencimento encerrado', () => {
    const fx = editTransferDateEffects(transfer, '2026-11-08', [transfer], bovine, [closed], herds)
    expect(fx).toEqual({ errors: [], memberships: [{ id: 'm1', endDate: '2026-11-08' }] })
  })

  it('recusa data anterior à entrada no rebanho de origem', () => {
    expect(editTransferDateEffects(transfer, '2026-04-01', [transfer], bovine, [closed], herds).errors[0]).toMatch(/entrada/)
  })
})
