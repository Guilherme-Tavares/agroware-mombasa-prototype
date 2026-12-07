import { useEffect } from 'react'
import { CircleMarker, MapContainer, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

import { COUNTRY_VIEW, REFERENCE_ZOOM } from '@/domain/location'
import { TILE_SOURCES } from '@/lib/tiles'
import OfflineTiles from '@/components/map/OfflineTiles.tsx'
import type { GeoPoint } from '@/types/domain'

function Recenter({ point }: { point?: GeoPoint }) {
  const map = useMap()
  useEffect(() => {
    const id = setTimeout(() => {
      map.invalidateSize()
      if (point) map.setView([point.lat, point.lng], REFERENCE_ZOOM, { animate: false })
      else map.setView([COUNTRY_VIEW.center.lat, COUNTRY_VIEW.center.lng], COUNTRY_VIEW.zoom, { animate: false })
    }, 60)
    return () => clearTimeout(id)
  }, [map, point])
  return null
}

/**
 * Mini mapa com o marcador da localização escolhida. Sem conexão e sem o mapa
 * offline, a imagem não carrega, mas o marcador e a coordenada continuam.
 */
export default function LocationPreview({ point, className }: { point?: GeoPoint; className?: string }) {
  const sat = TILE_SOURCES.satelite
  const start = point ?? COUNTRY_VIEW.center
  return (
    <div className={`relative overflow-hidden rounded-xl border border-gray-200 isolate ${className ?? 'h-40'}`} data-testid="location-preview">
      <MapContainer
        center={[start.lat, start.lng]}
        zoom={point ? REFERENCE_ZOOM : COUNTRY_VIEW.zoom}
        scrollWheelZoom={false}
        zoomControl={false}
        attributionControl={false}
        className="w-full h-full"
        style={{ background: '#0b1f12' }}
      >
        <OfflineTiles sourceId="satelite" url={sat.url} attribution={sat.attribution} maxNativeZoom={sat.maxNativeZoom} />
        <Recenter point={point} />
        {point && (
          <>
            <CircleMarker center={[point.lat, point.lng]} radius={14} pathOptions={{ color: '#FFFFFF', weight: 1.5, fillColor: '#2E7D32', fillOpacity: 0.25 }} />
            <CircleMarker center={[point.lat, point.lng]} radius={6} pathOptions={{ color: '#FFFFFF', weight: 2, fillColor: '#2E7D32', fillOpacity: 1 }} />
          </>
        )}
      </MapContainer>
      {!point && (
        <div className="absolute inset-0 z-[500] flex items-center justify-center pointer-events-none">
          <span className="px-3 py-1.5 rounded-lg bg-white/90 text-caption text-gray-600">Nenhuma localização escolhida</span>
        </div>
      )}
    </div>
  )
}
