import { describe, expect, it } from 'vitest'
import { isValidCnpj, isValidCpf, maskPersonDocument, onlyDigits, personDocumentError } from './personDocument'

describe('CPF', () => {
  it('TU28: 529.982.247-25 é válido; dígito trocado e dígitos repetidos são inválidos', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true)
    expect(isValidCpf('529.982.247-24')).toBe(false)
    expect(isValidCpf('111.111.111-11')).toBe(false)
    expect(isValidCpf('5299822472')).toBe(false)
  })

  it('aceita resto menor que 2 (dígito zero)', () => {
    // 000.000.001-91: primeiro verificador com resto 10 → 9; o segundo, com resto 10 → 1.
    expect(isValidCpf('00000000191')).toBe(true)
  })
})

describe('CNPJ', () => {
  it('TU29: 11.222.333/0001-81 é válido; verificador errado e repetidos são inválidos', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true)
    expect(isValidCnpj('11.222.333/0001-80')).toBe(false)
    expect(isValidCnpj('00.000.000/0000-00')).toBe(false)
  })
})

describe('máscara e erro', () => {
  it('formata enquanto se digita', () => {
    expect(maskPersonDocument('529982')).toBe('529.982')
    expect(maskPersonDocument('52998224725')).toBe('529.982.247-25')
    expect(maskPersonDocument('11222333000181')).toBe('11.222.333/0001-81')
    expect(maskPersonDocument('11222333000181', 'fisica')).toBe('112.223.330-00')
    expect(onlyDigits('11.222.333/0001-81')).toBe('11222333000181')
  })

  it('vazio não é erro; o tipo de pessoa decide entre CPF e CNPJ', () => {
    expect(personDocumentError('')).toBeUndefined()
    expect(personDocumentError('529.982.247-25')).toBeUndefined()
    expect(personDocumentError('529.982.247-25', 'juridica')).toBe('CNPJ inválido')
    expect(personDocumentError('123')).toBe('CPF inválido')
  })
})
