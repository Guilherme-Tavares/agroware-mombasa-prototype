import { describe, expect, it } from 'vitest'
import type { GeoPoint, Point } from '@/types/domain'
import {
  containmentTolerance,
  distance,
  geoCentroid,
  geoPolygonAreaHa,
  geoToViewbox,
  geoPolygonPerimeterM,
  interiorPoint,
  isValidDivisionAnchor,
  nearestPointOnPolygon,
  pointInPolygon,
  polygonCentroid,
  polygonContains,
  polygonPerimeter,
  polygonsOverlap,
  polygonToPoints,
  shoelaceArea,
  snapToEdges,
} from '@/domain/geometry'

const square = (x0: number, y0: number, size: number): Point[] => [
  { x: x0, y: y0 }, { x: x0 + size, y: y0 }, { x: x0 + size, y: y0 + size }, { x: x0, y: y0 + size },
]

// Metros por grau no raio usado em geometry.ts (6.378.137 m).
const M_PER_DEG = (6_378_137 * Math.PI) / 180
const ORIGIN = { lat: -10.88, lng: -61.95 }
const degLat = (m: number) => m / M_PER_DEG
const degLng = (m: number) => m / (M_PER_DEG * Math.cos((ORIGIN.lat * Math.PI) / 180))
/** Quadrado geográfico de `side` metros com o canto sudoeste em ORIGIN, em pontos x = lng, y = lat. */
const geoSquare = (side: number): GeoPoint[] => [
  { lat: ORIGIN.lat, lng: ORIGIN.lng },
  { lat: ORIGIN.lat, lng: ORIGIN.lng + degLng(side) },
  { lat: ORIGIN.lat + degLat(side), lng: ORIGIN.lng + degLng(side) },
  { lat: ORIGIN.lat + degLat(side), lng: ORIGIN.lng },
]
const geoToPoint = (g: GeoPoint): Point => ({ x: g.lng, y: g.lat })

describe('área e perímetro', () => {
  it('TU05: Shoelace de um quadrado de 100 m × 100 m dá 10.000 m² (1 ha)', () => {
    expect(shoelaceArea(square(0, 0, 100))).toBe(10_000)
  })

  it('Shoelace independe do sentido dos vértices e ignora polígono degenerado', () => {
    expect(shoelaceArea([...square(0, 0, 100)].reverse())).toBe(10_000)
    expect(shoelaceArea([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(0)
  })

  it('TU06: quadrado geográfico de ~1 km perto de (-10,88; -61,95) dá ~100 ha (±1%)', () => {
    const area = geoPolygonAreaHa(geoSquare(1000))
    expect(Math.abs(area - 100) / 100).toBeLessThan(0.01)
  })

  it('perímetro geográfico do mesmo quadrado dá ~4 km (±1%)', () => {
    const perimeter = geoPolygonPerimeterM(geoSquare(1000))
    expect(Math.abs(perimeter - 4000) / 4000).toBeLessThan(0.01)
  })

  it('perímetro plano e centroide de um quadrado', () => {
    expect(polygonPerimeter(square(0, 0, 100))).toBe(400)
    expect(polygonCentroid(square(0, 0, 100))).toEqual({ x: 50, y: 50 })
  })

  it('centroide de polígono degenerado (pontos alinhados) cai na média dos vértices', () => {
    expect(polygonCentroid([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }])).toEqual({ x: 10, y: 0 })
    expect(polygonCentroid([])).toEqual({ x: 0, y: 0 })
  })
})

describe('ponto em polígono', () => {
  it('TU07: centro do quadrado está dentro; ponto externo, fora', () => {
    const sq = square(0, 0, 100)
    expect(pointInPolygon({ x: 50, y: 50 }, sq)).toBe(true)
    expect(pointInPolygon({ x: 150, y: 50 }, sq)).toBe(false)
  })

  it('polígono com menos de três vértices não contém nada', () => {
    expect(pointInPolygon({ x: 0, y: 0 }, [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(false)
  })

  it('interiorPoint cai dentro de um polígono em "U", onde o centroide cai fora', () => {
    const u: Point[] = [
      { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 70 }, { x: 70, y: 70 }, { x: 70, y: 0 },
      { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 },
    ]
    expect(pointInPolygon(polygonCentroid(u), u)).toBe(false)
    expect(pointInPolygon(interiorPoint(u), u)).toBe(true)
  })
})

describe('polígono em polígono (divisão dentro da propriedade)', () => {
  const farm = square(0, 0, 1000)

  it('TU08: divisão que excede o limite em menos de 1 m é aceita', () => {
    const division: Point[] = [
      { x: 600, y: 600 }, { x: 1000.8, y: 600 }, { x: 1000.8, y: 1000 }, { x: 600, y: 1000 },
    ]
    expect(polygonContains(division, farm)).toBe(true)
  })

  it('TU08 em graus (como no mapa real): excesso de 0,8 m é aceito', () => {
    const farmGeo = geoSquare(1000).map(geoToPoint)
    const east = ORIGIN.lng + degLng(1000.8)
    const division: Point[] = [
      { x: ORIGIN.lng + degLng(600), y: ORIGIN.lat + degLat(600) },
      { x: east, y: ORIGIN.lat + degLat(600) },
      { x: east, y: ORIGIN.lat + degLat(1000) },
      { x: ORIGIN.lng + degLng(600), y: ORIGIN.lat + degLat(1000) },
    ]
    expect(polygonContains(division, farmGeo)).toBe(true)
  })

  it('divisão que excede o limite além da tolerância é recusada', () => {
    expect(containmentTolerance(farm)).toBeCloseTo(7.07, 2)
    const division: Point[] = [
      { x: 600, y: 600 }, { x: 1020, y: 600 }, { x: 1020, y: 1000 }, { x: 600, y: 1000 },
    ]
    expect(polygonContains(division, farm)).toBe(false)
  })

  it('divisão encostada na borda, com vértices sobre ela, é aceita', () => {
    expect(polygonContains(square(0, 0, 500), farm)).toBe(true)
    expect(polygonContains(farm, farm)).toBe(true)
  })

  it('divisão com vértices dentro mas aresta atravessando recorte côncavo é recusada', () => {
    const uFarm: Point[] = [
      { x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 700 }, { x: 700, y: 700 }, { x: 700, y: 0 },
      { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 },
    ]
    const bridge: Point[] = [{ x: 100, y: 100 }, { x: 900, y: 100 }, { x: 900, y: 900 }, { x: 100, y: 900 }]
    expect(polygonContains(bridge, uFarm)).toBe(false)
  })

  it('tolerância explícita substitui a padrão', () => {
    const division: Point[] = [
      { x: 600, y: 600 }, { x: 1000.8, y: 600 }, { x: 1000.8, y: 1000 }, { x: 600, y: 1000 },
    ]
    expect(polygonContains(division, farm, 0.5)).toBe(false)
  })
})

describe('sobreposição, âncoras e snapping', () => {
  it('divisões vizinhas que só compartilham a aresta não se sobrepõem', () => {
    expect(polygonsOverlap(square(0, 0, 100), square(100, 0, 100))).toBe(false)
  })

  it('divisões que se cruzam ou uma dentro da outra se sobrepõem', () => {
    expect(polygonsOverlap(square(0, 0, 100), square(50, 50, 100))).toBe(true)
    expect(polygonsOverlap(square(0, 0, 100), square(25, 25, 50))).toBe(true)
    expect(polygonsOverlap(square(25, 25, 50), square(0, 0, 100))).toBe(true)
  })

  it('âncora de divisão: dentro da propriedade e fora das outras divisões', () => {
    const farm = square(0, 0, 1000)
    const other = [square(0, 0, 100)]
    expect(isValidDivisionAnchor({ x: 500, y: 500 }, farm, other)).toBe(true)
    expect(isValidDivisionAnchor({ x: 1005, y: 500 }, farm, other)).toBe(true) // sobre a borda (8 un.)
    expect(isValidDivisionAnchor({ x: 1100, y: 500 }, farm, other)).toBe(false)
    expect(isValidDivisionAnchor({ x: 50, y: 50 }, farm, other)).toBe(false)
  })

  it('snapToEdges prefere o vértice e, sem ele, projeta na aresta', () => {
    const polys = [square(0, 0, 100)]
    expect(snapToEdges({ x: 3, y: 2 }, polys, 5)).toEqual({ x: 0, y: 0 })
    expect(snapToEdges({ x: 50, y: 3 }, polys, 5)).toEqual({ x: 50, y: 0 })
    expect(snapToEdges({ x: 50, y: 30 }, polys, 5)).toEqual({ x: 50, y: 30 })
  })
})

describe('conversões auxiliares do mapa', () => {
  it('distância euclidiana e lista de pontos do SVG', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
    expect(polygonToPoints([{ x: 1, y: 2 }, { x: 3, y: 4 }])).toBe('1,2 3,4')
  })

  it('centroide geográfico é a média dos vértices', () => {
    const c = geoCentroid([{ lat: -10, lng: -62 }, { lat: -11, lng: -61 }])
    expect(c.lat).toBeCloseTo(-10.5, 10)
    expect(c.lng).toBeCloseTo(-61.5, 10)
    expect(geoCentroid([])).toEqual({ lat: 0, lng: 0 })
  })

  it('geoToViewbox enquadra o contorno com margem e norte em cima', () => {
    const pts = geoToViewbox(geoSquare(1000))
    expect(pts).toEqual([{ x: 60, y: 640 }, { x: 940, y: 640 }, { x: 940, y: 60 }, { x: 60, y: 60 }])
    expect(geoToViewbox([])).toEqual([])
  })

  it('nearestPointOnPolygon leva um clique de fora para a borda mais próxima', () => {
    expect(nearestPointOnPolygon({ x: 150, y: 40 }, square(0, 0, 100))).toEqual({ x: 100, y: 40 })
    expect(nearestPointOnPolygon({ x: -5, y: -5 }, square(0, 0, 100))).toEqual({ x: 0, y: 0 })
  })
})
