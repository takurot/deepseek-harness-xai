/** Session draft persistence and the durable send barrier for this browser client. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { ReviewDraft } from './drafts.ts'

type Revision = Pick<ReviewDraft, 'id' | 'revision'>
type Guard = { token: string; cohort: readonly Revision[] }
type Envelope = { version: 2; drafts: readonly ReviewDraft[]; guards: Readonly<Record<number, Guard | undefined>> }
type Baseline = { kind: 'ready'; raw: string | null; value: Envelope } | { kind: 'damaged'; raw: string } | { kind: 'unreadable' }
type StorageStatus = Baseline['kind'] | 'writeFailed' | 'storageChanged' | 'localConflict'
type Edit = { base: string | undefined; draft: ReviewDraft | undefined }

/** Drafts, durable guard tokens, and current recovery controls projected into the tray. */
export interface DraftSnapshot {
  drafts: readonly ReviewDraft[]
  readonly guards: Envelope['guards']
  readonly status: StorageStatus
  readonly hasLocal: boolean
}

/** Per-instance write commands; only the currently retained plugin may settle or acknowledge a token. */
export interface DraftPersistence {
  save(this: void, draft: ReviewDraft): void
  remove(this: void, cohort: readonly Revision[]): void
  retry(): void
  reset(): void
  applyLocal(): void
  discardLocal(): void
  begin(seq: number, cohort: readonly Revision[]): string | null
  settle(seq: number, token: string): boolean
  acknowledge(seq: number, token: string): boolean
}

/**
 * Accept a decoded object envelope, but not arrays or scalar JSON values.
 * @param value - decoded JSON candidate.
 * @returns whether the value is a string-keyed object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validRevision(value: unknown): value is Revision {
  return isRecord(value) && typeof value.id === 'string' && value.id !== '' && typeof value.revision === 'string' && value.revision !== ''
}

function empty(): Envelope { return { version: 2, drafts: [], guards: {} } }

function read(key: string, validDraft: (value: unknown) => value is ReviewDraft): Baseline {
  let raw: string | null
  try { raw = localStorage.getItem(key) } catch (_error) { return { kind: 'unreadable' } }
  if (raw === null) return { kind: 'ready', raw, value: empty() }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (isRecord(parsed) && Array.isArray(parsed.drafts) && parsed.drafts.every(validDraft)) {
      if (parsed.version === 1) return { kind: 'ready', raw, value: { ...empty(), drafts: parsed.drafts } }
      if (parsed.version === 2 && isRecord(parsed.guards)) {
        const guards: Record<number, Guard> = {}
        for (const [seq, guard] of Object.entries(parsed.guards)) {
          const index = Number(seq)
          if (!Number.isSafeInteger(index) || index < 0 || String(index) !== seq || !isRecord(guard)
            || typeof guard.token !== 'string' || guard.token === '' || !Array.isArray(guard.cohort) || !guard.cohort.every(validRevision)) {
            return { kind: 'damaged', raw }
          }
          guards[index] = { token: guard.token, cohort: guard.cohort }
        }
        return { kind: 'ready', raw, value: { version: 2, drafts: parsed.drafts, guards } }
      }
    }
  } catch (_error) {
    // Preserve unreadable bytes until the user explicitly chooses Reset.
  }
  return { kind: 'damaged', raw }
}

/** Deterministic draft mutations shared by the renderer declaration and the persistence owner. */
export const draftActions = {
  save(state: Pick<DraftSnapshot, 'drafts'>, draft: ReviewDraft): void {
    const exists = state.drafts.some(item => item.id === draft.id)
    state.drafts = exists ? state.drafts.map(item => item.id === draft.id ? draft : item) : [...state.drafts, draft]
  },
  remove(state: Pick<DraftSnapshot, 'drafts'>, cohort: readonly Revision[]): void {
    const revisions = new Map(cohort.map(item => [item.id, item.revision]))
    state.drafts = state.drafts.filter(item => revisions.get(item.id) !== item.revision)
  },
}

function merge(saved: readonly ReviewDraft[], edits: ReadonlyMap<string, Edit>): readonly ReviewDraft[] {
  const state = { drafts: saved }
  for (const [id, edit] of edits) {
    if (edit.draft === undefined) {
      // An in-memory deletion remains visible until discarded or applied.
      const current = state.drafts.find(draft => draft.id === id)
      if (current !== undefined) draftActions.remove(state, [current])
    } else draftActions.save(state, edit.draft)
  }
  return state.drafts
}

/**
 * Own one Session's storage. Never write without comparing the successfully read baseline.
 * @param key - private Session-specific storage key.
 * @param validDraft - validates the complete stored draft format.
 * @param publish - updates the renderer-owned instance snapshot.
 * @returns persistence and admission controls for that instance.
 */
export function createDraftPersistence(key: string, validDraft: (value: unknown) => value is ReviewDraft,
  publish: (snapshot: DraftSnapshot) => void): DraftPersistence {
  let baseline = read(key, validDraft)
  let saved = baseline.kind === 'ready' ? baseline.value : empty()
  let status: StorageStatus = baseline.kind
  const edits = new Map<string, Edit>()
  const emit = (): void => { publish({ drafts: merge(saved.drafts, edits), guards: saved.guards, status, hasLocal: edits.size > 0 }) }
  const setStatus = (next: StorageStatus): false => { status = next; emit(); return false }
  const commit = (expected: Exclude<Baseline, { kind: 'unreadable' }>, value: Envelope): boolean => {
    let current: string | null
    try { current = localStorage.getItem(key) } catch (_error) {
      baseline = { kind: 'unreadable' }
      return setStatus('unreadable')
    }
    if (current !== expected.raw) return setStatus('storageChanged')
    const raw = JSON.stringify(value)
    try { localStorage.setItem(key, raw) } catch (_error) { return setStatus('writeFailed') }
    baseline = { kind: 'ready', raw, value }
    saved = value
    status = 'ready'
    return true
  }
  const apply = (): void => {
    if (baseline.kind !== 'ready') return
    for (const [id, edit] of edits) {
      if (saved.drafts.find(draft => draft.id === id)?.revision !== edit.base) { setStatus('localConflict'); return }
    }
    if (commit(baseline, { ...saved, drafts: merge(saved.drafts, edits) })) { edits.clear(); emit() }
  }
  const stage = (id: string, draft: ReviewDraft | undefined): void => {
    const previous = edits.get(id)
    const base = previous === undefined ? saved.drafts.find(item => item.id === id)?.revision : previous.base
    edits.set(id, { base, draft })
  }
  const afterEdit = (wasReady: boolean): void => { if (wasReady) apply(); else emit() }
  const dropGuard = (seq: number, token: string, remove: boolean): boolean => {
    const guard = saved.guards[seq]
    if (baseline.kind !== 'ready' || guard?.token !== token) return false
    const { [seq]: _settled, ...guards } = saved.guards
    const previous = saved.drafts
    const state = { ...saved, guards }
    if (remove) draftActions.remove(state, guard.cohort)
    if (!commit(baseline, state)) return false
    if (remove) {
      // Only a deletion made by this commit can advance a local edit's base.
      for (const [id, edit] of edits) {
        if (!state.drafts.some(draft => draft.id === id)
          && previous.some(draft => draft.id === id && draft.revision === edit.base)) {
          edits.set(id, { ...edit, base: undefined })
        }
      }
    }
    emit()
    return true
  }
  emit()
  return {
    save(draft) {
      const wasReady = status === 'ready' && edits.size === 0
      stage(draft.id, draft)
      afterEdit(wasReady)
    },
    remove(cohort) {
      const wasReady = status === 'ready' && edits.size === 0
      const current = merge(saved.drafts, edits)
      for (const item of cohort) {
        if (current.some(draft => draft.id === item.id && draft.revision === item.revision)) stage(item.id, undefined)
      }
      afterEdit(wasReady)
    },
    retry() {
      baseline = read(key, validDraft)
      if (baseline.kind === 'ready') saved = baseline.value
      setStatus(baseline.kind)
    },
    reset() {
      if (baseline.kind === 'damaged' && commit(baseline, { ...empty(), drafts: merge([], edits) })) { edits.clear(); emit() }
    },
    applyLocal: apply,
    discardLocal() { edits.clear(); emit() },
    begin(seq, cohort) {
      if (baseline.kind !== 'ready' || status !== 'ready' || edits.size !== 0 || saved.guards[seq] !== undefined) return null
      const token = randomUUID()
      if (!commit(baseline, { ...saved, guards: { ...saved.guards, [seq]: { token, cohort } } })) return null
      emit()
      return token
    },
    settle(seq, token) { return dropGuard(seq, token, true) },
    acknowledge(seq, token) { return dropGuard(seq, token, false) },
  }
}
