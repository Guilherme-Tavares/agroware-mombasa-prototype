import type { GeoPoint } from '@/types/domain'

// Busca de lugar por nome no Nominatim (OpenStreetMap), Etapa 6.3. A política
// de uso do serviço público (operations.osmfoundation.org/policies/nominatim)
// pede: no máximo uma requisição por segundo, nada de autocompletar a cada
// tecla, cache dos resultados e atribuição visível. Aqui:
//  - a busca só acontece quando o usuário confirma (quem chama garante);
//  - as requisições são serializadas com intervalo mínimo de 1 s;
//  - o resultado de cada consulta fica em cache durante a sessão;
//  - a atribuição "© OpenStreetMap contributors" aparece junto dos resultados.
// `fetch`, relógio, espera e estado da conexão são injetáveis, para os testes.

export const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search'
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors'
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright'

export interface PlaceResult {
  id: string
  /** Nome completo devolvido pelo serviço. */
  label: string
  /** Primeira parte do nome, para destaque. */
  name: string
  point: GeoPoint
  /** Categoria do OSM (cidade, vila, rodovia...), quando houver. */
  kind?: string
}

export type PlaceSearchResult =
  | { ok: true; results: PlaceResult[]; cached: boolean }
  | { ok: false; reason: 'offline' | 'network' | 'http'; message: string }

export function nominatimUrl(query: string): string {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    limit: '5',
    countrycodes: 'br',
    'accept-language': 'pt-BR',
  })
  return `${NOMINATIM_ENDPOINT}?${params.toString()}`
}

interface NominatimItem {
  place_id?: number | string
  display_name?: string
  name?: string
  lat?: string
  lon?: string
  type?: string
  addresstype?: string
}

/** Converte a resposta do serviço, descartando itens sem coordenada válida. */
export function parseNominatim(json: unknown): PlaceResult[] {
  if (!Array.isArray(json)) return []
  const out: PlaceResult[] = []
  for (const raw of json as NominatimItem[]) {
    const lat = Number(raw?.lat)
    const lng = Number(raw?.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !raw.display_name) continue
    out.push({
      id: String(raw.place_id ?? `${lat},${lng}`),
      label: raw.display_name,
      name: raw.name || raw.display_name.split(',')[0].trim(),
      point: { lat, lng },
      kind: raw.addresstype ?? raw.type,
    })
  }
  return out
}

export const OFFLINE_SEARCH_MESSAGE = 'A busca por nome precisa de internet. Sem conexão, digite a coordenada (por exemplo -10.12, -61.34), que funciona offline.'

export interface PlaceSearchDeps {
  fetch?: typeof fetch
  now?: () => number
  wait?: (ms: number) => Promise<void>
  isOnline?: () => boolean
  minIntervalMs?: number
}

export function createPlaceSearch(deps: PlaceSearchDeps = {}) {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const now = deps.now ?? (() => Date.now())
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const isOnline = deps.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const minInterval = deps.minIntervalMs ?? 1000

  const cache = new Map<string, PlaceResult[]>()
  let lastRequestAt = -Infinity
  let queue: Promise<unknown> = Promise.resolve()

  async function request(query: string): Promise<PlaceSearchResult> {
    const gap = now() - lastRequestAt
    if (gap < minInterval) await wait(minInterval - gap)
    lastRequestAt = now()
    let res: Response
    try {
      res = await doFetch(nominatimUrl(query), { headers: { Accept: 'application/json' } })
    } catch {
      return { ok: false, reason: 'network', message: 'Não foi possível consultar o serviço de busca. Confira a conexão e tente de novo.' }
    }
    if (!res.ok) {
      return { ok: false, reason: 'http', message: res.status === 429
        ? 'O serviço de busca pediu uma pausa. Aguarde alguns segundos e tente de novo.'
        : `O serviço de busca respondeu com erro (${res.status}). Tente de novo mais tarde.` }
    }
    const results = parseNominatim(await res.json().catch(() => []))
    cache.set(query.toLowerCase(), results)
    return { ok: true, results, cached: false }
  }

  return {
    /** Busca o nome (já classificado como nome). Cache primeiro; offline, avisa sem consultar. */
    search(query: string): Promise<PlaceSearchResult> {
      const key = query.trim().toLowerCase()
      const hit = cache.get(key)
      if (hit) return Promise.resolve({ ok: true, results: hit, cached: true })
      if (!isOnline()) return Promise.resolve({ ok: false, reason: 'offline', message: OFFLINE_SEARCH_MESSAGE })
      // Serializa: uma requisição por vez, respeitando o intervalo mínimo.
      const run = queue.then(() => {
        const again = cache.get(key)
        return again ? { ok: true as const, results: again, cached: true } : request(query.trim())
      })
      queue = run.catch(() => undefined)
      return run
    },
    /** Só para testes e para "Apagar dados". */
    clear() { cache.clear() },
  }
}

/** Instância única do app: cache e intervalo valem para a sessão inteira. */
export const placeSearch = createPlaceSearch()
