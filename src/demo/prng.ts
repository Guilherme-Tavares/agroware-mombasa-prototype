// Gerador pseudoaleatório com semente (mulberry32). A mesma semente produz a
// mesma sequência em qualquer navegador, o que torna a rotina de demonstração
// reproduzível no ensaio e na defesa.

export interface Rng {
  /** Número em [0, 1). */
  next(): number
  /** Inteiro em [min, max], inclusive. */
  int(min: number, max: number): number
  /** Real em [min, max). */
  float(min: number, max: number): number
  /** Verdadeiro com probabilidade `p`. */
  chance(p: number): boolean
  pick<T>(items: readonly T[]): T
  /** Sorteio ponderado: `[valor, peso][]`. */
  weighted<T>(items: readonly (readonly [T, number])[]): T
  /** Normal (Box-Muller). */
  normal(mean: number, sd: number): number
}

export function createRng(seed: number): Rng {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const rng: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    float: (min, max) => min + next() * (max - min),
    chance: (p) => next() < p,
    pick: (items) => items[Math.floor(next() * items.length)],
    weighted: (items) => {
      const total = items.reduce((sum, [, w]) => sum + w, 0)
      let r = next() * total
      for (const [value, w] of items) {
        r -= w
        if (r < 0) return value
      }
      return items[items.length - 1][0]
    },
    normal: (mean, sd) => {
      const u = 1 - next()
      const v = next()
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    },
  }
  return rng
}
