import type { Forage } from '@/types/domain'

// Catálogo global de espécies forrageiras (tabela `especie_forrageira` do DDL):
// nomenclatura botânica que não varia de propriedade para propriedade, por isso
// não é dado do usuário nem dado fictício. Fica fora do estado persistido, para
// que correções no catálogo cheguem a todas as instalações.
//
// Os ids `forage_01` e `forage_02` são estáveis: o mapa ilustrado associa a eles
// as texturas de Mombaça e de Brachiaria.

export const FORAGE_SPECIES: Forage[] = [
  { id: 'forage_01', name: 'Capim Mombaça', scientificName: 'Megathyrsus maximus cv. Mombaça' },
  { id: 'forage_02', name: 'Brachiaria Marandu', scientificName: 'Urochloa brizantha cv. Marandu' },
  { id: 'forage_03', name: 'Capim Tanzânia', scientificName: 'Megathyrsus maximus cv. Tanzânia-1' },
  { id: 'forage_04', name: 'Capim Massai', scientificName: 'Megathyrsus maximus cv. Massai' },
  { id: 'forage_05', name: 'Capim Zuri', scientificName: 'Megathyrsus maximus cv. BRS Zuri' },
  { id: 'forage_06', name: 'Brachiaria Xaraés', scientificName: 'Urochloa brizantha cv. Xaraés' },
  { id: 'forage_07', name: 'Brachiaria Piatã', scientificName: 'Urochloa brizantha cv. BRS Piatã' },
  { id: 'forage_08', name: 'Brachiaria Paiaguás', scientificName: 'Urochloa brizantha cv. BRS Paiaguás' },
  { id: 'forage_09', name: 'Brachiaria decumbens', scientificName: 'Urochloa decumbens cv. Basilisk' },
  { id: 'forage_10', name: 'Brachiaria humidícola', scientificName: 'Urochloa humidicola' },
  { id: 'forage_11', name: 'Brachiaria ruziziensis', scientificName: 'Urochloa ruziziensis' },
  { id: 'forage_12', name: 'Tifton 85', scientificName: 'Cynodon spp. cv. Tifton 85' },
]
