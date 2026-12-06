import { createContext } from 'react'

/**
 * Quando true, a tela de histórico é renderizada "embutida" na tela unificada
 * de Históricos (que fornece as abas de tipo). Nesse caso o botão "voltar" é
 * omitido — a navegação entre tipos é feita pelas abas, não pelo voltar.
 */
export const HistoryEmbeddedContext = createContext(false)
