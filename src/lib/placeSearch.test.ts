import { describe, expect, it } from 'vitest'
import { OFFLINE_SEARCH_MESSAGE, createPlaceSearch, nominatimUrl, parseNominatim } from './placeSearch'

const item = (id: number, name: string, lat: string, lon: string) => ({
  place_id: id, display_name: `${name}, Estado Exemplo, Brasil`, name, lat, lon, addresstype: 'town',
})

/** Relógio e rede falsos: registram quando cada requisição saiu. */
function harness(opts: { online?: boolean; status?: number; fail?: boolean } = {}) {
  let t = 0
  const calls: { url: string; at: number }[] = []
  const search = createPlaceSearch({
    now: () => t,
    wait: async (ms) => { t += ms },
    isOnline: () => opts.online ?? true,
    fetch: (async (url: string) => {
      calls.push({ url, at: t })
      if (opts.fail) throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify([item(1, 'Vila Exemplo', '-12.5', '-55.5')]), { status: opts.status ?? 200 })
    }) as unknown as typeof fetch,
  })
  return { search, calls, advance: (ms: number) => { t += ms } }
}

describe('busca por nome (Nominatim)', () => {
  it('monta a consulta com os parâmetros da política de uso', () => {
    const u = new URL(nominatimUrl('Vila Exemplo'))
    expect(u.origin + u.pathname).toBe('https://nominatim.openstreetmap.org/search')
    expect(Object.fromEntries(u.searchParams)).toEqual({
      q: 'Vila Exemplo', format: 'jsonv2', limit: '5', countrycodes: 'br', 'accept-language': 'pt-BR',
    })
  })

  it('converte a resposta e descarta itens sem coordenada', () => {
    const r = parseNominatim([item(1, 'Vila Exemplo', '-12.5', '-55.5'), { display_name: 'Sem ponto' }, null])
    expect(r).toEqual([{ id: '1', label: 'Vila Exemplo, Estado Exemplo, Brasil', name: 'Vila Exemplo', point: { lat: -12.5, lng: -55.5 }, kind: 'town' }])
    expect(parseNominatim({ error: 'x' })).toEqual([])
  })

  it('TU39: no máximo uma requisição por segundo, e a repetida vem do cache', async () => {
    const h = harness()
    const [a, b] = await Promise.all([h.search.search('Vila Exemplo'), h.search.search('Outra Vila')])
    expect(a.ok && b.ok).toBe(true)
    expect(h.calls.map((c) => c.at)).toEqual([0, 1000])
    const again = await h.search.search('  vila exemplo ')
    expect(again).toMatchObject({ ok: true, cached: true })
    expect(h.calls).toHaveLength(2)
  })

  it('depois de mais de 1 s, não espera', async () => {
    const h = harness()
    await h.search.search('Vila Exemplo')
    h.advance(5000)
    await h.search.search('Outra Vila')
    expect(h.calls.map((c) => c.at)).toEqual([0, 5000])
  })

  it('sem conexão, não consulta e explica que a coordenada funciona offline', async () => {
    const h = harness({ online: false })
    expect(await h.search.search('Vila Exemplo')).toEqual({ ok: false, reason: 'offline', message: OFFLINE_SEARCH_MESSAGE })
    expect(h.calls).toHaveLength(0)
  })

  it('falha de rede e erro do serviço viram mensagem, sem entrar no cache', async () => {
    const net = harness({ fail: true })
    expect(await net.search.search('Vila Exemplo')).toMatchObject({ ok: false, reason: 'network' })
    const busy = harness({ status: 429 })
    const r = await busy.search.search('Vila Exemplo')
    expect(r).toMatchObject({ ok: false, reason: 'http' })
    expect(!r.ok && r.message).toMatch(/pausa/)
    await busy.search.search('Vila Exemplo')
    expect(busy.calls).toHaveLength(2)
  })
})
