import type { GeoPoint, Point } from '@/types/domain'

// Mini mapa do polígono da divisão dentro do contorno da propriedade, para a
// exibição detalhada. Usa as coordenadas geográficas quando as duas formas as
// têm (longitude no eixo x, latitude invertida no y); senão, o viewBox ilustrado.

interface Shape { geo?: GeoPoint[]; plane?: Point[] }

function toPoints(shape: Shape | undefined, useGeo: boolean): Point[] {
  if (!shape) return []
  if (useGeo) return (shape.geo ?? []).map((g) => ({ x: g.lng, y: -g.lat }))
  return shape.plane ?? []
}

export default function PolygonPreview({ outline, area, height = 140 }: { outline?: Shape; area: Shape; height?: number }) {
  const useGeo = (area.geo?.length ?? 0) >= 3 && (!outline || (outline.geo?.length ?? 0) >= 3)
  const inner = toPoints(area, useGeo)
  const outer = toPoints(outline, useGeo)
  if (inner.length < 3) {
    return <p className="text-caption text-gray-400">Divisão sem demarcação no mapa.</p>
  }
  const all = outer.length >= 3 ? [...outer, ...inner] : inner
  const xs = all.map((p) => p.x)
  const ys = all.map((p) => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const w = maxX - minX || 1
  const h = maxY - minY || 1
  const pad = 0.06
  const vb = `${minX - w * pad} ${minY - h * pad} ${w * (1 + 2 * pad)} ${h * (1 + 2 * pad)}`
  const pts = (ps: Point[]) => ps.map((p) => `${p.x},${p.y}`).join(' ')
  return (
    <svg viewBox={vb} preserveAspectRatio="xMidYMid meet" className="w-full rounded-xl bg-primary-bg/50" style={{ height }} role="img" aria-label="Mapa da divisão">
      {outer.length >= 3 && (
        <polygon points={pts(outer)} fill="none" stroke="#9E9E9E" strokeWidth={1.2} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      )}
      <polygon points={pts(inner)} fill="#2E7D32" fillOpacity={0.35} stroke="#2E7D32" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
