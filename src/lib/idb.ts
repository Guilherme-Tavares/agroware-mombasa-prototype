import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'

// ──────────────────────────────────────────────────────────────────────────────
// Camada IndexedDB do aplicativo. Um único banco ("agroware") com três stores:
//
//   1. kv     — estado persistido dos stores Zustand (um registro por store,
//               JSON serializado). Substitui o localStorage do protótipo, cuja
//               cota (~5 MB) não comporta a base de uma propriedade real.
//   2. tiles  — blocos do mapa base (Leaflet) baixados para uso offline (RF36).
//   3. media  — mídias grandes (fotos de bovino).
// ──────────────────────────────────────────────────────────────────────────────

const DB_NAME = 'agroware'
// v2: acrescenta o store `kv` (persistência dos stores Zustand).
const DB_VERSION = 2

interface AgrowareDB extends DBSchema {
  /** Estado serializado dos stores Zustand, chaveado pelo nome do store. */
  kv: {
    key: string
    value: {
      key: string
      value: string
      updatedAt: number
    }
  }
  /** Tiles do mapa base, chaveados por "z/x/y" (ou URL do tile). */
  tiles: {
    key: string
    value: {
      key: string
      blob: Blob
      capturedAt: number
    }
  }
  /** Mídias grandes (ex.: fotos de bovino), chaveadas por id próprio. */
  media: {
    key: string
    value: {
      key: string
      /** base64 ou Blob, conforme a origem. */
      data: string | Blob
      contentType?: string
      updatedAt: number
    }
  }
}

let dbPromise: Promise<IDBPDatabase<AgrowareDB>> | null = null

/** Abre (e cria/migra) o banco uma única vez por sessão. */
function getDB(): Promise<IDBPDatabase<AgrowareDB>> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB indisponível neste ambiente'))
  }
  if (!dbPromise) {
    dbPromise = openDB<AgrowareDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv', { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains('tiles')) {
          db.createObjectStore('tiles', { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains('media')) {
          db.createObjectStore('media', { keyPath: 'key' })
        }
      },
    })
  }
  return dbPromise
}

// ─── Chave e valor (estado dos stores) ──────────────────────────────────────

export async function kvGet(key: string): Promise<string | null> {
  const db = await getDB()
  const row = await db.get('kv', key)
  return row?.value ?? null
}

export async function kvSet(key: string, value: string): Promise<void> {
  const db = await getDB()
  await db.put('kv', { key, value, updatedAt: Date.now() })
}

export async function kvDelete(key: string): Promise<void> {
  const db = await getDB()
  await db.delete('kv', key)
}

// ─── Tiles do mapa ──────────────────────────────────────────────────────────

export async function putTile(key: string, blob: Blob): Promise<void> {
  const db = await getDB()
  await db.put('tiles', { key, blob, capturedAt: Date.now() })
}

export async function getTile(key: string): Promise<Blob | null> {
  const db = await getDB()
  const row = await db.get('tiles', key)
  return row?.blob ?? null
}

export async function countTiles(): Promise<number> {
  const db = await getDB()
  return db.count('tiles')
}

export async function clearTiles(): Promise<void> {
  const db = await getDB()
  await db.clear('tiles')
}

// ─── Mídias (fotos) ───────────────────────────────────────────────────────────

export async function putMedia(
  key: string,
  data: string | Blob,
  contentType?: string,
): Promise<void> {
  const db = await getDB()
  await db.put('media', { key, data, contentType, updatedAt: Date.now() })
}

export async function getMedia(key: string): Promise<string | Blob | null> {
  const db = await getDB()
  const row = await db.get('media', key)
  return row?.data ?? null
}

export async function deleteMedia(key: string): Promise<void> {
  const db = await getDB()
  await db.delete('media', key)
}

/** Limpa todo o banco IndexedDB do app: dados, mapa offline e mídias. */
export async function clearIdb(): Promise<void> {
  const db = await getDB()
  await Promise.all([db.clear('kv'), db.clear('tiles'), db.clear('media')])
}
