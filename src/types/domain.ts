// ──────────────────────────────────────────────────────────────────────────────
// Modelo de domínio — Agroware Mombasa
//
// Espelha a seção 8 do escopo consolidado v2.6 e o modelo físico
// (reference/mombasa_ddl.sql, 37 tabelas). Convenção: nomes de entidade e campo
// em inglês; valores de enum em português, idênticos ao DDL. Campos
// transversais de auditoria (createdAt, updatedAt, active) e FKs por
// propriedade são opcionais no tipo; os cadastros os preenchem. Atributos
// novos da v2.6 são opcionais, salvo os `NOT NULL` do DDL.
//
// `active` é só exclusão lógica. O ciclo de vida do bovino fica em `status`.
// `Forage` é o catálogo global de espécies (tabela `especie_forrageira`); a
// tabela `forragem` (plantio por divisão) é `ForagePlanting`.
// ──────────────────────────────────────────────────────────────────────────────

// ─── Geometria ──────────────────────────────────────────────────────────────

/** Coordenada relativa no viewBox ilustrado (offline). */
export interface Point {
  x: number
  y: number
}

/** Coordenada geográfica real (online), para o mapa Leaflet. */
export interface GeoPoint {
  lat: number
  lng: number
}

// ─── Enums padronizados (§8.1 do escopo) ──────────────────────────────────────

export type AccessLevel = 'produtor' | 'colaborador' | 'visitante'
export type InvitationStatus = 'pendente' | 'aceito' | 'recusado' | 'cancelado'
export type DivisionType = 'pasto' | 'reserva' | 'curral' | 'manga' | 'instalacao'
export type HerdPurpose = 'recria' | 'engorda' | 'misto'
export type SeasonType = 'aguas' | 'seca' | 'transicao'
export type MedicationType = 'antibiotico' | 'antiparasitario' | 'vitamina' | 'vacina' | 'outro'
export type FeedType = 'racao' | 'sal_mineral' | 'silagem' | 'farelo' | 'suplemento' | 'outro'
export type TroughMaterial = 'madeira' | 'concreto' | 'plastico' | 'metal'
export type BovineSex = 'M' | 'F'
export type BovineOrigin = 'comprado' | 'doacao' | 'transferido'
export type WeighingMethod = 'visual' | 'balanca' | 'nota_abate' | 'projecao'
export type SanitaryEventStatus = 'pendente' | 'executado' | 'cancelado'
export type TaskStatus = 'pendente' | 'concluida' | 'cancelada'
export type SaleLotStatus = 'disponivel' | 'vendido'
export type ExpenseGroup = 'insumo_alimenticio' | 'insumo_sanitario' | 'infraestrutura' | 'servico' | 'aquisicao_animal' | 'outro'
export type NotificationSeverity = 'informativo' | 'atencao' | 'critico'
export type MedicationStockUnit = 'ml' | 'l' | 'g' | 'kg' | 'doses' | 'frascos'
export type FeedStockUnit = 'kg' | 'sacos' | 'toneladas'
export type DoseUnit = 'ml' | 'g' | 'doses'
export type Theme = 'claro' | 'escuro'
export type WeightUnit = 'kg' | 'arroba'
export type BovineCategory = 'garrote' | 'boi' | 'novilha' | 'vaca' | 'outro'
/** situacao do bovino: ciclo de vida, independente da exclusão lógica. */
export type BovineStatus = 'ativo' | 'vendido' | 'obito' | 'transferido'
export type AdministrationRoute = 'subcutanea' | 'intramuscular' | 'intravenosa' | 'oral' | 'topica' | 'outra'
export type PersonType = 'fisica' | 'juridica'
export type SaleStatus = 'rascunho' | 'confirmada' | 'cancelada'
export type PaymentMethod = 'dinheiro' | 'pix' | 'transferencia' | 'boleto' | 'cheque' | 'outro'
export type CashRegisterStatus = 'aberto' | 'fechado'
export type FinancialEntryType = 'entrada' | 'saida'
export type FinancialEntryOrigin = 'venda' | 'despesa' | 'aquisicao_bovino' | 'manual' | 'estorno'
export type FinancialEntryStatus = 'pendente' | 'liquidado' | 'cancelado'

/** Campos transversais de auditoria e reversibilidade (§7 do escopo). */
export interface AuditFields {
  active?: boolean
  createdAt?: string
  updatedAt?: string
}

// ─── Conta e acesso ───────────────────────────────────────────────────────────

/** usuario. Conta offline (email/senha nulos) ou online (ambos preenchidos). */
export interface User extends AuditFields {
  id: string
  name: string
  email?: string | null
  phone?: string | null
  /** Derivado: conta com e-mail é considerada online. */
  online?: boolean
}

/** Alias histórico mantido para compatibilidade; usar `User` em código novo. */
export type Producer = User

/** configuracao_usuario. */
export interface UserConfig extends AuditFields {
  id: string
  userId: string
  defaultPropertyId?: string | null
  theme: Theme
  language: string
  weightUnit: WeightUnit
  alertsEnabled: boolean
}

/** usuario_propriedade. Vínculo N:N com nível de acesso. */
export interface UserProperty extends AuditFields {
  id: string
  userId: string
  propertyId: string
  accessLevel: AccessLevel
}

/** convite. */
export interface Invitation extends AuditFields {
  id: string
  propertyId: string
  inviterUserId: string
  invitedUserId: string
  invitedEmail?: string
  offeredLevel: AccessLevel
  status: InvitationStatus
}

// ─── Propriedade e pastagem ────────────────────────────────────────────────────

/** propriedade. Dono imutável; geometria relativa (offline) e geo (online). */
export interface Farm extends AuditFields {
  id: string
  /** fk_id_usuario_dono. */
  ownerId?: string
  name: string
  city: string
  state: string
  totalArea: number
  perimeter?: number
  /** Polígono relativo no viewBox ilustrado. */
  polygon: Point[]
  /** Polígono geográfico real, para o mapa Leaflet. */
  geoPolygon?: GeoPoint[]
  /** Centro geográfico para enquadrar o mapa base. */
  geoCenter?: GeoPoint
  /** Carimbo de captura do mapa base offline (cache de tiles). */
  mapBaseCapturedAt?: string | null
  /** latitude_referencia e longitude_referencia: ponto de partida do mapa (ambos ou nenhum). */
  referencePoint?: GeoPoint
  /** localizacao_referencia: descrição livre do acesso (ex.: "km 12 da RO-135"). */
  referenceLocation?: string
  /** codigo_car: Cadastro Ambiental Rural. */
  carCode?: string
  notes?: string
}

/** divisao. */
export interface Division extends AuditFields {
  id: string
  farmId: string
  name: string
  area: number
  type: DivisionType
  status: 'active' | 'inactive'
  forageId?: string
  forageStartDate?: string
  /** capacidade_suporte_ua_ha: informada pelo produtor; sem ela, vale a referência da espécie. */
  supportCapacityUaHa?: number
  notes?: string
  polygon: Point[]
  geoPolygon?: GeoPoint[]
}

/** Catálogo de espécies forrageiras (conveniência, fora do DDL). */
export interface Forage {
  id: string
  name: string
  scientificName: string
}

/** forragem (DDL): plantio de uma forragem em uma divisão. */
export interface ForagePlanting extends AuditFields {
  id: string
  divisionId: string
  /** Espécie plantada; referencia `Forage.id` quando disponível. */
  speciesId?: string
  type: string
  plantingDate?: string
}

/**
 * cocho. Os quatro últimos campos são cache do abastecimento mais recente
 * (`FeedTroughRefill`): o nível de hoje é estimado a partir deles por
 * `troughStatus` (src/domain/feedTrough.ts), descontando o consumo diário.
 */
export interface FeedTrough extends AuditFields {
  id: string
  divisionId: string
  identifier: string
  capacity: number
  material: TroughMaterial
  covered?: boolean
  notes?: string
  position: Point
  geoPosition?: GeoPoint
  /** Quantidade no cocho na data de `lastRefillDate` (kg), não o saldo de hoje. */
  currentAmount: number
  currentFeedId?: string
  /** kg/dia. */
  consumptionRate: number
  /** Data (AAAA-MM-DD) do último abastecimento ou ajuste de nível. */
  lastRefillDate: string
}

// ─── Rebanho e animais ──────────────────────────────────────────────────────────

/** rebanho. */
export interface Herd extends AuditFields {
  id: string
  farmId: string
  name: string
  purpose: HerdPurpose
  formedAt: string
  /** data_encerramento. */
  closedAt?: string
  targetExitWeightKg?: number
  targetGmdKg?: number
  notes?: string
  /** Posição visual no mapa ilustrado (viewBox). Ausente = centroide calculado. */
  position?: Point
}

/**
 * bovino. peso_atual_kg e data_ultima_pesagem são cache da última pesagem;
 * `herdId` é cache do pertencimento aberto.
 */
export interface Bovine extends AuditFields {
  id: string
  /** fk_id_propriedade (catálogo por propriedade). */
  propertyId?: string
  herdId?: string
  name: string
  earTag?: string
  sex: BovineSex
  category?: BovineCategory
  breed: string
  /** pelagem. */
  coatColor?: string
  /** marca_ferro. */
  brandMark?: string
  birthDate: string
  currentWeight: number
  lastWeighDate: string
  origin: BovineOrigin
  /** procedencia: de onde veio (fazenda, leilão, vendedor). */
  provenance?: string
  entryDate?: string
  entryWeightKg?: number
  acquisitionValue?: number
  /** situacao: ativo enquanto está na propriedade. */
  status: BovineStatus
  /** data_baixa: obrigatória quando `status` não é `ativo`. */
  exitDate?: string
  notes?: string
  /** Foto principal (cache base64). Fotos adicionais em `BovinePhoto`. */
  photoBase64?: string
}

/** foto_bovino. */
export interface BovinePhoto extends AuditFields {
  id: string
  bovineId: string
  base64?: string
  path?: string
  primary: boolean
}

/** temporada. */
export interface Season extends AuditFields {
  id: string
  propertyId?: string
  name: string
  type: SeasonType
  startDate: string
  endDate: string
}

/** pesagem. */
export interface Weighing extends AuditFields {
  id: string
  bovineId: string
  date: string
  weightKg: number
  method: WeighingMethod
  carcassWeightKg?: number
  yieldPercentage?: number
  notes?: string
}

// ─── Sanidade ───────────────────────────────────────────────────────────────────

/** medicamento. */
export interface Medication extends AuditFields {
  id: string
  propertyId: string
  commercialName: string
  activeIngredient?: string
  type: MedicationType
  manufacturer?: string
  route?: AdministrationRoute
  /** carencia_dias: dias até o abate ou venda depois da aplicação. */
  withdrawalDays?: number
  /** registro_mapa: registro no Ministério da Agricultura. */
  mapaRegistration?: string
  notes?: string
}

/** estoque_medicamento. */
export interface MedicationStock extends AuditFields {
  id: string
  propertyId: string
  medicationId: string
  quantity: number
  unit: MedicationStockUnit
  entryDate: string
  minimumStock: number
  /** lote_fabricacao. */
  batchNumber?: string
  expiryDate?: string
}

/** aplicacao_medicamento. Debita o estoque de medicamento. */
export interface MedicationApplication extends AuditFields {
  id: string
  bovineId: string
  medicationId: string
  /** Usuário que aplicou. */
  userId?: string
  appliedAt: string
  dose: number
  doseUnit: DoseUnit
  route?: AdministrationRoute
  reason?: string
  /** data_fim_carencia: `appliedAt` + `Medication.withdrawalDays` (src/domain/withdrawal.ts). */
  withdrawalEndDate?: string
  notes?: string
}

/** evento_sanitario. Calendário sanitário. */
export interface SanitaryEvent extends AuditFields {
  id: string
  propertyId: string
  medicationId?: string
  herdId?: string
  bovineId?: string
  applicationId?: string
  type: string
  scheduledDate: string
  status: SanitaryEventStatus
  executionDate?: string
  notes?: string
}

// ─── Alimentação ────────────────────────────────────────────────────────────────

/** alimento. */
export interface Feed extends AuditFields {
  id: string
  propertyId?: string
  name: string
  type?: FeedType
  proteinPercentage?: number
  manufacturer?: string
  notes?: string
}

/** estoque_alimento. */
export interface FeedStock extends AuditFields {
  id: string
  propertyId: string
  feedId: string
  quantity: number
  unit: FeedStockUnit
  entryDate: string
  minimumStock: number
  expiryDate?: string
}

// ─── Operações ──────────────────────────────────────────────────────────────────

/** lotacao. Rebanho em divisão; base do cálculo de UA/ha. */
export interface Allocation extends AuditFields {
  id: string
  herdId: string
  divisionId: string
  startDate: string
  endDate?: string
  headCount?: number
}

/** pertencimento. Bovino em rebanho. */
export interface Membership extends AuditFields {
  id: string
  bovineId: string
  herdId: string
  startDate: string
  endDate?: string
  entryWeightKg?: number
}

/** passagem_temporada. Fonte primária do GMD (nível de lote). */
export interface SeasonPassage extends AuditFields {
  id: string
  herdId: string
  seasonId: string
  initialWeight: number
  finalWeight: number
  /** numero_cabecas: fotografia do lote no momento da passagem. */
  headCount?: number
  days: number
  gmd: number
}

/**
 * abastecimento_cocho. Coleção própria desde a v2.6 do modelo local; o cocho
 * guarda só o estado do mais recente. Debita do estoque de alimento o que foi
 * de fato adicionado (`addedKg`).
 */
export interface FeedTroughRefill extends AuditFields {
  id: string
  troughId: string
  feedId: string
  /** data_abastecimento (AAAA-MM-DD). */
  date: string
  /** quantidade_inicial_kg: total no cocho logo após o abastecimento. */
  initialKg: number
  /** quantidade_restante_kg: igual a `initialKg` até o próximo abastecimento, que grava o que sobrou. */
  remainingKg: number
  /** taxa_consumo_kg_dia, base da autonomia do cocho (RF77). */
  consumptionRate?: number
  /** esgotado: o cocho chegou a zero antes do próximo abastecimento. */
  depleted: boolean
  /**
   * quantidade_adicionada_kg: kg debitados do estoque (total menos o que
   * restava), para que remover o abastecimento devolva ao estoque o valor exato.
   * Ausente nos registros migrados da v2.
   */
  addedKg?: number
}

/** transferencia_bovino. Exclusiva do produtor. */
export interface BovineTransfer extends AuditFields {
  id: string
  bovineId: string
  originPropertyId: string
  destinationPropertyId: string
  userId: string
  date: string
  reason?: string
}

// ─── Agenda ─────────────────────────────────────────────────────────────────────

/** tarefa. */
export interface Task extends AuditFields {
  id: string
  propertyId: string
  divisionId?: string
  herdId?: string
  title: string
  description?: string
  dueDate?: string
  status: TaskStatus
}

// ─── Financeiro ───────────────────────────────────────────────────────────────

/** categoria_despesa. */
export interface ExpenseCategory extends AuditFields {
  id: string
  propertyId: string
  name: string
  group: ExpenseGroup
}

/** despesa. */
export interface Expense extends AuditFields {
  id: string
  propertyId: string
  categoryId: string
  divisionId?: string
  herdId?: string
  /** Usuário que lançou. */
  userId?: string
  description: string
  amount: number
  date: string
}

/** lote (comercial). */
export interface SaleLot extends AuditFields {
  id: string
  propertyId: string
  identifier: string
  status: SaleLotStatus
  averageWeightKg?: number
  totalArrobas?: number
}

/** lote_bovino. N:N entre lote comercial e bovino. */
export interface SaleLotBovine extends AuditFields {
  id: string
  saleLotId: string
  bovineId: string
}

/** cliente. Comprador dos animais, por propriedade. */
export interface Client extends AuditFields {
  id: string
  propertyId: string
  name: string
  personType?: PersonType
  /** CPF ou CNPJ. */
  document?: string
  phone?: string
  email?: string
  city?: string
  state?: string
  notes?: string
}

/**
 * venda. Documento com cliente, itens, código e status. Ao confirmar, os
 * bovinos passam a `vendido` e os pertencimentos abertos são encerrados
 * (efeitos descritos em src/domain/sale.ts).
 */
export interface Sale extends AuditFields {
  id: string
  propertyId: string
  clientId: string
  /** Usuário que registrou. */
  userId: string
  /** Lote comercial de origem, quando a venda partiu de um lote. */
  saleLotId?: string
  /** VND-AAAA-NNNN, sequência anual por propriedade (src/domain/documentCode.ts). */
  code: string
  /** Código provisório gerado offline, reservado para a sincronização. */
  localCode?: string
  status: SaleStatus
  date: string
  gtaNumber?: string
  totalWeightKg?: number
  totalArrobas?: number
  pricePerArroba?: number
  totalValue?: number
  margin?: number
  paymentMethod?: PaymentMethod
  dueDate?: string
  notes?: string
  cancelledAt?: string
  /** Obrigatório quando `status` é `cancelada`. */
  cancellationReason?: string
}

/** venda_item. Um por bovino vendido. */
export interface SaleItem extends AuditFields {
  id: string
  saleId: string
  bovineId: string
  weightKg: number
  arrobas?: number
  itemValue?: number
}

/** caixa. No máximo um aberto por propriedade (regra de aplicação). */
export interface CashRegister extends AuditFields {
  id: string
  propertyId: string
  openedByUserId: string
  closedByUserId?: string
  /** CX-AAAA-NNNN. */
  code: string
  localCode?: string
  status: CashRegisterStatus
  openedAt: string
  openingBalance: number
  closedAt?: string
  calculatedClosingBalance?: number
  countedClosingBalance?: number
  /** Conferido menos calculado. */
  difference?: number
  notes?: string
}

/** lancamento_financeiro. Entrada ou saída, pendente até ser liquidada num caixa aberto. */
export interface FinancialEntry extends AuditFields {
  id: string
  propertyId: string
  /** Caixa em que foi liquidado. */
  cashRegisterId?: string
  userId: string
  saleId?: string
  expenseId?: string
  bovineId?: string
  /** Lançamento que este estorno anula (origem `estorno`). */
  reversedEntryId?: string
  type: FinancialEntryType
  origin: FinancialEntryOrigin
  description: string
  amount: number
  /** data_competencia. */
  accrualDate: string
  dueDate?: string
  /** data_liquidacao: obrigatória quando `status` é `liquidado`. */
  settledAt?: string
  status: FinancialEntryStatus
  paymentMethod?: PaymentMethod
  notes?: string
}

// ─── Notificações ───────────────────────────────────────────────────────────────

/** notificacao. Derivada dos dados, sem duplicar enquanto a condição persiste. */
export interface Notification extends AuditFields {
  id: string
  propertyId: string
  type: string
  title: string
  message: string
  severity: NotificationSeverity
  referenceType?: string
  referenceId?: string
  resolved: boolean
  resolutionDate?: string | null
}

/** notificacao_usuario. Estado de leitura por usuário. */
export interface NotificationUser extends AuditFields {
  id: string
  notificationId: string
  userId: string
  read: boolean
  readDate?: string | null
  dismissed: boolean
}
