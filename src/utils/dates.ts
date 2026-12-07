import { format } from 'date-fns'

// Datas de calendário (AAAA-MM-DD) sempre no fuso do aparelho. Não use
// `toISOString().slice(0, 10)` para "hoje": isso dá a data em UTC, que no
// Brasil já é o dia seguinte a partir das 20h ou 21h.

/** Data de hoje (AAAA-MM-DD) no fuso local. */
export function todayISO(): string {
  return format(new Date(), 'yyyy-MM-dd')
}

/** Data de calendário (AAAA-MM-DD) de um instante, no fuso local. */
export function toISODate(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}
