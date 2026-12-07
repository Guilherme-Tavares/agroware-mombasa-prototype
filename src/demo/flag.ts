// Ferramentas de demonstração só aparecem com `?demo=1` na URL. O sinal fica na
// sessão do navegador para sobreviver à navegação interna (que descarta a query);
// `?demo=0` desliga.

const KEY = 'agroware:demo'

export function captureDemoFlag(search: string = window.location.search): void {
  const value = new URLSearchParams(search).get('demo')
  try {
    if (value === '1') sessionStorage.setItem(KEY, '1')
    else if (value === '0') sessionStorage.removeItem(KEY)
  } catch {
    // Sem sessionStorage (navegação privada restrita): o sinal vale só nesta página.
  }
}

export function isDemoEnabled(): boolean {
  try {
    if (sessionStorage.getItem(KEY) === '1') return true
  } catch {
    // segue para a URL
  }
  return new URLSearchParams(window.location.search).get('demo') === '1'
}
