// Rótulos pt-BR para enums de domínio, compartilhados entre listas e detalhes.

export const DIVISION_TYPE_LABEL: Record<string, string> = {
  pasto: 'Pastagem',
  reserva: 'Reserva',
  curral: 'Curral',
  manga: 'Manga',
  instalacao: 'Instalação',
}

export const HERD_PURPOSE_LABEL: Record<string, string> = {
  recria: 'Recria',
  engorda: 'Engorda',
  misto: 'Misto',
}

export const SEASON_TYPE_LABEL: Record<string, string> = {
  aguas: 'Águas',
  seca: 'Seca',
  transicao: 'Transição',
}

export const TROUGH_MATERIAL_LABEL: Record<string, string> = {
  madeira: 'Madeira',
  concreto: 'Concreto',
  plastico: 'Plástico',
  metal: 'Metal',
}

export const MEDICATION_TYPE_LABEL: Record<string, string> = {
  antibiotico: 'Antibiótico',
  antiparasitario: 'Antiparasitário',
  vitamina: 'Vitamina',
  vacina: 'Vacina',
  outro: 'Outro',
}

export const FEED_TYPE_LABEL: Record<string, string> = {
  racao: 'Ração',
  sal_mineral: 'Sal mineral',
  silagem: 'Silagem',
  farelo: 'Farelo',
  suplemento: 'Suplemento',
  outro: 'Outro',
}

export const EXPENSE_GROUP_LABEL: Record<string, string> = {
  insumo_alimenticio: 'Insumo alimentício',
  insumo_sanitario: 'Insumo sanitário',
  infraestrutura: 'Infraestrutura',
  servico: 'Serviço',
  aquisicao_animal: 'Aquisição de animais',
  outro: 'Outro',
}

export const BOVINE_STATUS_LABEL: Record<string, string> = {
  ativo: 'Ativo',
  vendido: 'Vendido',
  obito: 'Óbito',
  transferido: 'Transferido',
}

export const SALE_STATUS_LABEL: Record<string, string> = {
  rascunho: 'Rascunho',
  confirmada: 'Confirmada',
  cancelada: 'Cancelada',
}

export const SANITARY_STATUS_LABEL: Record<string, string> = {
  pendente: 'Pendente',
  executado: 'Executado',
  cancelado: 'Cancelado',
}

export const TASK_STATUS_LABEL: Record<string, string> = {
  pendente: 'Pendente',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
}

export const WEIGHING_METHOD_LABEL: Record<string, string> = {
  visual: 'Visual',
  balanca: 'Balança',
  nota_abate: 'Nota de abate',
  projecao: 'Projeção',
}

export const BOVINE_ORIGIN_LABEL: Record<string, string> = {
  comprado: 'Comprado',
  doacao: 'Doação',
  transferido: 'Transferido',
}

export const BOVINE_CATEGORY_LABEL: Record<string, string> = {
  garrote: 'Garrote',
  boi: 'Boi',
  novilha: 'Novilha',
  vaca: 'Vaca',
  outro: 'Outro',
}

export const ADMINISTRATION_ROUTE_LABEL: Record<string, string> = {
  subcutanea: 'Subcutânea',
  intramuscular: 'Intramuscular',
  intravenosa: 'Intravenosa',
  oral: 'Oral',
  topica: 'Tópica',
  outra: 'Outra',
}

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  transferencia: 'Transferência',
  boleto: 'Boleto',
  cheque: 'Cheque',
  outro: 'Outro',
}

export const PERSON_TYPE_LABEL: Record<string, string> = {
  fisica: 'Pessoa física',
  juridica: 'Pessoa jurídica',
}

export const ENTRY_TYPE_LABEL: Record<string, string> = {
  entrada: 'Entrada',
  saida: 'Saída',
}

export const ENTRY_ORIGIN_LABEL: Record<string, string> = {
  venda: 'Venda',
  despesa: 'Despesa',
  aquisicao_bovino: 'Aquisição de bovino',
  manual: 'Manual',
  estorno: 'Estorno',
}

/** Situação mostrada (src/domain/finance.ts, `entryState`). */
export const ENTRY_STATE_LABEL: Record<string, string> = {
  pendente: 'Pendente',
  vencido: 'Vencido',
  liquidado: 'Liquidado',
  estornado: 'Estornado',
  cancelado: 'Cancelado',
}

export const ENTRY_STATE_VARIANT: Record<string, 'ok' | 'warning' | 'alert' | 'neutral' | 'info'> = {
  pendente: 'warning',
  vencido: 'alert',
  liquidado: 'ok',
  estornado: 'neutral',
  cancelado: 'neutral',
}

export const CASH_STATUS_LABEL: Record<string, string> = {
  aberto: 'Aberto',
  fechado: 'Fechado',
}

/** Opções de select a partir de um mapa de rótulos. */
export function labelOptions(labels: Record<string, string>): { value: string; label: string }[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }))
}
