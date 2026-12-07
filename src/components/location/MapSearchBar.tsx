import { useState, type FormEvent } from 'react'
import { Search, X, Loader2 } from 'lucide-react'

import type { GeoPoint } from '@/types/domain'
import { cn } from '@/utils/cn'
import PlaceResults from './PlaceResults.tsx'
import { usePlaceLookup } from './usePlaceLookup'

/**
 * Busca no topo do mapa (brief §6.3). Só busca ao confirmar (Enter ou botão),
 * nunca a cada tecla. Coordenada resolve offline; nome consulta o Nominatim.
 */
export default function MapSearchBar({ onPick, className }: {
  onPick: (point: GeoPoint, label: string) => void
  className?: string
}) {
  const [text, setText] = useState('')
  const lookup = usePlaceLookup()
  const busy = lookup.state.status === 'loading'

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const intent = await lookup.run(text)
    if (intent.kind === 'coordinate') onPick(intent.point, 'Coordenada')
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <form onSubmit={submit} role="search" className="flex items-center gap-1 bg-white rounded-xl shadow-floating border border-gray-200 pl-3 pr-1 h-10">
        <Search size={15} className="text-gray-400 shrink-0" />
        <input
          value={text}
          onChange={(e) => { setText(e.target.value); if (lookup.state.status === 'error') lookup.reset() }}
          placeholder="Lugar ou coordenada"
          aria-label="Buscar lugar ou coordenada no mapa"
          enterKeyHint="search"
          className="flex-1 min-w-0 bg-transparent text-body text-gray-900 placeholder:text-gray-400 outline-none"
        />
        {text && !busy && (
          <button type="button" onClick={() => { setText(''); lookup.reset() }} aria-label="Limpar busca" className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100">
            <X size={14} />
          </button>
        )}
        <button type="submit" aria-label="Buscar" className="h-8 px-3 rounded-lg bg-primary text-white text-button hover:bg-primary-dark flex items-center gap-1 shrink-0" disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : 'Buscar'}
        </button>
      </form>
      {lookup.state.status !== 'idle' && lookup.state.status !== 'loading' && (
        <div className="bg-white rounded-xl shadow-floating border border-gray-200 p-2 max-h-72 overflow-y-auto">
          <PlaceResults state={lookup.state} onPick={(r) => { onPick(r.point, r.name); lookup.reset() }} />
        </div>
      )}
    </div>
  )
}
