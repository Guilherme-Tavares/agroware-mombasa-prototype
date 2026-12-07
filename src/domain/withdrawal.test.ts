import { describe, expect, it } from 'vitest'
import { isInWithdrawal, withdrawalEndDate, withdrawalUntil } from '@/domain/withdrawal'

const app = (bovineId: string, withdrawalEndDate: string | undefined, active = true) =>
  ({ bovineId, withdrawalEndDate, active })

describe('carência de medicamento', () => {
  it('TU15: aplicação em 01/12/2026 com 35 dias termina em 05/01/2027', () => {
    expect(withdrawalEndDate('2026-12-01', 35)).toBe('2027-01-05')
  })

  it('TU16: o mesmo caso, consultado em 20/12/2026, está em carência', () => {
    const applications = [app('b1', withdrawalEndDate('2026-12-01', 35))]
    expect(isInWithdrawal(applications, 'b1', '2026-12-20')).toBe(true)
  })

  it('na própria data de fim o animal já está liberado', () => {
    const applications = [app('b1', '2027-01-05')]
    expect(isInWithdrawal(applications, 'b1', '2027-01-04')).toBe(true)
    expect(isInWithdrawal(applications, 'b1', '2027-01-05')).toBe(false)
  })

  it('aceita data com hora (ISO completo) e conta pelo dia', () => {
    expect(withdrawalEndDate('2026-12-01T22:30:00', 35)).toBe('2027-01-05')
  })

  it('atravessa fevereiro de ano bissexto', () => {
    expect(withdrawalEndDate('2028-02-20', 10)).toBe('2028-03-01')
  })

  it('sem carência informada (0, null ou ausente) não há data de fim', () => {
    expect(withdrawalEndDate('2026-12-01', 0)).toBeUndefined()
    expect(withdrawalEndDate('2026-12-01', null)).toBeUndefined()
    expect(withdrawalEndDate('2026-12-01')).toBeUndefined()
  })

  it('com várias aplicações vale a que termina mais tarde', () => {
    const applications = [app('b1', '2027-01-05'), app('b1', '2027-02-10'), app('b1', '2026-12-25')]
    expect(withdrawalUntil(applications, 'b1', '2026-12-20')).toBe('2027-02-10')
  })

  it('ignora aplicação excluída e aplicação de outro bovino', () => {
    const applications = [app('b1', '2027-01-05', false), app('b2', '2027-01-05')]
    expect(isInWithdrawal(applications, 'b1', '2026-12-20')).toBe(false)
  })
})
