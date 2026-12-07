import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, Download, ExternalLink, Maximize2, Minus, Plus } from 'lucide-react'

import AgrowareLogo from '@/assets/logo/AgrowareLogo.tsx'

// Diagrama entidade-relacionamento do banco (escopo v2.6), em rota pública:
// a banca abre o endereço sem criar conta local. O SVG fica em public/ e não
// entra no cache do PWA (só é baixado quando a página é aberta).

const SVG_URL = '/database/mombasa-der.svg'
const SVG_FILE = 'agroware-mombasa-der.svg'
// Tamanho do desenho (viewBox do SVG exportado do MySQL Workbench).
const NATURAL = { width: 1677, height: 2349 }
const MIN_ZOOM = 0.2
const MAX_ZOOM = 4
const STEP = 1.25

const clamp = (v: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v))

export default function DatabaseDiagram() {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState<number | null>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const previous = document.title
    document.title = 'Diagrama entidade-relacionamento · Agroware Mombasa'
    return () => { document.title = previous }
  }, [])

  const fitWidth = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    setZoom(clamp((el.clientWidth - 32) / NATURAL.width))
    el.scrollTo({ left: 0, top: 0 })
  }, [])

  // Começa ajustado à largura da tela.
  useLayoutEffect(() => { fitWidth() }, [fitWidth])

  /** Muda o zoom mantendo fixo o ponto sob (cx, cy) da área visível. */
  const zoomAround = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = viewportRef.current
    if (!el || zoom === null) return
    const next = clamp(zoom * factor)
    if (next === zoom) return
    const px = cx ?? el.clientWidth / 2
    const py = cy ?? el.clientHeight / 2
    const ratio = next / zoom
    const left = (el.scrollLeft + px) * ratio - px
    const top = (el.scrollTop + py) * ratio - py
    setZoom(next)
    requestAnimationFrame(() => el.scrollTo({ left, top }))
  }, [zoom])

  // Ctrl (ou Cmd) + roda do mouse amplia no ponto do cursor; a roda sozinha rola.
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      zoomAround(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - rect.left, e.clientY - rect.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAround])

  // Arrastar com o mouse move o desenho (no toque, a rolagem nativa já faz isso).
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    const el = viewportRef.current!
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
    setDragging(true)
    el.setPointerCapture(e.pointerId)
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    viewportRef.current!.scrollTo({ left: d.left - (e.clientX - d.x), top: d.top - (e.clientY - d.y) })
  }
  function onPointerUp() {
    drag.current = null
    setDragging(false)
  }

  const z = zoom ?? 0.5
  const iconButton = 'w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed'

  return (
    <div className="h-svh flex flex-col bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-4 py-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/" aria-label="Voltar ao aplicativo" className="w-9 h-9 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 shrink-0">
            <ChevronLeft size={20} />
          </Link>
          <span className="hidden sm:block shrink-0"><AgrowareLogo size={32} /></span>
          <div className="min-w-0">
            <h1 className="text-h2 text-gray-900 truncate">Diagrama entidade-relacionamento</h1>
            <p className="text-caption text-gray-500 truncate">Banco de dados do Agroware Mombasa · modelo v2.6 (MySQL)</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1" role="group" aria-label="Zoom">
            <button type="button" className={iconButton} onClick={() => zoomAround(1 / STEP)} disabled={z <= MIN_ZOOM} aria-label="Diminuir">
              <Minus size={16} />
            </button>
            <span className="w-14 text-center text-caption font-data tabular-nums text-gray-700" aria-live="polite" data-testid="der-zoom">
              {Math.round(z * 100)}%
            </span>
            <button type="button" className={iconButton} onClick={() => zoomAround(STEP)} disabled={z >= MAX_ZOOM} aria-label="Ampliar">
              <Plus size={16} />
            </button>
            <button type="button" className={iconButton} onClick={fitWidth} aria-label="Ajustar à largura" title="Ajustar à largura">
              <Maximize2 size={15} />
            </button>
          </div>
          <a href={SVG_URL} target="_blank" rel="noreferrer" aria-label="Abrir SVG em nova aba" className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white text-button text-gray-700 hover:bg-gray-50">
            <ExternalLink size={15} /> <span className="hidden sm:inline">Abrir SVG</span>
          </a>
          <a href={SVG_URL} download={SVG_FILE} aria-label="Baixar SVG" className="h-9 px-3 flex items-center gap-1.5 rounded-lg bg-primary text-white text-button hover:bg-primary-dark">
            <Download size={15} /> <span className="hidden sm:inline">Baixar</span>
          </a>
        </div>
      </header>

      <div
        ref={viewportRef}
        className={`flex-1 min-h-0 overflow-auto select-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        data-testid="der-viewport"
      >
        {zoom !== null && (
          <div className="p-4" style={{ width: NATURAL.width * z + 32 }}>
            <img
              src={SVG_URL}
              alt="Diagrama entidade-relacionamento com todas as tabelas do banco de dados do Agroware Mombasa, seus atributos e relacionamentos"
              width={Math.round(NATURAL.width * z)}
              height={Math.round(NATURAL.height * z)}
              draggable={false}
              className="block bg-white rounded-lg shadow-card max-w-none"
            />
          </div>
        )}
      </div>

      <p className="hidden sm:block bg-white border-t border-gray-200 px-4 py-2 text-caption text-gray-400">
        Arraste para mover · Ctrl + roda do mouse para ampliar no ponto do cursor · no celular, deslize e use os botões de zoom
      </p>
    </div>
  )
}
