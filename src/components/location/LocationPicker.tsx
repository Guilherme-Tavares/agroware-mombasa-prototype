import { useState } from 'react'
import { Crosshair, Search, Check, X } from 'lucide-react'

import { formatGeoPoint } from '@/domain/location'
import { parseCoordinates } from '@/domain/coordinates'
import type { GeoPoint } from '@/types/domain'
import Button from '@/components/ui/Button.tsx'
import Input from '@/components/ui/Input.tsx'
import LocationPreview from './LocationPreview.tsx'
import PlaceResults from './PlaceResults.tsx'
import { getCurrentLocation, usePlaceLookup } from './usePlaceLookup'

const GEO_SOURCE = 'Localização atual do aparelho'

/**
 * Localização de referência da propriedade (brief §6.1), com três formas de
 * preencher: a localização atual do aparelho, a coordenada digitada ou colada,
 * e a busca por nome. A escolha aparece no mini mapa.
 */
export default function LocationPicker({ value, onChange, previewClassName }: {
  value?: GeoPoint
  onChange: (point: GeoPoint | undefined, source?: string) => void
  previewClassName?: string
}) {
  const [locating, setLocating] = useState(false)
  const [geoMessage, setGeoMessage] = useState<{ text: string; error: boolean } | null>(null)
  const [coordText, setCoordText] = useState('')
  const [coordError, setCoordError] = useState<string>()
  const [nameText, setNameText] = useState('')
  const lookup = usePlaceLookup()
  const [source, setSource] = useState<string>()

  function choose(point: GeoPoint, label: string) {
    setSource(label)
    // Um aviso antigo da localização atual não vale mais para o novo ponto.
    if (label !== GEO_SOURCE) setGeoMessage(null)
    onChange(point, label)
  }

  async function useCurrent() {
    setLocating(true)
    setGeoMessage(null)
    const r = await getCurrentLocation()
    setLocating(false)
    if (!r.ok) { setGeoMessage({ text: r.message, error: true }); return }
    setGeoMessage({ text: `Localização obtida, com precisão de cerca de ${Math.round(r.accuracyM)} m.`, error: false })
    choose(r.point, GEO_SOURCE)
  }

  function applyCoordinates(e?: { preventDefault(): void }) {
    e?.preventDefault()
    const r = parseCoordinates(coordText)
    if (!r.ok) { setCoordError(r.error); return }
    setCoordError(undefined)
    choose(r.point, 'Coordenada informada')
  }

  async function searchName(e?: { preventDefault(): void }) {
    e?.preventDefault()
    const intent = await lookup.run(nameText)
    // Coordenada digitada no campo de nome também vale.
    if (intent.kind === 'coordinate') choose(intent.point, 'Coordenada informada')
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Button type="button" variant="secondary" icon={<Crosshair size={15} />} onClick={useCurrent} loading={locating} fullWidth>
          Usar minha localização atual
        </Button>
        {geoMessage && (
          <p role={geoMessage.error ? 'alert' : 'status'} className={`text-caption ${geoMessage.error ? 'text-alert-dark' : 'text-gray-500'}`}>
            {geoMessage.text}
          </p>
        )}
      </div>

      {/* Sem <form> aninhado: a seção pode estar dentro do formulário da propriedade. */}
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <Input
            label="Coordenadas"
            value={coordText}
            onChange={(e) => { setCoordText(e.target.value); setCoordError(undefined) }}
            onKeyDown={(e) => { if (e.key === 'Enter') applyCoordinates(e) }}
            error={coordError}
            helperText={coordError ? undefined : 'Decimal (-12.3456, -55.1234) ou graus (12°20\'44"S 55°07\'24"W)'}
            inputMode="text"
          />
        </div>
        <Button type="button" variant="secondary" onClick={() => applyCoordinates()} className="mt-1 shrink-0">Aplicar</Button>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <Input
              label="Buscar por nome"
              value={nameText}
              onChange={(e) => setNameText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') searchName(e) }}
              helperText="Município, distrito, linha ou ponto conhecido (precisa de internet)"
            />
          </div>
          <Button type="button" variant="secondary" icon={<Search size={15} />} onClick={() => searchName()} className="mt-1 shrink-0">Buscar</Button>
        </div>
        <PlaceResults state={lookup.state} onPick={(r) => { choose(r.point, r.name); lookup.reset() }} />
      </div>

      <div className="flex flex-col gap-2">
        <LocationPreview point={value} className={previewClassName} />
        {value && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-caption text-gray-600 min-w-0">
              <Check size={13} className="inline text-primary mr-1" />
              <span className="font-data tabular-nums" data-testid="location-value">{formatGeoPoint(value)}</span>
              {source && <span className="text-gray-400"> · {source}</span>}
            </p>
            <button type="button" onClick={() => { setSource(undefined); onChange(undefined) }} className="flex items-center gap-1 text-caption text-gray-500 hover:text-alert shrink-0">
              <X size={13} /> Remover
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
