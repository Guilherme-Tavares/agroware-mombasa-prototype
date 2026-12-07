import { describe, expect, it } from 'vitest'
import {
  COUNTRY_VIEW, REFERENCE_ZOOM, classifySearch, formatGeoPoint, geolocationErrorMessage, mapStartView, needsLocationPrompt,
} from './location'

const square = [
  { lat: -12.0, lng: -55.0 }, { lat: -12.0, lng: -54.99 },
  { lat: -12.01, lng: -54.99 }, { lat: -12.01, lng: -55.0 },
]
const ref = { lat: -12.5, lng: -55.5 }

describe('vista inicial do mapa', () => {
  it('TU36: demarcação enquadra o polígono; sem ela, centra na referência (zoom 16); sem as duas, o país', () => {
    expect(mapStartView({ geoPolygon: square, referencePoint: ref })).toMatchObject({ kind: 'polygon', polygon: square })
    expect(mapStartView({ geoPolygon: [], referencePoint: ref })).toEqual({ kind: 'reference', center: ref, zoom: REFERENCE_ZOOM })
    expect(mapStartView({})).toEqual({ kind: 'unknown', center: COUNTRY_VIEW.center, zoom: COUNTRY_VIEW.zoom })
    expect(mapStartView(null).kind).toBe('unknown')
  })

  it('sem centro gravado, o ponto de partida do polígono é o centroide', () => {
    const v = mapStartView({ geoPolygon: square })
    expect(v.center.lat).toBeCloseTo(-12.005, 6)
    expect(v.center.lng).toBeCloseTo(-54.995, 6)
  })

  it('polígono com menos de 3 pontos não conta como demarcação', () => {
    expect(mapStartView({ geoPolygon: square.slice(0, 2), referencePoint: ref }).kind).toBe('reference')
  })

  it('TU37: o mapa pede a localização só sem demarcação e sem referência', () => {
    expect(needsLocationPrompt({})).toBe(true)
    expect(needsLocationPrompt({ referencePoint: ref })).toBe(false)
    expect(needsLocationPrompt({ geoPolygon: square })).toBe(false)
    expect(needsLocationPrompt(null)).toBe(false)
  })
})

describe('busca do mapa', () => {
  it('TU38: coordenada é resolvida localmente; nome vai para a busca online', () => {
    expect(classifySearch(' -12,5; -55,5 ')).toEqual({ kind: 'coordinate', point: ref })
    expect(classifySearch('12°30\'00"S 55°30\'00"W')).toEqual({ kind: 'coordinate', point: { lat: -12.5, lng: -55.5 } })
    expect(classifySearch('  Linha   12 ')).toEqual({ kind: 'name', query: 'Linha 12' })
  })

  it('texto com cara de coordenada, mas inválido, mostra o erro do parser', () => {
    const r = classifySearch('95, -55')
    expect(r.kind).toBe('invalid')
    expect(r.kind === 'invalid' && r.error).toMatch(/latitude/)
  })

  it('nome curto ou vazio não é buscado', () => {
    expect(classifySearch('').kind).toBe('invalid')
    expect(classifySearch('ab').kind).toBe('invalid')
    expect(classifySearch('São').kind).toBe('name')
  })

  it('formata a coordenada com 6 casas', () => {
    expect(formatGeoPoint({ lat: -12.5, lng: -55.123456789 })).toBe('-12.500000, -55.123457')
  })
})

describe('geolocalização', () => {
  it('mensagem para cada falha, sem deixar o usuário sem alternativa', () => {
    expect(geolocationErrorMessage(1)).toMatch(/negada/)
    expect(geolocationErrorMessage(2)).toMatch(/indisponível/)
    expect(geolocationErrorMessage(3)).toMatch(/demorou/)
    expect(geolocationErrorMessage('insecure')).toMatch(/https/)
    for (const f of [1, 2, 3, 'unsupported'] as const) expect(geolocationErrorMessage(f)).toMatch(/coordenada/)
  })
})
