import { describe, expect, it } from 'vitest'
import { pointToGeo, pointToViewbox, polyToGeo, polyToViewbox } from '@/domain/projection'

// Propriedade com contorno no viewBox (offline) e no mapa real (online).
const farm = {
  polygon: [{ x: 100, y: 100 }, { x: 900, y: 100 }, { x: 900, y: 600 }, { x: 100, y: 600 }],
  geoPolygon: [
    { lat: -10.87, lng: -61.96 }, { lat: -10.87, lng: -61.94 },
    { lat: -10.89, lng: -61.94 }, { lat: -10.89, lng: -61.96 },
  ],
}

describe('projeção viewBox ↔ geográfica', () => {
  it('canto superior esquerdo do viewBox é o noroeste do mapa', () => {
    const g = pointToGeo({ x: 100, y: 100 }, farm)!
    expect(g.lat).toBeCloseTo(-10.87, 10)
    expect(g.lng).toBeCloseTo(-61.96, 10)
  })

  it('ida e volta preserva o ponto', () => {
    const p = { x: 437, y: 288 }
    const back = pointToViewbox(pointToGeo(p, farm)!, farm)!
    expect(back.x).toBeCloseTo(p.x, 8)
    expect(back.y).toBeCloseTo(p.y, 8)
    const poly = polyToViewbox(polyToGeo(farm.polygon, farm)!, farm)!
    poly.forEach((q, i) => {
      expect(q.x).toBeCloseTo(farm.polygon[i].x, 8)
      expect(q.y).toBeCloseTo(farm.polygon[i].y, 8)
    })
  })

  it('sem contorno geográfico ou com contorno degenerado não projeta', () => {
    expect(pointToGeo({ x: 1, y: 1 }, { polygon: farm.polygon })).toBeNull()
    expect(polyToGeo(farm.polygon, { polygon: farm.polygon })).toBeNull()
    const flat = { ...farm, polygon: farm.polygon.map((p) => ({ ...p, y: 100 })) }
    expect(pointToGeo({ x: 1, y: 1 }, flat)).toBeNull()
    const flatGeo = { ...farm, geoPolygon: farm.geoPolygon.map((g) => ({ ...g, lat: -10.87 })) }
    expect(pointToViewbox({ lat: -10.88, lng: -61.95 }, flatGeo)).toBeNull()
    expect(polyToViewbox(farm.geoPolygon, flatGeo)).toBeNull()
  })
})
