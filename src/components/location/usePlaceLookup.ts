import { useCallback, useEffect, useRef, useState } from 'react'

import { classifySearch, geolocationErrorMessage, type GeolocationFailure, type SearchIntent } from '@/domain/location'
import { placeSearch, type PlaceResult } from '@/lib/placeSearch'
import type { GeoPoint } from '@/types/domain'

export interface LookupState {
  status: 'idle' | 'loading' | 'done' | 'error'
  results: PlaceResult[]
  message?: string
}

/**
 * Busca do texto digitado: coordenada resolve na hora (offline); nome consulta o
 * Nominatim (só aqui, ao confirmar). Devolve a intenção para quem chamou agir
 * sobre a coordenada; os resultados por nome ficam no estado.
 */
export function usePlaceLookup() {
  const [state, setState] = useState<LookupState>({ status: 'idle', results: [] })
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const run = useCallback(async (text: string): Promise<SearchIntent> => {
    const intent = classifySearch(text)
    if (intent.kind === 'invalid') { setState({ status: 'error', results: [], message: intent.error }); return intent }
    if (intent.kind === 'coordinate') { setState({ status: 'idle', results: [] }); return intent }
    setState({ status: 'loading', results: [] })
    const r = await placeSearch.search(intent.query)
    if (!alive.current) return intent
    if (!r.ok) setState({ status: 'error', results: [], message: r.message })
    else setState({ status: 'done', results: r.results, message: r.results.length ? undefined : 'Nenhum lugar encontrado com esse nome. Tente o município, o distrito ou a coordenada.' })
    return intent
  }, [])

  const reset = useCallback(() => setState({ status: 'idle', results: [] }), [])
  return { state, run, reset }
}

export type GeolocationOutcome = { ok: true; point: GeoPoint; accuracyM: number } | { ok: false; message: string }

/** Localização atual do aparelho (Geolocation API), com as falhas tratadas. */
export function getCurrentLocation(timeoutMs = 15000): Promise<GeolocationOutcome> {
  const fail = (f: GeolocationFailure): GeolocationOutcome => ({ ok: false, message: geolocationErrorMessage(f) })
  if (typeof window !== 'undefined' && window.isSecureContext === false) return Promise.resolve(fail('insecure'))
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(fail('unsupported'))
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ ok: true, point: { lat: pos.coords.latitude, lng: pos.coords.longitude }, accuracyM: pos.coords.accuracy }),
      (err) => resolve(fail(err.code === 1 || err.code === 2 || err.code === 3 ? err.code : 2)),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    )
  })
}
