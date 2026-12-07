import type { GeoPoint } from '@/types/domain'

// Leitura de coordenadas digitadas ou coladas (localização de referência da
// propriedade). Aceita:
//   decimal com ponto ou vírgula:  -10.8853, -61.9517   |   -10,8853; -61,9517
//   graus, minutos e segundos:     10°53'07"S 61°57'06"W  (também L/O para leste/oeste)
// Sem hemisfério, a ordem é latitude e depois longitude.

export type CoordinateParseResult =
  | { ok: true; point: GeoPoint }
  | { ok: false; error: string }

const DMS_PART =
  /(-?)(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*'\s*)?(?:(\d+(?:[.,]\d+)?)\s*"\s*)?([NSEWLO])?/gi

const toNumber = (text: string | undefined) => (text ? Number(text.replace(',', '.')) : 0)

function normalize(text: string): string {
  return text
    .trim()
    .replace(/[′’‘`´]/g, "'")
    .replace(/[″“”]|''/g, '"')
    .replace(/º/g, '°')
}

function parseDms(text: string): CoordinateParseResult {
  const parts = [...text.matchAll(DMS_PART)]
  if (parts.length !== 2) return { ok: false, error: 'Informe latitude e longitude em graus, minutos e segundos.' }

  let lat: number | undefined
  let lng: number | undefined
  for (const [index, part] of parts.entries()) {
    const [, minus, deg, min, sec, hemi] = part
    const minutes = toNumber(min)
    const seconds = toNumber(sec)
    if (minutes >= 60 || seconds >= 60) return { ok: false, error: 'Minutos e segundos vão de 0 a 59.' }
    const h = hemi?.toUpperCase()
    const negative = minus === '-' || h === 'S' || h === 'W' || h === 'O'
    const value = (toNumber(deg) + minutes / 60 + seconds / 3600) * (negative ? -1 : 1)
    const isLat = h ? h === 'N' || h === 'S' : index === 0
    if (isLat) {
      if (lat !== undefined) return { ok: false, error: 'Há duas latitudes; falta a longitude.' }
      lat = value
    } else {
      if (lng !== undefined) return { ok: false, error: 'Há duas longitudes; falta a latitude.' }
      lng = value
    }
  }
  return validateRange(lat!, lng!)
}

function parseDecimal(text: string): CoordinateParseResult {
  // Vírgula seguida de dígito é separador decimal; seguida de espaço, separa os números.
  const numbers = text.match(/-?\d+(?:[.,]\d+)?/g) ?? []
  if (numbers.length !== 2) return { ok: false, error: 'Informe latitude e longitude, por exemplo -10.8853, -61.9517.' }
  return validateRange(toNumber(numbers[0]), toNumber(numbers[1]))
}

function validateRange(lat: number, lng: number): CoordinateParseResult {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, error: 'Coordenada inválida.' }
  if (lat < -90 || lat > 90) return { ok: false, error: 'A latitude vai de -90 a 90.' }
  if (lng < -180 || lng > 180) return { ok: false, error: 'A longitude vai de -180 a 180.' }
  return { ok: true, point: { lat, lng } }
}

export function parseCoordinates(input: string): CoordinateParseResult {
  const text = normalize(input)
  if (!text) return { ok: false, error: 'Informe a coordenada.' }
  return text.includes('°') ? parseDms(text) : parseDecimal(text)
}
