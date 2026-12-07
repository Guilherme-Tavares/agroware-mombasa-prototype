import { describe, expect, it } from 'vitest'
import type { Season } from '@/types/domain'
import {
  FALLBACK_GMD,
  averageGMDByHeads,
  buildMonthClimate,
  buildProjection,
  getGMDStatus,
  gmdFromWeighings,
  passageGMD,
  suggestHerdGMD,
} from '@/domain/gmd'

const season = (type: Season['type'], startDate: string, endDate: string): Season => ({
  id: `${type}-${startDate}`, name: type, type, startDate, endDate,
  active: true, createdAt: '', updatedAt: '',
})

describe('passageGMD (GMD de passagem por temporada)', () => {
  it('TU01: 250 kg → 310 kg em 100 dias dá 0,600 kg/dia', () => {
    expect(passageGMD(250, 310, 100)).toBe(0.6)
  })

  it('TU02: dias = 0 devolve null, nunca Infinity', () => {
    const gmd = passageGMD(250, 310, 0)
    expect(gmd).toBeNull()
    expect(gmd).not.toBe(Infinity)
  })

  it('dias negativos ou não numéricos também devolvem null', () => {
    expect(passageGMD(250, 310, -5)).toBeNull()
    expect(passageGMD(250, 310, Number.NaN)).toBeNull()
  })

  it('perda de peso na seca dá GMD negativo', () => {
    expect(passageGMD(300, 290, 40)).toBe(-0.25)
  })

  it('arredonda em três casas', () => {
    expect(passageGMD(250, 310, 90)).toBe(0.667)
  })
})

describe('averageGMDByHeads (GMD médio ponderado por cabeças)', () => {
  it('TU03: (0,500; 10 cab.) e (0,800; 30 cab.) dão 0,725 kg/dia', () => {
    expect(averageGMDByHeads([{ gmd: 0.5, headCount: 10 }, { gmd: 0.8, headCount: 30 }])).toBe(0.725)
  })

  it('passagem sem número de cabeças pesa 1', () => {
    expect(averageGMDByHeads([{ gmd: 0.5 }, { gmd: 0.8, headCount: 2 }])).toBe(0.7)
  })

  it('lista vazia dá 0', () => {
    expect(averageGMDByHeads([])).toBe(0)
  })
})

describe('gmdFromWeighings (GMD individual pelas pesagens)', () => {
  it('usa a primeira e a última pesagem, mesmo fora de ordem', () => {
    const gmd = gmdFromWeighings([
      { date: '2026-03-01', weightKg: 330 },
      { date: '2026-01-01', weightKg: 300 },
      { date: '2026-02-01', weightKg: 310 },
    ])
    expect(gmd).toBe(0.508) // 30 kg em 59 dias
  })

  it('menos de duas pesagens dá null', () => {
    expect(gmdFromWeighings([])).toBeNull()
    expect(gmdFromWeighings([{ date: '2026-01-01', weightKg: 300 }])).toBeNull()
  })

  it('duas pesagens na mesma data dão null', () => {
    expect(gmdFromWeighings([
      { date: '2026-01-01', weightKg: 300 },
      { date: '2026-01-01', weightKg: 305 },
    ])).toBeNull()
  })
})

describe('getGMDStatus e suggestHerdGMD', () => {
  it('faixas: ≥ 0,8 ok; ≥ 0,6 atenção; abaixo, alerta', () => {
    expect(getGMDStatus(0.8)).toBe('ok')
    expect(getGMDStatus(0.6)).toBe('warning')
    expect(getGMDStatus(0.599)).toBe('alert')
  })

  it('sugere a média das passagens positivas', () => {
    expect(suggestHerdGMD([0.4, 0.8, -0.2], 'engorda')).toBeCloseTo(0.6, 10)
  })

  it('sem histórico, usa o valor de referência da fase', () => {
    expect(suggestHerdGMD([], 'recria')).toBe(FALLBACK_GMD.recria)
  })
})

describe('projeção de peso', () => {
  it('buildMonthClimate atravessa a virada do ano e preenche lacunas com transição', () => {
    const climate = buildMonthClimate([
      season('aguas', '2026-10-01', '2027-03-31'),
      season('seca', '2026-05-01', '2026-08-31'),
    ])
    expect(climate[10]).toBe('aguas')
    expect(climate[1]).toBe('aguas')
    expect(climate[3]).toBe('aguas')
    expect(climate[6]).toBe('seca')
    expect(climate[4]).toBe('transicao')
    expect(climate[9]).toBe('transicao')
  })

  it('buildProjection preserva o GMD médio informado, mesmo com estações diferentes', () => {
    const climate = buildMonthClimate([season('aguas', '2026-01-01', '2026-02-28')])
    const result = buildProjection({
      startDate: new Date(2026, 0, 15), days: 90, headCount: 10, initialTotalWeight: 3000,
      gmdPerHead: 0.7, monthClimate: climate, feedPct: 0,
    }, 30)
    expect(result.totalGain).toBeCloseTo(10 * 0.7 * 90, 6)
    expect(result.finalTotalWeight).toBeCloseTo(3000 + 630, 6)
    expect(result.points[0].day).toBe(0)
    expect(result.points.at(-1)?.day).toBe(90)
    expect(result.runs.map((r) => r.season)).toEqual(['aguas', 'transicao'])
  })
})
