import { todayISO } from '@/utils/dates'

// Data de negócio das ações do store. Na tela, é sempre hoje. A rotina de
// demonstração aplica cada operação "no dia" em que ela aconteceu, com
// `withBusinessDate`, para que caixa, lançamentos, venda e óbito do histórico
// fiquem com as próprias datas, passando pelas mesmas ações que a tela usa.

let override: string | null = null

/** Dia corrente das ações (AAAA-MM-DD). */
export function businessDate(): string {
  return override ?? todayISO()
}

/** Instante das ações (ISO). No histórico, meio-dia do dia de negócio, no fuso local. */
export function businessNow(): string {
  return override ? new Date(`${override}T12:00:00`).toISOString() : new Date().toISOString()
}

/** Executa `fn` como se o dia fosse `date`. Síncrono: o relógio volta ao normal no fim. */
export function withBusinessDate<T>(date: string, fn: () => T): T {
  const previous = override
  override = date
  try {
    return fn()
  } finally {
    override = previous
  }
}
