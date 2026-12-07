// Código de documento legível: PREFIXO-ANO-SEQUÊNCIA, com quatro dígitos e
// sequência própria de cada ano (reinicia em 0001 em janeiro). A unicidade é
// por propriedade: quem chama passa só os códigos da propriedade.
// Exemplos: VND-2026-0001 (venda), CX-2026-0001 (caixa).

export type DocumentPrefix = 'VND' | 'CX'

/** Próximo código do prefixo no ano, dados os códigos já emitidos. */
export function nextDocumentCode(prefix: DocumentPrefix, year: number, existingCodes: string[]): string {
  const head = `${prefix}-${year}-`
  let max = 0
  for (const code of existingCodes) {
    if (!code.startsWith(head)) continue
    const seq = Number(code.slice(head.length))
    if (Number.isInteger(seq) && seq > max) max = seq
  }
  return `${head}${String(max + 1).padStart(4, '0')}`
}
