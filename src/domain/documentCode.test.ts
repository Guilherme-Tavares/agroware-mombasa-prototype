import { describe, expect, it } from 'vitest'
import { nextDocumentCode } from '@/domain/documentCode'

describe('código de documento PREFIXO-ANO-NNNN', () => {
  it('TU19: depois de VND-2026-0009 vem VND-2026-0010', () => {
    expect(nextDocumentCode('VND', 2026, ['VND-2026-0009'])).toBe('VND-2026-0010')
  })

  it('TU20: depois de VND-2026-0042, venda de 2027 começa em VND-2027-0001', () => {
    expect(nextDocumentCode('VND', 2027, ['VND-2026-0042'])).toBe('VND-2027-0001')
  })

  it('primeiro código do ano é 0001', () => {
    expect(nextDocumentCode('CX', 2026, [])).toBe('CX-2026-0001')
  })

  it('segue o maior número emitido, mesmo fora de ordem ou com lacunas', () => {
    expect(nextDocumentCode('VND', 2026, ['VND-2026-0003', 'VND-2026-0011', 'VND-2026-0007'])).toBe('VND-2026-0012')
  })

  it('ignora códigos de outro prefixo e códigos malformados', () => {
    expect(nextDocumentCode('CX', 2026, ['VND-2026-0050', 'CX-2026-abc', 'CX-2026-0002'])).toBe('CX-2026-0003')
  })

  it('passa de 9999 sem truncar', () => {
    expect(nextDocumentCode('VND', 2026, ['VND-2026-9999'])).toBe('VND-2026-10000')
  })
})
