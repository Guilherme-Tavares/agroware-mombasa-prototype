import type { AdministrationRoute, ExpenseGroup, FeedType, HerdPurpose, MedicationType, PaymentMethod, PersonType, SeasonType, TroughMaterial } from '@/types/domain'

// Parâmetros da rotina de demonstração (Etapa 7a). Todos os dados gerados são
// fictícios; nada aqui reproduz uma propriedade real. Faixas são [mínimo, máximo].

type Range = readonly [number, number]

export interface DemoMedicationSpec {
  key: string
  /** nome_comercial genérico (sem marca), como orienta o escopo. */
  commercialName: string
  activeIngredient: string
  type: MedicationType
  route: AdministrationRoute
  withdrawalDays: number
  /** Dose em ml: fixa por animal ou proporcional ao peso (ml por kg). */
  dose: { mlPerKg: number } | { fixedMl: number }
  minimumStockMl: number
}

export interface DemoFeedSpec {
  key: string
  name: string
  type: FeedType
  proteinPercentage?: number
  capacityKg: readonly number[]
  consumptionKgPerDay: Range
  minimumStockKg: number
}

export interface DemoClientSpec {
  key: string
  /** Nome inventado e claramente fictício; sem documento. */
  name: string
  personType: PersonType
}

export interface DemoExpenseCategorySpec {
  key: string
  name: string
  group: ExpenseGroup
}

/** Despesa recorrente: a cada `everyMonths` meses, no dia `day` (ou só no mês `month`). */
export interface DemoRecurringExpense {
  category: string
  description: string
  amount: Range
  day: number
  everyMonths?: number
  month?: number
}

/** Vendas (Etapa 7b): lotes de engorda no peso de abate, nos últimos meses. */
export interface DemoSalesConfig {
  count: Range
  headsPerSale: Range
  /** Faixa de peso dos bovinos vendidos (kg). */
  weightKg: Range
  pricePerArroba: Range
  /** Janela das vendas, em dias antes do dia da execução. */
  daysBack: Range
  /** Vendas que vão para frigorífico (o resto, para pecuaristas). */
  slaughterhouseClients: string[]
  otherClients: string[]
  paymentMethods: readonly PaymentMethod[]
  /** Prazo da venda a prazo, em dias. */
  termDays: Range
  /** Cabeças do rascunho de hoje. */
  draftHeads: Range
}

export interface DemoFinanceConfig {
  clients: DemoClientSpec[]
  categories: DemoExpenseCategorySpec[]
  recurring: DemoRecurringExpense[]
  /** Saldo do primeiro caixa e saldo mínimo; abaixo dele, o planejamento lança um aporte do proprietário. */
  initialCashBalance: number
  minCashBalance: number
  contributionStep: number
  /** Preço de compra dos insumos, para as despesas de cada entrada de estoque. */
  medicationPricePerMl: Record<string, number>
  feedPricePerKg: Record<string, number>
  medicationCategory: string
  feedCategory: string
  /** Meses fechados com pequena diferença na conferência (R$). */
  closingDifferences: readonly number[]
  /** Lançamento manual pendente, vencendo depois de hoje. */
  pendingManual: { description: string; amount: Range; dueInDays: Range }
}

export interface DemoDeathConfig {
  count: number
  causes: readonly string[]
}

export interface DemoCampaign {
  month: number
  day: number
  medications: string[]
  reason: string
}

export interface DemoConfig {
  seed: number
  /** Janela de histórico, em meses antes do dia da execução. */
  monthsBack: number
  /** Total de rebanhos e de bovinos ativos a alcançar (contando os já cadastrados). */
  targetHerds: number
  targetBovines: number
  minHeadsPerHerd: number
  /** Lotação média máxima aceita no planejamento, em fração da capacidade de suporte. */
  maxOccupancy: number
  /** Peso médio usado para estimar quantas cabeças cabem nos pastos. */
  referenceWeightKg: number
  /** Idade do rebanho (dias desde a formação) por finalidade; a engorda só usa sem temporadas suficientes. */
  herdAgeDays: Record<'engorda' | 'recria', Range>
  /** Quantas temporadas concluídas cada rebanho de engorda atravessa (passagens no detalhe do rebanho). */
  engordaCompletedSeasons: number
  /** A engorda entra estes dias antes do fim da temporada mais antiga que atravessa. */
  engordaEntryBeforeSeasonEndDays: Range
  targetExitWeightKg: Record<HerdPurpose, number>
  targetGmdKg: Record<HerdPurpose, number>
  entryWeightKg: Range
  maleShare: number
  breeds: readonly (readonly [string, number])[]
  coatColors: Record<string, readonly string[]>
  provenances: readonly string[]
  /** Parte dos bovinos com valor de aquisição, e preço por kg vivo. */
  acquisitionShare: number
  pricePerKg: Range
  firstEarTag: number
  /** GMD-base do rebanho por estação (kg/dia), antes da variação individual. */
  gmdBySeason: Record<SeasonType, Range>
  /** Desvio-padrão do fator individual de ganho (1 = média do rebanho). */
  individualGmdSd: number
  weighingIntervalDays: Range
  scaleShare: number
  minPassageDays: number
  rotationDays: Range
  medications: DemoMedicationSpec[]
  campaigns: DemoCampaign[]
  /** Medicamento da vermifugação de entrada (um dia depois da formação do rebanho). */
  entryTreatment: string
  /** Medicamento e motivos dos tratamentos individuais. */
  individualTreatment: { medication: string; reasons: readonly string[]; past: number; recent: number }
  /** Medicamento que termina abaixo do estoque mínimo (para o alerta aparecer). */
  lowStockMedication: string
  upcomingEvents: { type: string; medication?: string; inDays: Range }[]
  feeds: DemoFeedSpec[]
  /** Alimento de cada cocho novo, em ciclo. */
  troughFeedCycle: string[]
  maxTroughs: number
  troughMaterials: readonly TroughMaterial[]
  refillHistoryDays: number
  refillIntervalDays: Range
  sales: DemoSalesConfig
  deaths: DemoDeathConfig
  finance: DemoFinanceConfig
}

export const DEFAULT_DEMO_CONFIG: DemoConfig = {
  seed: 20261211,
  monthsBack: 24,
  targetHerds: 5,
  targetBovines: 120,
  minHeadsPerHerd: 8,
  maxOccupancy: 1,
  referenceWeightKg: 420,
  herdAgeDays: { engorda: [620, 700], recria: [120, 300] },
  engordaCompletedSeasons: 4,
  engordaEntryBeforeSeasonEndDays: [35, 80],
  targetExitWeightKg: { engorda: 520, recria: 380, misto: 450 },
  targetGmdKg: { engorda: 0.65, recria: 0.55, misto: 0.6 },
  entryWeightKg: [180, 260],
  maleShare: 0.85,
  breeds: [['Nelore', 60], ['Anelorado', 20], ['Cruzado Nelore × Angus', 12], ['Tabapuã', 8]],
  coatColors: {
    'Nelore': ['Branca'],
    'Anelorado': ['Branca', 'Cinza', 'Vermelha'],
    'Cruzado Nelore × Angus': ['Preta', 'Vermelha'],
    'Tabapuã': ['Branca'],
  },
  provenances: ['Leilão regional', 'Compra direta de produtor vizinho', 'Recria de terceiros'],
  acquisitionShare: 0.6,
  pricePerKg: [12, 15],
  firstEarTag: 101,
  gmdBySeason: { aguas: [0.55, 0.85], seca: [0.15, 0.45], transicao: [0.4, 0.6] },
  individualGmdSd: 0.08,
  weighingIntervalDays: [30, 60],
  scaleShare: 0.25,
  minPassageDays: 30,
  rotationDays: [28, 56],
  medications: [
    { key: 'ivermectina', commercialName: 'Ivermectina 1%', activeIngredient: 'Ivermectina', type: 'antiparasitario', route: 'subcutanea', withdrawalDays: 35, dose: { mlPerKg: 1 / 50 }, minimumStockMl: 500 },
    { key: 'doramectina', commercialName: 'Doramectina 1%', activeIngredient: 'Doramectina', type: 'antiparasitario', route: 'subcutanea', withdrawalDays: 35, dose: { mlPerKg: 1 / 50 }, minimumStockMl: 500 },
    { key: 'albendazol', commercialName: 'Albendazol 10%', activeIngredient: 'Albendazol', type: 'antiparasitario', route: 'oral', withdrawalDays: 28, dose: { mlPerKg: 0.075 }, minimumStockMl: 500 },
    { key: 'oxitetraciclina', commercialName: 'Oxitetraciclina LA 20%', activeIngredient: 'Oxitetraciclina', type: 'antibiotico', route: 'intramuscular', withdrawalDays: 28, dose: { mlPerKg: 1 / 10 }, minimumStockMl: 100 },
    { key: 'clostridioses', commercialName: 'Vacina polivalente contra clostridioses', activeIngredient: 'Toxoides de clostrídios', type: 'vacina', route: 'subcutanea', withdrawalDays: 21, dose: { fixedMl: 5 }, minimumStockMl: 250 },
    { key: 'ade', commercialName: 'Complexo vitamínico ADE', activeIngredient: 'Vitaminas A, D e E', type: 'vitamina', route: 'intramuscular', withdrawalDays: 0, dose: { fixedMl: 5 }, minimumStockMl: 250 },
  ],
  // Fim das águas e início das águas. As carências dessas campanhas terminam
  // antes de dezembro; quem está em carência no dia da demonstração são os
  // poucos animais com tratamento individual recente.
  campaigns: [
    { month: 4, day: 20, medications: ['ivermectina', 'clostridioses'], reason: 'Campanha de abril: vermifugação e vacinação' },
    { month: 10, day: 15, medications: ['doramectina', 'ade'], reason: 'Campanha de outubro: vermifugação e vitaminas' },
  ],
  entryTreatment: 'albendazol',
  individualTreatment: {
    medication: 'oxitetraciclina',
    reasons: ['Tratamento de pododermatite', 'Tratamento de tristeza parasitária', 'Tratamento de ceratoconjuntivite'],
    past: 8,
    recent: 4,
  },
  lowStockMedication: 'albendazol',
  upcomingEvents: [
    { type: 'Vermifugação', medication: 'ivermectina', inDays: [5, 12] },
    { type: 'Vacinação contra clostridioses', medication: 'clostridioses', inDays: [30, 45] },
    { type: 'Revisão sanitária do rebanho', inDays: [60, 75] },
  ],
  feeds: [
    { key: 'racao', name: 'Ração de produção própria', type: 'racao', proteinPercentage: 16, capacityKg: [400, 500, 600], consumptionKgPerDay: [45, 70], minimumStockKg: 300 },
    { key: 'sal', name: 'Sal mineral', type: 'sal_mineral', capacityKg: [100, 150], consumptionKgPerDay: [3, 6], minimumStockKg: 50 },
    { key: 'nucleo', name: 'Núcleo mineral', type: 'suplemento', capacityKg: [100, 150], consumptionKgPerDay: [4, 8], minimumStockKg: 50 },
    { key: 'quirera', name: 'Quirera de milho', type: 'outro', capacityKg: [300, 400], consumptionKgPerDay: [30, 45], minimumStockKg: 200 },
  ],
  troughFeedCycle: ['racao', 'sal', 'nucleo', 'quirera'],
  maxTroughs: 6,
  troughMaterials: ['concreto', 'madeira', 'plastico', 'metal'],
  refillHistoryDays: 120,
  refillIntervalDays: [6, 8],
  sales: {
    count: [4, 5],
    headsPerSale: [5, 8],
    weightKg: [480, 550],
    pricePerArroba: [300, 330],
    daysBack: [12, 170],
    slaughterhouseClients: ['frigorifico_a', 'frigorifico_b', 'casa_carnes'],
    otherClients: ['fulano', 'beltrano'],
    paymentMethods: ['pix', 'transferencia', 'boleto'],
    termDays: [20, 30],
    draftHeads: [4, 6],
  },
  deaths: {
    count: 2,
    causes: ['Tristeza parasitária', 'Picada de cobra', 'Acidente no curral'],
  },
  finance: {
    // Nomes inventados e claramente fictícios, sem CPF nem CNPJ.
    clients: [
      { key: 'frigorifico_a', name: 'Frigorífico Exemplo Ltda.', personType: 'juridica' },
      { key: 'frigorifico_b', name: 'Frigorífico Modelo do Norte', personType: 'juridica' },
      { key: 'casa_carnes', name: 'Casa de Carnes Demonstração', personType: 'juridica' },
      { key: 'fulano', name: 'Fulano de Tal', personType: 'fisica' },
      { key: 'beltrano', name: 'Beltrano Exemplo', personType: 'fisica' },
      { key: 'sicrano', name: 'Sicrano Modelo', personType: 'fisica' },
    ],
    categories: [
      { key: 'alimentacao', name: 'Alimentação e suplementos', group: 'insumo_alimenticio' },
      { key: 'sanidade', name: 'Medicamentos e vacinas', group: 'insumo_sanitario' },
      { key: 'mao_obra', name: 'Mão de obra', group: 'servico' },
      { key: 'veterinario', name: 'Assistência veterinária', group: 'servico' },
      { key: 'manutencao', name: 'Cercas e manutenção', group: 'infraestrutura' },
      { key: 'energia', name: 'Energia elétrica', group: 'infraestrutura' },
      { key: 'combustivel', name: 'Combustível', group: 'outro' },
      { key: 'impostos', name: 'Impostos e taxas', group: 'outro' },
    ],
    recurring: [
      { category: 'mao_obra', description: 'Salário do vaqueiro', amount: [2300, 2500], day: 5 },
      { category: 'energia', description: 'Conta de energia elétrica', amount: [280, 520], day: 12 },
      { category: 'combustivel', description: 'Diesel e gasolina', amount: [450, 900], day: 18 },
      { category: 'manutencao', description: 'Manutenção de cercas e cochos', amount: [600, 2200], day: 22, everyMonths: 3 },
      { category: 'veterinario', description: 'Visita técnica do veterinário', amount: [400, 800], day: 8, everyMonths: 4 },
      { category: 'impostos', description: 'ITR do exercício', amount: [300, 600], day: 25, month: 9 },
    ],
    initialCashBalance: 25000,
    minCashBalance: 5000,
    contributionStep: 5000,
    medicationPricePerMl: { ivermectina: 0.18, doramectina: 0.34, albendazol: 0.08, oxitetraciclina: 0.3, clostridioses: 0.6, ade: 0.24 },
    feedPricePerKg: { racao: 1.4, sal: 3.2, nucleo: 4.5, quirera: 1.3 },
    medicationCategory: 'sanidade',
    feedCategory: 'alimentacao',
    closingDifferences: [-35, 20, -12],
    pendingManual: { description: 'Arrendamento de pasto (parcela)', amount: [1800, 2400], dueInDays: [8, 15] },
  },
}
