import { formatDate } from '@/utils/format'

// Vínculos com período (lotação: rebanho em divisão; pertencimento: bovino em
// rebanho). Os vínculos de um mesmo dono (o rebanho, o bovino) formam uma
// sequência: abrir um novo encerra o anterior na data de início do novo.
//
// Aberto = sem data de fim. `active` é só a exclusão lógica: um vínculo
// encerrado continua ativo, com a data de fim preenchida.
//
// Regra para desfazer (Etapa 4): remover um vínculo é tratá-lo como se não
// tivesse existido. O vínculo anterior que ele encerrou (fim igual ao início do
// removido) volta a valer pelo período do removido: herda a data de fim dele, e
// reabre se o removido estava aberto. Um anterior encerrado por outro motivo
// (retirada do rebanho, venda) continua como está.

export interface IntervalRecord {
  id: string
  startDate: string
  endDate?: string
  active?: boolean
  createdAt?: string
}

/** Mudança a aplicar num vínculo; `endDate: null` reabre. */
export interface IntervalPatch {
  id: string
  startDate?: string
  endDate?: string | null
}

export function isOpenInterval(r: Pick<IntervalRecord, 'endDate' | 'active'>): boolean {
  return r.active !== false && !r.endDate
}

/** O vínculo aberto entre os de um dono, se houver. */
export function openInterval<T extends IntervalRecord>(records: T[]): T | undefined {
  return records.find(isOpenInterval)
}

function byStart(a: IntervalRecord, b: IntervalRecord): number {
  return a.startDate.localeCompare(b.startDate) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
}

/** O vínculo encerrado por `record`: o mais recente cujo fim é o início dele. */
function closedBy<T extends IntervalRecord>(siblings: T[], record: IntervalRecord): T | undefined {
  return siblings
    .filter((s) => s.id !== record.id && s.active !== false && s.endDate === record.startDate && s.startDate <= record.startDate)
    .sort(byStart)
    .at(-1)
}

/** O vínculo que encerrou `record`: o que começa na data de fim dele. */
function closerOf<T extends IntervalRecord>(siblings: T[], record: IntervalRecord): T | undefined {
  if (!record.endDate) return undefined
  return siblings
    .filter((s) => s.id !== record.id && s.active !== false && s.startDate === record.endDate)
    .sort(byStart)[0]
}

/**
 * Efeitos de remover `removed` sobre os demais vínculos do mesmo dono
 * (`siblings` pode incluir o próprio removido). Não inclui a marcação do
 * removido, que o store faz.
 */
export function removeIntervalEffects<T extends IntervalRecord>(siblings: T[], removed: T): IntervalPatch[] {
  const previous = closedBy(siblings, removed)
  if (!previous) return []
  return [{ id: previous.id, endDate: removed.endDate ?? null }]
}

export interface IntervalEdit {
  startDate: string
  /** Vazio ou null deixa o vínculo aberto. */
  endDate?: string | null
}

export interface IntervalEditResult {
  errors: string[]
  /** Mudanças no próprio vínculo e nos vizinhos ligados a ele. */
  patches: IntervalPatch[]
}

/**
 * Efeitos de mudar as datas de `original`. O vizinho ligado acompanha: o
 * anterior que ele encerrou passa a terminar no novo início; o seguinte que o
 * encerrou passa a começar no novo fim. Recusa períodos que se sobreponham a
 * outro vínculo do mesmo dono.
 */
export function editIntervalEffects<T extends IntervalRecord>(
  siblings: T[], original: T, next: IntervalEdit,
): IntervalEditResult {
  const errors: string[] = []
  const start = next.startDate
  const end = next.endDate || null
  if (!start) errors.push('Informe a data de início.')
  if (start && end && end < start) errors.push('A data de fim não pode ser anterior à de início.')
  if (errors.length > 0) return { errors, patches: [] }

  const others = siblings.filter((s) => s.id !== original.id && s.active !== false)
  const previous = closedBy(others, original)
  const following = closerOf(others, original)
  const patches: IntervalPatch[] = [{ id: original.id, startDate: start, endDate: end }]

  if (previous && start !== original.startDate) {
    if (start < previous.startDate) {
      errors.push(`O início não pode ser anterior ao do vínculo anterior (${formatDate(previous.startDate)}).`)
    } else {
      patches.push({ id: previous.id, endDate: start })
    }
  }
  if (following && end !== (original.endDate ?? null)) {
    if (!end) {
      errors.push('Este vínculo foi encerrado por outro; não pode ficar aberto.')
    } else if (following.endDate && end > following.endDate) {
      errors.push(`O fim não pode passar do fim do vínculo seguinte (${formatDate(following.endDate)}).`)
    } else {
      patches.push({ id: following.id, startDate: end })
    }
  }
  if (errors.length > 0) return { errors, patches: [] }

  // Sobreposição com os demais, já com os vizinhos ajustados.
  const patched = new Map(patches.map((p) => [p.id, p]))
  for (const s of others) {
    const p = patched.get(s.id)
    const sStart = p?.startDate ?? s.startDate
    const sEnd = p && p.endDate !== undefined ? p.endDate : s.endDate ?? null
    const overlaps = (end === null || sStart < end) && (sEnd === null || start < sEnd)
    if (overlaps) {
      errors.push(
        `O período se sobrepõe a outro vínculo (${formatDate(sStart)}${sEnd ? ` a ${formatDate(sEnd)}` : ', em aberto'}).`,
      )
      break
    }
  }
  return errors.length > 0 ? { errors, patches: [] } : { errors, patches }
}

/** Aplica as mudanças a uma lista de vínculos. */
export function applyIntervalPatches<T extends IntervalRecord>(records: T[], patches: IntervalPatch[], now: string): T[] {
  if (patches.length === 0) return records
  const byId = new Map(patches.map((p) => [p.id, p]))
  return records.map((r) => {
    const p = byId.get(r.id)
    if (!p) return r
    const out = { ...r, updatedAt: now } as T & { updatedAt: string }
    if (p.startDate !== undefined) out.startDate = p.startDate
    if (p.endDate !== undefined) out.endDate = p.endDate ?? undefined
    return out
  })
}
