// CPF e CNPJ do cliente (RF78): máscara e validação dos dígitos verificadores.
// O campo é opcional; quando preenchido, precisa ser válido. Guarda-se só os
// dígitos e a tela formata.

/** Só os dígitos do texto digitado. */
export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '')
}

function allSameDigit(digits: string): boolean {
  return /^(\d)\1*$/.test(digits)
}

/** Dígito verificador pelo módulo 11, com os pesos dados. */
function checkDigit(digits: string, weights: number[]): number {
  const sum = weights.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0)
  const rest = sum % 11
  return rest < 2 ? 0 : 11 - rest
}

/** CPF válido: 11 dígitos, não todos iguais, com os dois verificadores corretos. */
export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value)
  if (d.length !== 11 || allSameDigit(d)) return false
  const d1 = checkDigit(d, [10, 9, 8, 7, 6, 5, 4, 3, 2])
  const d2 = checkDigit(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
  return d1 === Number(d[9]) && d2 === Number(d[10])
}

/** CNPJ válido: 14 dígitos, não todos iguais, com os dois verificadores corretos. */
export function isValidCnpj(value: string): boolean {
  const d = onlyDigits(value)
  if (d.length !== 14 || allSameDigit(d)) return false
  const d1 = checkDigit(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
  const d2 = checkDigit(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
  return d1 === Number(d[12]) && d2 === Number(d[13])
}

export type PersonKind = 'fisica' | 'juridica'

/**
 * Máscara progressiva, aplicada enquanto se digita. Sem tipo informado, até 11
 * dígitos formata como CPF e acima disso como CNPJ.
 */
export function maskPersonDocument(value: string, kind?: PersonKind): string {
  const d = onlyDigits(value).slice(0, kind === 'fisica' ? 11 : 14)
  const asCnpj = kind === 'juridica' || (!kind && d.length > 11)
  if (asCnpj) {
    return d
      .replace(/^(\d{2})(\d)/, '$1.$2')
      .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2')
      .replace(/(\d{4})(\d)/, '$1-$2')
  }
  return d
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
}

/**
 * Erro do documento informado, ou `undefined` se estiver vazio ou válido. O
 * tipo de pessoa, quando informado, decide entre CPF e CNPJ; sem ele, decide o
 * número de dígitos.
 */
export function personDocumentError(value: string, kind?: PersonKind): string | undefined {
  const d = onlyDigits(value)
  if (!d) return undefined
  const asCnpj = kind ? kind === 'juridica' : d.length > 11
  if (asCnpj) return isValidCnpj(d) ? undefined : 'CNPJ inválido'
  return isValidCpf(d) ? undefined : 'CPF inválido'
}
