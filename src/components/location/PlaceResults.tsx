import { MapPin, Loader2 } from 'lucide-react'

import { OSM_ATTRIBUTION, OSM_COPYRIGHT_URL, type PlaceResult } from '@/lib/placeSearch'
import type { LookupState } from './usePlaceLookup'

/** Resultados da busca por nome, com a atribuição exigida pelo OpenStreetMap. */
export default function PlaceResults({ state, onPick }: { state: LookupState; onPick: (r: PlaceResult) => void }) {
  if (state.status === 'idle') return null
  if (state.status === 'loading') {
    return (
      <p className="flex items-center gap-2 text-caption text-gray-500" role="status">
        <Loader2 size={14} className="animate-spin" /> Buscando...
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      {state.message && (
        <p role={state.status === 'error' ? 'alert' : 'status'} className={`text-caption ${state.status === 'error' ? 'text-alert-dark' : 'text-gray-500'}`}>
          {state.message}
        </p>
      )}
      {state.results.length > 0 && (
        <ul className="flex flex-col rounded-xl border border-gray-100 divide-y divide-gray-100 overflow-hidden bg-white" aria-label="Resultados da busca">
          {state.results.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onPick(r)} className="w-full flex items-start gap-2 px-3 py-2 text-left hover:bg-gray-50">
                <MapPin size={14} className="text-primary mt-0.5 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-caption font-medium text-gray-900 truncate">{r.name}</span>
                  <span className="block text-[11px] text-gray-400 line-clamp-2">{r.label}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {state.status === 'done' && (
        <p className="text-[10px] text-gray-400">
          Busca: Nominatim ·{' '}
          <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer" className="underline">{OSM_ATTRIBUTION}</a>
        </p>
      )}
    </div>
  )
}
