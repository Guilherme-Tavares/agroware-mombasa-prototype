import { addDays, format, parseISO } from 'date-fns'
import type { MedicationApplication } from '@/types/domain'

// Carência: prazo, contado da aplicação, em que o animal não pode ser abatido
// nem vendido para abate. data_fim_carencia = data da aplicação + carência em
// dias. O animal está em carência nos dias anteriores à data de fim; na própria
// data de fim ele já está liberado.

type ApplicationRef = Pick<MedicationApplication, 'bovineId' | 'withdrawalEndDate' | 'active'>

/** Data (AAAA-MM-DD) do fim da carência, ou `undefined` sem carência informada. */
export function withdrawalEndDate(appliedAt: string, withdrawalDays?: number | null): string | undefined {
  if (withdrawalDays == null || withdrawalDays <= 0) return undefined
  return format(addDays(parseISO(appliedAt.slice(0, 10)), withdrawalDays), 'yyyy-MM-dd')
}

/**
 * Fim da carência que ainda vale para o bovino na data (AAAA-MM-DD), ou
 * `undefined` se ele está liberado. Com várias aplicações, vale a que termina
 * mais tarde.
 */
export function withdrawalUntil(applications: ApplicationRef[], bovineId: string, date: string): string | undefined {
  let latest: string | undefined
  for (const a of applications) {
    if (a.bovineId !== bovineId || a.active === false || !a.withdrawalEndDate) continue
    if (date < a.withdrawalEndDate && (!latest || a.withdrawalEndDate > latest)) latest = a.withdrawalEndDate
  }
  return latest
}

/** O bovino está em carência na data (AAAA-MM-DD)? */
export function isInWithdrawal(applications: ApplicationRef[], bovineId: string, date: string): boolean {
  return withdrawalUntil(applications, bovineId, date) !== undefined
}
