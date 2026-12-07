// Registro local das execuções da rotina de demonstração (Etapa 7). Não é
// entidade do modelo de dados (fora do DDL): serve só para impedir que a rotina
// rode duas vezes na mesma propriedade e para relatar o que foi criado.

export interface DemoRun {
  id: string
  propertyId: string
  seed: number
  /** Data de referência da geração (AAAA-MM-DD). */
  referenceDate: string
  startedAt: string
  finishedAt?: string
  /** Quantidade de registros criados, por tipo. */
  counts?: Record<string, number>
}
