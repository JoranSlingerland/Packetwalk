import { useEffect, useState } from 'react'
import type { CloudRangeFile } from '@/core/cloud/feeds'

/**
 * The Azure service tags list, kept in this browser's IndexedDB so the
 * lookup page works without downloading it again. One record: the latest
 * list, from the lookup server or from a file loaded by hand.
 */

export interface StoredServiceTags {
  file: CloudRangeFile
  /** Where it came from: the lookup server, or the name of the file loaded by hand. */
  source: { kind: 'server' } | { kind: 'file'; name: string }
  savedAt: string
}

const DB_NAME = 'packetwalk-service-tags'
const STORE = 'lists'
const KEY = 'azure'

let dbPromise: Promise<IDBDatabase> | undefined

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.addEventListener('upgradeneeded', () => req.result.createObjectStore(STORE))
    req.addEventListener('success', () => resolve(req.result))
    req.addEventListener('error', () => reject(req.error ?? new Error('Could not open the browser database')))
  })
  return dbPromise
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const tx = (await db()).transaction(STORE, mode)
  const req = work(tx.objectStore(STORE))
  return new Promise((resolve, reject) => {
    tx.addEventListener('complete', () => resolve(req ? req.result : undefined))
    tx.addEventListener('error', () => reject(tx.error ?? new Error('Browser database error')))
    tx.addEventListener('abort', () => reject(tx.error ?? new Error('Browser database write was aborted')))
  })
}

const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())

export async function loadServiceTags(): Promise<StoredServiceTags | undefined> {
  return run<StoredServiceTags | undefined>('readonly', (s) => s.get(KEY) as IDBRequest<StoredServiceTags | undefined>)
}

export async function saveServiceTags(value: StoredServiceTags) {
  await run('readwrite', (s) => s.put(value, KEY))
  changed()
}

export async function forgetServiceTags() {
  await run('readwrite', (s) => s.delete(KEY))
  changed()
}

export function useStoredServiceTags(): { stored?: StoredServiceTags; loading: boolean; error?: string } {
  const [state, setState] = useState<{ stored?: StoredServiceTags; loading: boolean; error?: string }>({ loading: true })
  useEffect(() => {
    let live = true
    const read = () =>
      loadServiceTags().then(
        (stored) => live && setState({ stored, loading: false }),
        (e: Error) => live && setState({ loading: false, error: e.message }),
      )
    void read()
    listeners.add(read)
    return () => {
      live = false
      listeners.delete(read)
    }
  }, [])
  return state
}
