import { useEffect } from 'react'
import { useMap } from 'react-leaflet'

import type { GeoPoint } from '@/types/domain'

/** Pedido de foco: `seq` muda a cada pedido, mesmo que o ponto se repita. */
export interface MapFocusRequest {
  point: GeoPoint
  zoom: number
  seq: number
}

/** Dentro de um `MapContainer`: leva o mapa ao ponto pedido (busca, localização). */
export default function MapFocus({ focus }: { focus: MapFocusRequest | null }) {
  const map = useMap()
  useEffect(() => {
    if (!focus) return
    map.invalidateSize()
    map.flyTo([focus.point.lat, focus.point.lng], focus.zoom, { duration: 0.8 })
  }, [map, focus])
  return null
}
