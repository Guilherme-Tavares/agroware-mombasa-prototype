// Conversão de peso entre quilos e arrobas. Regra única do sistema:
// 1 arroba = 30 kg de peso vivo, equivalente a 15 kg de carcaça com
// rendimento de 50%, que é como o pecuarista negocia o boi em pé.

export const KG_PER_ARROBA = 30

/** kg de peso vivo → arrobas. */
export function kgToArroba(kg: number): number {
  return kg / KG_PER_ARROBA
}

/** Arrobas → kg de peso vivo. */
export function arrobaToKg(arrobas: number): number {
  return arrobas * KG_PER_ARROBA
}

/** Arredonda em duas casas, como as colunas DECIMAL(…,2) do modelo. */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
