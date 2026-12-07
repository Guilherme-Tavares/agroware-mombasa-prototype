import { describe, expect, it } from 'vitest'
import { parseCoordinates, type CoordinateParseResult } from '@/domain/coordinates'

function point(result: CoordinateParseResult) {
  if (!result.ok) throw new Error(`esperava coordenada válida, veio: ${result.error}`)
  return result.point
}

describe('parseCoordinates (localização de referência da propriedade)', () => {
  it('TU09: decimal com ponto "-10.8853, -61.9517"', () => {
    expect(point(parseCoordinates('-10.8853, -61.9517'))).toEqual({ lat: -10.8853, lng: -61.9517 })
  })

  it('TU10: decimal com vírgula "-10,8853; -61,9517"', () => {
    expect(point(parseCoordinates('-10,8853; -61,9517'))).toEqual({ lat: -10.8853, lng: -61.9517 })
  })

  it('TU11: graus, minutos e segundos `10°53\'07"S 61°57\'06"W`', () => {
    const p = point(parseCoordinates(`10°53'07"S 61°57'06"W`))
    expect(p.lat.toFixed(6)).toBe('-10.885278')
    expect(p.lng.toFixed(6)).toBe('-61.951667')
  })

  it('TU12: latitude 95 é inválida', () => {
    const r = parseCoordinates('95, -61.9517')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/latitude/i)
  })

  it('longitude fora de -180 a 180 é inválida', () => {
    expect(parseCoordinates('-10.8853, -181').ok).toBe(false)
  })

  it('decimal sem espaço depois da vírgula separadora', () => {
    expect(point(parseCoordinates('-10.8853,-61.9517'))).toEqual({ lat: -10.8853, lng: -61.9517 })
  })

  it('DMS com hemisférios em português (O = oeste) e longitude primeiro', () => {
    const p = point(parseCoordinates(`61°57'06"O 10°53'07"S`))
    expect(p.lat.toFixed(6)).toBe('-10.885278')
    expect(p.lng.toFixed(6)).toBe('-61.951667')
  })

  it('DMS com aspas tipográficas e símbolo º', () => {
    const p = point(parseCoordinates('10º53′07″S 61º57′06″W'))
    expect(p.lat.toFixed(6)).toBe('-10.885278')
    expect(p.lng.toFixed(6)).toBe('-61.951667')
  })

  it('DMS com minutos ou segundos ≥ 60 é inválido', () => {
    expect(parseCoordinates(`10°60'07"S 61°57'06"W`).ok).toBe(false)
    expect(parseCoordinates(`10°53'61"S 61°57'06"W`).ok).toBe(false)
  })

  it('DMS com duas latitudes é inválido', () => {
    expect(parseCoordinates(`10°53'07"S 11°57'06"N`).ok).toBe(false)
  })

  it('texto vazio, um número só ou três números são inválidos', () => {
    expect(parseCoordinates('   ').ok).toBe(false)
    expect(parseCoordinates('-10.8853').ok).toBe(false)
    expect(parseCoordinates('-10.8853, -61.9517, 200').ok).toBe(false)
  })
})
