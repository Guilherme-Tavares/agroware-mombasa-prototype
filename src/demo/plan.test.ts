import { describe, expect, it } from 'vitest'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import type { Bovine, Division, Herd, Point } from '@/types/domain'
import { DEFAULT_DEMO_CONFIG } from '@/demo/config'
import { planDemo, type DemoOp, type DemoSnapshot } from '@/demo/plan'
import { createRng } from '@/demo/prng'
import { troughStatus } from '@/domain/feedTrough'
import { withdrawalEndDate } from '@/domain/withdrawal'

const TODAY = new Date(2026, 11, 11, 15, 30) // 11/12/2026, horário local
const NOW = '2026-12-11T19:30:00.000Z'

const square = (x0: number, y0: number, size: number): Point[] => [
  { x: x0, y: y0 }, { x: x0 + size, y: y0 }, { x: x0 + size, y: y0 + size }, { x: x0, y: y0 + size },
]
const pasture = (id: string, area: number, x0: number): Division => ({
  id, farmId: 'p1', name: `Pasto ${id}`, area, type: 'pasto', status: 'active', polygon: square(x0, 0, 100), active: true,
})

function snapshot(overrides: Partial<DemoSnapshot> = {}): DemoSnapshot {
  return {
    propertyId: 'p1',
    divisions: [pasture('d1', 20, 0), pasture('d2', 20, 100), pasture('d3', 25, 200)],
    forages: [], herds: [], bovines: [], memberships: [], allocations: [], seasons: [],
    medications: [], feeds: [], feedStocks: [], feedTroughs: [], demoRuns: [],
    ...overrides,
  }
}

let counter = 0
const plan = (snap = snapshot(), seed = DEFAULT_DEMO_CONFIG.seed) =>
  planDemo(snap, { ...DEFAULT_DEMO_CONFIG, seed }, TODAY, { now: NOW, newId: () => `id-${++counter}` })

const of = <K extends DemoOp['kind']>(ops: DemoOp[], kind: K) =>
  ops.filter((o): o is Extract<DemoOp, { kind: K }> => o.kind === kind)

/** O que identifica os dados gerados, sem ids nem carimbos de tempo. */
const fingerprint = (ops: DemoOp[]) => JSON.stringify(ops, (key, value) => (
  key === 'id' || key.endsWith('Id') || key === 'createdAt' || key === 'updatedAt' ? undefined : value
))

describe('gerador pseudoaleatório', () => {
  it('a mesma semente repete a sequência; outra semente muda', () => {
    const a = createRng(42), b = createRng(42), c = createRng(43)
    const seqA = Array.from({ length: 5 }, () => a.next())
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(seqA)
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(seqA)
  })

  it('int fica dentro da faixa, com as duas pontas alcançáveis', () => {
    const rng = createRng(7)
    const values = new Set(Array.from({ length: 500 }, () => rng.int(1, 3)))
    expect([...values].sort()).toEqual([1, 2, 3])
  })
})

describe('planDemo: reprodutibilidade e bloqueio', () => {
  it('mesma semente, mesmo estado e mesmo dia geram os mesmos dados', () => {
    expect(fingerprint(plan().ops)).toBe(fingerprint(plan().ops))
  })

  it('outra semente gera dados diferentes', () => {
    expect(fingerprint(plan(snapshot(), 1).ops)).not.toBe(fingerprint(plan(snapshot(), 2).ops))
  })

  it('segunda execução na mesma propriedade é bloqueada, sem operações', () => {
    const p = plan(snapshot({ demoRuns: [{ id: 'r', propertyId: 'p1', seed: 1, referenceDate: '2026-12-10', startedAt: NOW }] }))
    expect(p.blocked).toMatch(/já foi gerada/)
    expect(p.ops).toHaveLength(0)
  })

  it('execução em outra propriedade não bloqueia', () => {
    const p = plan(snapshot({ demoRuns: [{ id: 'r', propertyId: 'p2', seed: 1, referenceDate: '2026-12-10', startedAt: NOW }] }))
    expect(p.blocked).toBeUndefined()
  })

  it('operações em ordem de data, nenhuma depois de hoje (eventos futuros só no agendamento)', () => {
    const { ops } = plan()
    const dates = ops.map((o) => o.date)
    expect(dates).toEqual([...dates].sort())
    expect(dates.every((d) => d <= '2026-12-11')).toBe(true)
    for (const e of of(ops, 'sanitaryEvent')) expect(e.event.scheduledDate > '2026-12-11').toBe(true)
  })

  it('nenhum dado de propriedade real (Sítio Santafé)', () => {
    expect(JSON.stringify(plan().ops)).not.toMatch(/santa\s*f[eé]/i)
  })
})

describe('planDemo: rebanhos, bovinos e histórico', () => {
  const p = plan()
  const herds = of(p.ops, 'herd').map((o) => o.herd)
  const bovines = of(p.ops, 'bovine').map((o) => o.bovine)

  it('completa 5 rebanhos e 120 bovinos numa propriedade vazia com 65 ha de pasto', () => {
    expect(herds).toHaveLength(5)
    expect(herds.filter((h) => h.purpose === 'engorda')).toHaveLength(3)
    expect(herds.filter((h) => h.purpose === 'recria')).toHaveLength(2)
    expect(bovines).toHaveLength(120)
    expect(p.warnings).toEqual([])
  })

  it('bovinos com entrada entre 180 e 260 kg, maioria machos, brincos únicos e sequenciais', () => {
    expect(bovines.every((b) => b.entryWeightKg! >= 180 && b.entryWeightKg! <= 260)).toBe(true)
    expect(bovines.filter((b) => b.sex === 'M').length / bovines.length).toBeGreaterThan(0.7)
    const tags = bovines.map((b) => b.earTag)
    expect(new Set(tags).size).toBe(tags.length)
    expect([...tags].sort()[0]).toBe('0101')
    expect(bovines.every((b) => b.status === 'ativo' && b.herdId === undefined)).toBe(true)
  })

  it('cada bovino entra no rebanho no dia da formação, com pesagem de entrada', () => {
    const memberships = of(p.ops, 'membership')
    expect(memberships).toHaveLength(120)
    const herdById = new Map(herds.map((h) => [h.id, h]))
    for (const m of memberships) expect(m.date).toBe(herdById.get(m.herdId)!.formedAt)
    const entries = of(p.ops, 'weighing').filter((w) => w.weighing.notes === 'Pesagem de entrada')
    expect(entries).toHaveLength(120)
  })

  it('pesagens a cada 30 a 60 dias, maioria visual', () => {
    const weighings = of(p.ops, 'weighing').map((o) => o.weighing)
    const byBovine = new Map<string, string[]>()
    for (const w of weighings) byBovine.set(w.bovineId, [...(byBovine.get(w.bovineId) ?? []), w.date])
    for (const dates of byBovine.values()) {
      for (let i = 1; i < dates.length; i++) {
        const gap = differenceInCalendarDays(parseISO(dates[i]), parseISO(dates[i - 1]))
        expect(gap).toBeGreaterThanOrEqual(15)
        expect(gap).toBeLessThanOrEqual(60)
      }
    }
    const later = weighings.filter((w) => w.notes !== 'Pesagem de entrada')
    expect(later.filter((w) => w.method === 'visual').length).toBeGreaterThan(later.length / 2)
  })

  it('rebanhos de engorda têm pelo menos quatro passagens, com GMD na faixa da estação', () => {
    const passages = of(p.ops, 'passage').map((o) => o.passage)
    const seasons = new Map(of(p.ops, 'season').map((o) => [o.season.id, o.season]))
    for (const h of herds.filter((x) => x.purpose === 'engorda')) {
      expect(passages.filter((x) => x.herdId === h.id).length).toBeGreaterThanOrEqual(4)
    }
    for (const x of passages) {
      const [min, max] = DEFAULT_DEMO_CONFIG.gmdBySeason[seasons.get(x.seasonId)!.type]
      expect(x.gmd).toBeGreaterThanOrEqual(min * 0.8)
      expect(x.gmd).toBeLessThanOrEqual(max * 1.2)
    }
  })

  it('engorda chega perto do peso de abate; recria fica bem abaixo', () => {
    const last = new Map<string, number>()
    for (const w of of(p.ops, 'weighing')) last.set(w.weighing.bovineId, w.weighing.weightKg)
    const avg = (purpose: string) => {
      const herdIds = new Set(herds.filter((h) => h.purpose === purpose).map((h) => h.id))
      const ids = of(p.ops, 'membership').filter((m) => herdIds.has(m.herdId)).map((m) => m.bovineId)
      return ids.reduce((sum, id) => sum + last.get(id)!, 0) / ids.length
    }
    expect(avg('engorda')).toBeGreaterThan(450)
    expect(avg('engorda')).toBeLessThan(600)
    expect(avg('recria')).toBeLessThan(400)
  })

  it('temporadas alternam águas e seca e cobrem o histórico', () => {
    const seasons = of(p.ops, 'season').map((o) => o.season)
    expect(seasons.length).toBeGreaterThanOrEqual(4)
    expect(seasons.every((s) => (s.type === 'aguas' ? s.startDate.endsWith('-10-01') : s.startDate.endsWith('-05-01')))).toBe(true)
  })

  it('lotações: rotação entre pastos, sem repetir o pasto atual', () => {
    const allocations = of(p.ops, 'allocation').map((o) => o.allocation)
    for (const h of herds) {
      const seq = allocations.filter((a) => a.herdId === h.id).map((a) => a.divisionId)
      expect(seq.length).toBeGreaterThan(1)
      for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1])
    }
  })
})

describe('planDemo: sanidade e alimentação', () => {
  const p = plan()
  const medications = of(p.ops, 'medication').map((o) => o.medication)

  it('catálogo de medicamentos por princípio ativo, com carência', () => {
    expect(medications.length).toBeGreaterThanOrEqual(5)
    expect(medications.length).toBeLessThanOrEqual(8)
    expect(medications.filter((m) => m.withdrawalDays).length).toBeGreaterThanOrEqual(5)
  })

  it('há bovinos de engorda em carência no dia da demonstração', () => {
    const days = new Map(medications.map((m) => [m.id, m.withdrawalDays]))
    const inWithdrawal = of(p.ops, 'application').filter((a) => {
      const end = withdrawalEndDate(a.application.appliedAt, days.get(a.application.medicationId))
      return end !== undefined && '2026-12-11' < end
    })
    expect(inWithdrawal.length).toBeGreaterThanOrEqual(1)
  })

  it('cada medicamento é comprado antes de ser usado, e um termina abaixo do mínimo', () => {
    const stock = new Map<string, number>()
    const minimum = new Map<string, number>()
    for (const op of p.ops) {
      if (op.kind === 'medicationStock') {
        stock.set(op.entry.medicationId, (stock.get(op.entry.medicationId) ?? 0) + op.entry.quantity)
        minimum.set(op.entry.medicationId, op.entry.minimumStock)
      }
      if (op.kind === 'application') {
        const left = (stock.get(op.application.medicationId) ?? 0) - op.application.dose
        expect(left).toBeGreaterThanOrEqual(-1e-9)
        stock.set(op.application.medicationId, left)
      }
    }
    expect([...stock].some(([id, q]) => q <= minimum.get(id)!)).toBe(true)
  })

  it('três eventos sanitários futuros pendentes', () => {
    const events = of(p.ops, 'sanitaryEvent').map((o) => o.event)
    expect(events).toHaveLength(3)
    expect(events.every((e) => e.status === 'pendente')).toBe(true)
  })

  it('um cocho por pasto, dentro da divisão e fora do centro (onde fica o rebanho)', () => {
    const troughs = of(p.ops, 'trough').map((o) => o.trough)
    expect(troughs).toHaveLength(3)
    for (const t of troughs) {
      const x0 = { d1: 0, d2: 100, d3: 200 }[t.divisionId as 'd1' | 'd2' | 'd3']
      expect(t.position.x).toBeGreaterThan(x0)
      expect(t.position.x).toBeLessThan(x0 + 100)
      expect(Math.hypot(t.position.x - (x0 + 50), t.position.y - 50)).toBeGreaterThan(15)
    }
  })

  it('abastecimentos semanais nos últimos 120 dias e um cocho crítico hoje', () => {
    const troughs = of(p.ops, 'trough').map((o) => o.trough)
    const refills = of(p.ops, 'refill').map((o) => o.input)
    const levels = troughs.map((t) => {
      const mine = refills.filter((r) => r.troughId === t.id)
      expect(mine.length).toBeGreaterThanOrEqual(12)
      const last = mine.at(-1)!
      return troughStatus({ currentAmount: last.totalKg, capacity: t.capacity, consumptionRate: t.consumptionRate, lastRefillDate: last.date }, TODAY).level
    })
    expect(levels).toContain('alert')
  })

  it('o alimento é comprado antes de cada abastecimento que o consome', () => {
    const stock = new Map<string, number>()
    const state = new Map<string, { amount: number; date: string; rate: number }>()
    const troughs = new Map(of(p.ops, 'trough').map((o) => [o.trough.id, o.trough]))
    for (const op of p.ops) {
      if (op.kind === 'feedStock') stock.set(op.entry.feedId, (stock.get(op.entry.feedId) ?? 0) + op.entry.quantity)
      if (op.kind === 'refill') {
        const t = troughs.get(op.input.troughId)!
        const s = state.get(t.id)
        const remaining = s ? Math.max(0, s.amount - s.rate * differenceInCalendarDays(parseISO(op.date), parseISO(s.date))) : 0
        const added = Math.max(0, op.input.totalKg - remaining)
        const left = (stock.get(op.input.feedId) ?? 0) - added
        expect(left).toBeGreaterThanOrEqual(-1e-6)
        stock.set(op.input.feedId, left)
        state.set(t.id, { amount: op.input.totalKg, date: op.date, rate: t.consumptionRate })
      }
    }
  })
})

describe('planDemo: reaproveita o que já foi cadastrado', () => {
  const herd: Herd = { id: 'h-live', farmId: 'p1', name: 'Engorda A', purpose: 'engorda', formedAt: '2026-12-11', active: true }
  const live = (n: number): Bovine => ({
    id: `b-live-${n}`, propertyId: 'p1', herdId: 'h-live', name: `Boi 10${n}`, earTag: `010${n}`, sex: 'M',
    breed: 'Nelore', birthDate: '2025-01-01', currentWeight: 300, lastWeighDate: '2026-12-11', origin: 'comprado',
    status: 'ativo', active: true, createdAt: '2026-12-11T12:00:00.000Z',
  })
  const p = plan(snapshot({ herds: [herd], bovines: [live(1), live(2), live(3)] }))

  it('completa até a meta, sem repetir nome de rebanho nem brinco', () => {
    const herds = of(p.ops, 'herd').map((o) => o.herd)
    expect(herds).toHaveLength(4)
    expect(herds.map((h) => h.name)).not.toContain('Engorda A')
    const bovines = of(p.ops, 'bovine').map((o) => o.bovine)
    expect(bovines).toHaveLength(117)
    expect(bovines.map((b) => b.earTag)).not.toContain('0101')
    expect(bovines.map((b) => b.earTag!).sort()[0]).toBe('0104')
    const names = [...bovines.map((b) => b.name), 'Boi 101', 'Boi 102', 'Boi 103']
    expect(new Set(names).size).toBe(names.length)
  })

  it('dá pertencimento aos bovinos cadastrados sem ele e lota o rebanho existente', () => {
    const memberships = of(p.ops, 'membership').filter((m) => m.herdId === 'h-live')
    expect(memberships.map((m) => m.bovineId).sort()).toEqual(['b-live-1', 'b-live-2', 'b-live-3'])
    expect(of(p.ops, 'allocation').some((a) => a.allocation.herdId === 'h-live' && a.allocation.headCount === 3)).toBe(true)
  })
})

describe('planDemo: propriedade sem pastos ou pequena', () => {
  it('sem pastos: sem lotações nem cochos, com aviso', () => {
    const p = plan(snapshot({ divisions: [] }))
    expect(p.counts.allocation).toBe(0)
    expect(p.counts.trough).toBe(0)
    expect(p.counts.refill).toBe(0)
    expect(p.counts.bovine).toBe(120)
    expect(p.warnings.join(' ')).toMatch(/pastos demarcados/)
  })

  it('pastos pequenos limitam as cabeças pela capacidade de suporte, com aviso', () => {
    const p = plan(snapshot({ divisions: [pasture('d1', 10, 0)] }))
    // 10 ha × 2 UA/ha × 450 kg ÷ 420 kg ≈ 21 cabeças
    expect(p.counts.bovine).toBe(21)
    expect(p.counts.herd).toBe(2)
    expect(p.warnings.join(' ')).toMatch(/comportam cerca de 21 cabeças/)
  })
})

describe('planDemo: passagens não dependem do mês da execução', () => {
  it.each([
    ['fim de abril (águas quase concluída)', new Date(2027, 3, 29)],
    ['início de outubro (seca recém-concluída)', new Date(2027, 9, 2)],
    ['meio de julho', new Date(2027, 6, 15)],
  ])('%s: cada rebanho de engorda tem 4 ou mais passagens', (_, today) => {
    const p = planDemo(snapshot(), DEFAULT_DEMO_CONFIG, today, { now: NOW })
    const herds = of(p.ops, 'herd').map((o) => o.herd).filter((h) => h.purpose === 'engorda')
    const passages = of(p.ops, 'passage').map((o) => o.passage)
    expect(herds).toHaveLength(3)
    for (const h of herds) expect(passages.filter((x) => x.herdId === h.id).length).toBeGreaterThanOrEqual(4)
  })
})
