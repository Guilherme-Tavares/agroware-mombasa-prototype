import type { Farm, GeoPoint } from '@/types/domain'
import { parseCoordinates } from '@/domain/coordinates'

// Localização da propriedade e do mapa (Etapa 6, RF12/RF42). Regras puras:
//  - por onde o mapa começa: o polígono demarcado, senão a localização de
//    referência, senão uma vista neutra do país (e o app pede a localização);
//  - o que o texto da busca do mapa significa: coordenada (resolvida localmente,
//    funciona offline) ou nome de lugar (consulta online);
//  - as mensagens das falhas da geolocalização do navegador.

/** Vista neutra quando não há nada da propriedade: o Brasil inteiro. */
export const COUNTRY_VIEW = { center: { lat: -14.235, lng: -51.925 } as GeoPoint, zoom: 4 }

/** Zoom ao centrar na localização de referência: o suficiente para demarcar. */
export const REFERENCE_ZOOM = 16

type FarmLocation = Pick<Farm, 'geoPolygon' | 'geoCenter' | 'referencePoint'>

export type MapStartView =
  | { kind: 'polygon'; polygon: GeoPoint[]; center: GeoPoint; zoom: number }
  | { kind: 'reference'; center: GeoPoint; zoom: number }
  | { kind: 'unknown'; center: GeoPoint; zoom: number }

function centroid(points: GeoPoint[]): GeoPoint {
  const n = points.length
  return {
    lat: points.reduce((s, p) => s + p.lat, 0) / n,
    lng: points.reduce((s, p) => s + p.lng, 0) / n,
  }
}

export function hasGeoPolygon(farm: FarmLocation | null | undefined): boolean {
  return (farm?.geoPolygon?.length ?? 0) >= 3
}

/**
 * Por onde o mapa georreferenciado começa. Com demarcação, enquadra o polígono
 * (o centro é só o ponto de partida antes do enquadramento); sem ela, centra na
 * referência; sem as duas, mostra o país.
 */
export function mapStartView(farm: FarmLocation | null | undefined): MapStartView {
  if (farm && hasGeoPolygon(farm)) {
    return { kind: 'polygon', polygon: farm.geoPolygon!, center: farm.geoCenter ?? centroid(farm.geoPolygon!), zoom: 15 }
  }
  if (farm?.referencePoint) return { kind: 'reference', center: farm.referencePoint, zoom: REFERENCE_ZOOM }
  return { kind: 'unknown', center: COUNTRY_VIEW.center, zoom: COUNTRY_VIEW.zoom }
}

/** Sem demarcação e sem referência: o mapa pede a localização ao abrir. */
export function needsLocationPrompt(farm: FarmLocation | null | undefined): boolean {
  return !!farm && !hasGeoPolygon(farm) && !farm.referencePoint
}

// ─── Busca no mapa ────────────────────────────────────────────────────────────

export type SearchIntent =
  | { kind: 'coordinate'; point: GeoPoint }
  | { kind: 'name'; query: string }
  | { kind: 'invalid'; error: string }

/** Texto que só tem números, sinais, separadores e marcas de graus: é coordenada. */
const COORDINATE_LIKE = /^[\s\d.,;:+\-°º'"′″’”NSEWLOnsewlo]+$/

export const MIN_NAME_QUERY = 3

/**
 * Classifica o texto da busca. Coordenada válida é resolvida aqui, sem rede;
 * texto com cara de coordenada, mas inválido, devolve o erro do parser (não vai
 * para a busca por nome); o resto é nome de lugar, com no mínimo 3 letras.
 */
export function classifySearch(input: string): SearchIntent {
  const text = input.trim()
  if (!text) return { kind: 'invalid', error: 'Digite um lugar ou uma coordenada.' }
  const parsed = parseCoordinates(text)
  if (parsed.ok) return { kind: 'coordinate', point: parsed.point }
  if (COORDINATE_LIKE.test(text) && /\d/.test(text)) return { kind: 'invalid', error: parsed.error }
  if (text.replace(/[^\p{L}\p{N}]/gu, '').length < MIN_NAME_QUERY) {
    return { kind: 'invalid', error: `Digite ao menos ${MIN_NAME_QUERY} letras para buscar por nome.` }
  }
  return { kind: 'name', query: text.replace(/\s+/g, ' ') }
}

/** Coordenada para exibir e copiar: latitude, longitude com 6 casas. */
export function formatGeoPoint(point: GeoPoint, decimals = 6): string {
  return `${point.lat.toFixed(decimals)}, ${point.lng.toFixed(decimals)}`
}

// ─── Geolocalização do navegador ──────────────────────────────────────────────

/** Falhas: os códigos da Geolocation API (1, 2, 3) e as duas checagens anteriores. */
export type GeolocationFailure = 1 | 2 | 3 | 'unsupported' | 'insecure'

export function geolocationErrorMessage(failure: GeolocationFailure): string {
  switch (failure) {
    case 1: return 'Permissão de localização negada. Libere a localização para este site nas configurações do navegador, ou informe a coordenada.'
    case 2: return 'Não foi possível obter a localização agora (sinal de GPS ou rede indisponível). Tente de novo ao ar livre, ou informe a coordenada.'
    case 3: return 'A localização demorou demais para responder. Tente de novo, ou informe a coordenada.'
    case 'insecure': return 'A localização do aparelho só funciona em conexão segura (https).'
    default: return 'Este navegador não oferece a localização do aparelho. Informe a coordenada ou busque pelo nome.'
  }
}
