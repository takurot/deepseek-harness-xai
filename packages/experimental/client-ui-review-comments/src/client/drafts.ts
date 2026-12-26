/** Browser-local drafts for one Session, materialized by the slot registry. */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import { createDraftPersistence, draftActions, isRecord, type DraftPersistence, type DraftSnapshot } from './draft-storage.ts'

/** One unsent comment and the bounded snapshot context its endpoints carried. */
export interface ReviewDraft {
  readonly id: string
  readonly revision: string
  readonly seq: number
  readonly turn: number
  readonly path: string
  readonly side: 'old' | 'new'
  readonly start: number
  readonly end: number
  readonly text: string
  readonly context: readonly { readonly header: string; readonly lines: readonly { readonly line: number; readonly text: string }[] }[]
}

type DraftActions = {
  save(state: DraftSnapshot, draft: ReviewDraft): void
  remove(state: DraftSnapshot, admitted: readonly Pick<ReviewDraft, 'id' | 'revision'>[]): void
}

interface DraftStore extends EngineStoreHandle<DraftSnapshot, DraftActions> {
  persistence(scopeKey: string): DraftPersistence
}

function integer(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function validContext(value: unknown): boolean {
  return isRecord(value) && typeof value.header === 'string' && Array.isArray(value.lines) && value.lines.length <= 5
    && value.lines.every((line: unknown) => isRecord(line) && integer(line.line, 1)
      && typeof line.text === 'string' && line.text.length <= 257)
}

function validDraft(value: unknown): value is ReviewDraft {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0
    && typeof value.revision === 'string' && value.revision.length > 0
    && integer(value.seq, 0) && integer(value.turn, 1) && typeof value.path === 'string' && value.path.length > 0
    && (value.side === 'old' || value.side === 'new') && integer(value.start, 1) && integer(value.end, value.start)
    && typeof value.text === 'string' && value.text.length <= 4_000 && value.text.trim().length > 0
    && Array.isArray(value.context) && value.context.length <= 2 && value.context.every(validContext)
}

/**
 * Share one handle and one instance per Session for this plugin generation.
 * @returns renderer-owned snapshots and their per-Session persistence callbacks.
 */
export function createDraftStore(): DraftStore {
  const engine = defineStore<DraftSnapshot, DraftActions>({
    init: () => ({ drafts: [], guards: {}, status: 'ready', hasLocal: false }),
    actions: draftActions,
  })
  const scopes = new Map<string, { instance: ReturnType<typeof engine.create>; persistence: DraftPersistence }>()
  const scope = (key: string) => {
    const previous = scopes.get(key)
    if (previous !== undefined) return previous
    const instance = engine.create()
    const persistence = createDraftPersistence(`dsh.review-comments.v1.${key}`, validDraft, (snapshot) => { instance.store.set(snapshot) })
    const current = { instance: { ...instance, actions: { save: persistence.save, remove: persistence.remove } }, persistence }
    scopes.set(key, current)
    return current
  }
  return { spec: engine.spec, create: (key = '') => scope(key).instance, persistence: key => scope(key).persistence }
}
