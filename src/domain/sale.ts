import type { Bovine, BovineStatus, Membership, Sale, SaleItem, SaleLotStatus } from '@/types/domain'
import { kgToArroba, round2 } from '@/domain/weight'

// Regras da venda de bovinos (escopo v2.6, §8.13). Funções puras: calculam
// totais, validam a confirmação e descrevem as mudanças que confirmar ou
// cancelar provoca. Quem aplica as mudanças é o store.

export interface SaleItemInput {
  bovineId: string
  weightKg: number
}

export interface PricedSaleItem extends SaleItemInput {
  arrobas: number
  itemValue: number
}

export interface SaleTotals {
  items: PricedSaleItem[]
  totalWeightKg: number
  totalArrobas: number
  totalValue: number
}

/**
 * Totais da venda a partir dos itens. Arrobas e valor do total saem do peso
 * total (não da soma dos itens já arredondados), para não acumular centavos.
 */
export function computeSaleTotals(items: SaleItemInput[], pricePerArroba: number): SaleTotals {
  const priced = items.map((item) => {
    const arrobas = kgToArroba(item.weightKg)
    return { ...item, arrobas: round2(arrobas), itemValue: round2(arrobas * pricePerArroba) }
  })
  const totalWeightKg = round2(items.reduce((sum, item) => sum + item.weightKg, 0))
  const totalArrobas = kgToArroba(totalWeightKg)
  return {
    items: priced,
    totalWeightKg,
    totalArrobas: round2(totalArrobas),
    totalValue: round2(totalArrobas * pricePerArroba),
  }
}

export interface SaleConfirmationInput {
  clientId?: string
  date?: string
  pricePerArroba: number
  items: SaleItemInput[]
}

type BovineRef = Pick<Bovine, 'id' | 'name' | 'status' | 'active'>

/** Problemas que impedem confirmar a venda (lista vazia = pode confirmar). */
export function validateSaleConfirmation(input: SaleConfirmationInput, bovines: BovineRef[]): string[] {
  const errors: string[] = []
  if (!input.clientId) errors.push('Selecione o cliente.')
  if (!input.date) errors.push('Informe a data da venda.')
  if (!(input.pricePerArroba > 0)) errors.push('Informe o preço da arroba.')
  if (input.items.length === 0) errors.push('Inclua ao menos um bovino.')

  const seen = new Set<string>()
  for (const item of input.items) {
    const bovine = bovines.find((b) => b.id === item.bovineId)
    const name = bovine?.name ?? 'Bovino'
    if (seen.has(item.bovineId)) errors.push(`${name} aparece mais de uma vez.`)
    seen.add(item.bovineId)
    if (!bovine || bovine.active === false || bovine.status !== 'ativo') {
      errors.push(`${name} não está ativo na propriedade.`)
    }
    if (!(item.weightKg > 0)) errors.push(`Peso inválido para ${name}.`)
  }
  return errors
}

/** Mudanças que confirmar ou cancelar uma venda provoca nos outros registros. */
export interface SaleEffects {
  bovines: { id: string; status: BovineStatus; exitDate?: string; leaveHerd: boolean }[]
  closeMemberships: { id: string; endDate: string }[]
  saleLot?: { id: string; status: SaleLotStatus }
}

type MembershipRef = Pick<Membership, 'id' | 'bovineId' | 'endDate' | 'active'>

/**
 * Confirmar: cada bovino vendido passa a `vendido`, com data de baixa igual à
 * data da venda, e sai do rebanho; os pertencimentos abertos são encerrados
 * na mesma data; o lote de origem, se houver, fica `vendido`.
 */
export function confirmSaleEffects(
  sale: Pick<Sale, 'date' | 'saleLotId'>,
  items: Pick<SaleItem, 'bovineId'>[],
  memberships: MembershipRef[],
): SaleEffects {
  const sold = new Set(items.map((i) => i.bovineId))
  return {
    bovines: [...sold].map((id) => ({ id, status: 'vendido', exitDate: sale.date, leaveHerd: true })),
    closeMemberships: memberships
      .filter((m) => sold.has(m.bovineId) && !m.endDate && m.active !== false)
      .map((m) => ({ id: m.id, endDate: sale.date })),
    saleLot: sale.saleLotId ? { id: sale.saleLotId, status: 'vendido' } : undefined,
  }
}

/**
 * Cancelar venda confirmada: os bovinos voltam a `ativo`, sem data de baixa.
 * Os pertencimentos não são reabertos (o usuário recoloca os animais no
 * rebanho, se quiser); o lote de origem volta a `disponivel`.
 */
export function cancelSaleEffects(
  sale: Pick<Sale, 'saleLotId'>,
  items: Pick<SaleItem, 'bovineId'>[],
): SaleEffects {
  const ids = new Set(items.map((i) => i.bovineId))
  return {
    bovines: [...ids].map((id) => ({ id, status: 'ativo', exitDate: undefined, leaveHerd: false })),
    closeMemberships: [],
    saleLot: sale.saleLotId ? { id: sale.saleLotId, status: 'disponivel' } : undefined,
  }
}

/**
 * Código da venda em rascunho. O código definitivo (VND-AAAA-NNNN) só é
 * emitido na confirmação, para que rascunhos descartados não deixem lacunas na
 * sequência; até lá a venda guarda um código provisório único, derivado do id
 * (o DDL exige `codigo` preenchido e único por propriedade).
 */
export function draftSaleCode(saleId: string): string {
  return `RASCUNHO-${saleId.replace(/-/g, '').slice(0, 8).toUpperCase()}`
}

export function isDraftCode(code: string): boolean {
  return code.startsWith('RASCUNHO-')
}

/** Pagamento: a prazo exige vencimento posterior à data da venda (no mesmo dia, é à vista). */
export function validateSalePayment(sale: { date?: string; dueDate?: string; term: 'avista' | 'aprazo' }): string[] {
  if (sale.term !== 'aprazo') return []
  if (!sale.dueDate) return ['Informe o vencimento da venda a prazo.']
  if (sale.date && sale.dueDate <= sale.date) return ['O vencimento da venda a prazo deve ser depois da data da venda.']
  return []
}
