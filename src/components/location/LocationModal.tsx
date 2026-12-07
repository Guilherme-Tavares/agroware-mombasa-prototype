import { useState } from 'react'
import { MapPin } from 'lucide-react'

import type { GeoPoint } from '@/types/domain'
import Modal from '@/components/ui/Modal.tsx'
import Button from '@/components/ui/Button.tsx'
import LocationPicker from './LocationPicker.tsx'

/**
 * Modal rápido do mapa (brief §6.2): propriedade sem demarcação e sem
 * localização de referência. Confirmar grava a referência e centra o mapa.
 */
export default function LocationModal({ isOpen, onClose, onConfirm, farmName }: {
  isOpen: boolean
  onClose: () => void
  onConfirm: (point: GeoPoint) => void
  farmName?: string
}) {
  const [point, setPoint] = useState<GeoPoint>()
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Onde fica a propriedade?"
      description={`${farmName ? `${farmName} ainda` : 'A propriedade ainda'} não tem demarcação nem localização. Informe um ponto de referência para o mapa abrir no lugar certo.`}
      size="lg"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Agora não</Button>
        <Button icon={<MapPin size={15} />} disabled={!point} onClick={() => point && onConfirm(point)}>Confirmar localização</Button>
      </>}
    >
      <LocationPicker value={point} onChange={(p) => setPoint(p)} previewClassName="h-36" />
    </Modal>
  )
}
