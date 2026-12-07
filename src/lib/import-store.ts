import { useEffect, useState } from 'react'
import type { ImportedFile } from '@/core/imports'

/**
 * Imported files, kept in this browser's IndexedDB and nowhere else: one
 * record per file. Pages read them through useImports, which updates when
 * any page in this tab imports or forgets something.
 */

const DB_NAME = 'packetwalk'
const STORE = 'imports'

let dbPromise: Promise<IDBDatabase> | undefined

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.addEventListener('upgradeneeded', () => req.result.createObjectStore(STORE, { keyPath: 'id' }))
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

export async function listImports(): Promise<ImportedFile[]> {
  const all = (await run<ImportedFile[]>('readonly', (s) => s.getAll() as IDBRequest<ImportedFile[]>)) ?? []
  return all.sort((a, b) => a.importedAt.localeCompare(b.importedAt))
}

/**
 * Saves new files. A file with the same name as one already kept for the
 * same query replaces it, so importing a fresh download updates rather than
 * doubles; files with other names (pages of a big result) add up.
 */
export async function saveImports(files: ImportedFile[]) {
  const replaced = new Set(
    files.map(
      (f) => `${f.queryId}
${f.name}`,
    ),
  )
  const old = (await listImports()).filter((f) =>
    replaced.has(`${f.queryId}
${f.name}`),
  )
  await run('readwrite', (s) => {
    for (const f of old) s.delete(f.id)
    for (const f of files) s.put(f)
  })
  changed()
}

export async function removeImport(id: string) {
  await run('readwrite', (s) => s.delete(id))
  changed()
}

/** Forget everything: every imported file goes. */
export async function forgetImports() {
  await run('readwrite', (s) => s.clear())
  changed()
}

export function useImports(): { files: ImportedFile[]; loading: boolean; error?: string } {
  const [state, setState] = useState<{ files: ImportedFile[]; loading: boolean; error?: string }>({ files: [], loading: true })
  useEffect(() => {
    let live = true
    const load = () =>
      listImports().then(
        (files) => live && setState({ files, loading: false }),
        (e: unknown) => live && setState({ files: [], loading: false, error: (e as Error).message }),
      )
    void load()
    listeners.add(load)
    return () => {
      live = false
      listeners.delete(load)
    }
  }, [])
  return state
}
