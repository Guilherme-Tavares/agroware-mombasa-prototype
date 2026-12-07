import type { Client, PersonType } from '@/types/domain'
import { onlyDigits, personDocumentError } from '@/domain/personDocument'

export interface ClientFields {
  name: string
  personType: string
  document: string
  phone: string
  email: string
  city: string
  state: string
  notes: string
}

export const EMPTY_CLIENT: ClientFields = {
  name: '', personType: '', document: '', phone: '', email: '', city: '', state: '', notes: '',
}

export function clientFieldsOf(c?: Client): ClientFields {
  if (!c) return EMPTY_CLIENT
  return {
    name: c.name, personType: c.personType ?? '', document: c.document ?? '', phone: c.phone ?? '',
    email: c.email ?? '', city: c.city ?? '', state: c.state ?? '', notes: c.notes ?? '',
  }
}

/**
 * Validação do cliente (RF78): nome obrigatório; o resto é opcional, mas, se
 * preenchido, CPF/CNPJ precisa ser válido e único na propriedade, e o e-mail
 * precisa ter formato de e-mail.
 */
export function validateClient(
  f: ClientFields, others: Pick<Client, 'id' | 'propertyId' | 'document' | 'active'>[], propertyId: string | undefined, selfId?: string,
): Partial<Record<keyof ClientFields, string>> {
  const e: Partial<Record<keyof ClientFields, string>> = {}
  if (!f.name.trim()) e.name = 'Nome é obrigatório'
  const docError = personDocumentError(f.document, (f.personType || undefined) as PersonType | undefined)
  if (docError) e.document = docError
  else if (onlyDigits(f.document) && others.some((o) =>
    o.id !== selfId && o.propertyId === propertyId && o.active !== false && onlyDigits(o.document ?? '') === onlyDigits(f.document),
  )) e.document = 'Já existe um cliente com este documento'
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'E-mail inválido'
  if (f.state.trim() && !/^[A-Za-z]{2}$/.test(f.state.trim())) e.state = 'UF com duas letras'
  return e
}

/** Campos gravados: só dígitos no documento, vazios como ausentes. */
export function clientPayload(f: ClientFields): Omit<Client, 'id' | 'propertyId' | 'createdAt' | 'updatedAt' | 'active'> {
  return {
    name: f.name.trim(),
    personType: (f.personType || undefined) as PersonType | undefined,
    document: onlyDigits(f.document) || undefined,
    phone: f.phone.trim() || undefined,
    email: f.email.trim() || undefined,
    city: f.city.trim() || undefined,
    state: f.state.trim().toUpperCase() || undefined,
    notes: f.notes.trim() || undefined,
  }
}
