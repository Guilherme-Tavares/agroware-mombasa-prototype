import { CloudOff } from 'lucide-react'

// Aviso padrão dos recursos que dependem do modo online (escopo §6.5): conversão
// de conta, convites, gestão de acesso, transferência de posse e consulta de
// usuários e convites. A tela continua visível; as ações ficam desativadas.

const ONLINE_ONLY_LABEL = 'Disponível no modo online'

interface OnlineOnlyNoticeProps {
  /** O que o recurso faria no modo online, para o aviso não ficar genérico. */
  description?: string
  className?: string
}

export default function OnlineOnlyNotice({ description, className }: OnlineOnlyNoticeProps) {
  return (
    <div
      role="note"
      className={[
        'flex items-start gap-3 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-3',
        className ?? '',
      ].join(' ')}
    >
      <CloudOff size={18} className="text-gray-400 mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-body font-medium text-gray-700">{ONLINE_ONLY_LABEL}</p>
        <p className="text-caption text-gray-500">
          {description ?? 'Este recurso exige conta online e sincronização, que não fazem parte do modo local.'}
        </p>
      </div>
    </div>
  )
}
