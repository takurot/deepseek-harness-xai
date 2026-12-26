import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDraftStore, type ReviewDraft } from '../src/client/drafts.ts'

const draft: ReviewDraft = {
  id: 'one', revision: 'initial', seq: 8, turn: 3, path: 'src/a.ts', side: 'old',
  start: 2, end: 4, text: 'Explain this branch', context: [],
}

function storage() {
  const stored = new Map<string, string>()
  const io = {
    getItem: vi.fn((key: string) => stored.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { stored.set(key, value) }),
  }
  vi.stubGlobal('localStorage', io)
  return Object.assign(stored, io)
}

afterEach(() => { vi.unstubAllGlobals() })

describe('review comment storage', () => {
  it.each(['null', '3', '"damaged"', 'true', '[]'])('recovers the %s root before writing and reloads the new draft', (raw) => {
    const persisted = storage()
    const other = createDraftStore().create('B')
    other.actions.save(draft)
    persisted.set('dsh.review-comments.v1.A', raw)
    const store = createDraftStore()
    const recovered = store.create('A')
    expect(recovered.getSnapshot()).toMatchObject({ status: 'damaged', drafts: [] })
    recovered.actions.save(draft)
    expect(persisted.get('dsh.review-comments.v1.A')).toBe(raw)
    store.persistence('A').reset()
    const reopened = createDraftStore().create('A')
    expect(reopened.getSnapshot()).toMatchObject({ status: 'ready', drafts: [draft] })
    expect(JSON.parse(persisted.get('dsh.review-comments.v1.A')!)).toMatchObject({ version: 2, drafts: [draft] })
    expect(other.getSnapshot().drafts).toEqual([draft])
  })

  it('rehydrates bounded endpoint context and recovers a malformed context envelope', () => {
    const persisted = storage()
    const context = [{ header: '@@ -1,4 +1,4 @@', lines: [{ line: 2, text: 'before' }] }]
    const scoped = createDraftStore().create('A')
    scoped.actions.save({ ...draft, context, side: 'new' })
    expect(createDraftStore().create('A').getSnapshot().drafts[0]?.context).toEqual(context)
    persisted.set('dsh.review-comments.v1.A', JSON.stringify({ version: 1, drafts: [{
      ...draft, context: [{ ...context[0], lines: [{ line: 2, text: 'x'.repeat(258) }] }],
    }] }))
    expect(createDraftStore().create('A').getSnapshot().drafts).toEqual([])
    expect(createDraftStore().create('A').getSnapshot().status).toBe('damaged')
  })

  it('removes only the exact revisions admitted and preserves other turn or Session drafts', () => {
    storage()
    const store = createDraftStore()
    const a = store.create('A')
    a.actions.save(draft)
    a.actions.save({ ...draft, id: 'other-turn', seq: 9, turn: 4 })
    const b = store.create('B')
    b.actions.save(draft)
    a.actions.save({ ...draft, revision: 'edited' })
    a.actions.remove([draft])
    expect(a.getSnapshot().drafts.map(item => item.revision)).toEqual(['edited', 'initial'])
    a.actions.remove([{ id: draft.id, revision: 'edited' }])
    expect(createDraftStore().create('A').getSnapshot().drafts.map(item => item.id)).toEqual(['other-turn'])
    expect(b.getSnapshot().drafts).toEqual([draft])
  })
})


const key = 'dsh.review-comments.v1.A'

it.each([
  [], { '-1': { token: 't', cohort: [] } }, { '01': { token: 't', cohort: [] } },
  { '9007199254740992': { token: 't', cohort: [] } }, { 8: null },
  { 8: { token: 3, cohort: [] } }, { 8: { token: '', cohort: [] } },
  { 8: { token: 't', cohort: 2 } }, { 8: { token: 't', cohort: [null] } },
  { 8: { token: 't', cohort: [{ id: 1, revision: 'r' }] } },
  { 8: { token: 't', cohort: [{ id: '', revision: 'r' }] } },
  { 8: { token: 't', cohort: [{ id: 'd', revision: 1 }] } },
  { 8: { token: 't', cohort: [{ id: 'd', revision: '' }] } },
])('keeps a malformed guard envelope until the owner explicitly resets it (%j)', (guards) => {
  const io = storage()
  const saved = JSON.stringify({ version: 2, drafts: [], guards })
  io.set(key, saved)
  const owner = createDraftStore()
  expect(owner.create('A').getSnapshot().status).toBe('damaged')
  const controls = owner.persistence('A')
  expect(controls.begin(8, [draft])).toBeNull()
  expect(controls.acknowledge(8, 't')).toBe(false)
  expect(io.get(key)).toBe(saved)
})

it('applies compatible edits only by explicit request after a write failure and keeps other guards', () => {
  const io = storage()
  const owner = createDraftStore()
  const state = owner.create('A')
  const controls = owner.persistence('A')
  state.actions.save(draft)
  const token = controls.begin(8, [draft])!
  expect(controls.begin(8, [draft])).toBeNull()
  expect(controls.acknowledge(8, 'stale')).toBe(false)
  io.setItem.mockImplementationOnce(() => { throw new Error('quota') })
  state.actions.save({ ...draft, revision: 'local', text: 'Unsaved changes' })
  state.actions.save({ ...draft, revision: 'later', text: 'Newer unsaved changes' })
  expect(state.getSnapshot()).toMatchObject({ status: 'writeFailed', hasLocal: true })
  const before = io.get(key)
  controls.retry()
  expect(controls.begin(9, [draft])).toBeNull()
  expect(io.get(key)).toBe(before)
  controls.applyLocal()
  expect(state.getSnapshot()).toMatchObject({ guards: { 8: { token } }, status: 'ready', hasLocal: false })
  expect(JSON.parse(io.get(key)!)).toMatchObject({ drafts: [{ revision: 'later' }] })
  expect(controls.settle(8, token)).toBe(true)
  expect(state.getSnapshot().drafts).toHaveLength(1)
})

it('retries stale reads without erasing memory edits and detects incompatible draft revisions', () => {
  const io = storage()
  const owner = createDraftStore()
  const state = owner.create('A')
  const controls = owner.persistence('A')
  state.actions.save(draft)
  io.getItem.mockImplementationOnce(() => { throw new Error('denied') })
  state.actions.remove([draft])
  expect(state.getSnapshot()).toMatchObject({ status: 'unreadable', drafts: [] })
  controls.applyLocal()
  controls.reset()
  expect(state.getSnapshot().status).toBe('unreadable')
  io.delete(key)
  controls.retry()
  expect(state.getSnapshot().drafts).toEqual([])
  io.set(key, JSON.stringify({ version: 1, drafts: [{ ...draft, revision: 'external' }] }))
  controls.retry()
  const before = io.get(key)
  controls.applyLocal()
  expect(state.getSnapshot()).toMatchObject({ status: 'localConflict', hasLocal: true })
  expect(io.get(key)).toBe(before)
  controls.discardLocal()
  expect(state.getSnapshot().drafts[0]?.revision).toBe('external')
})

it('does not reset changed damaged bytes or overwrite when the next read fails', () => {
  const io = storage()
  io.set(key, '{old')
  const owner = createDraftStore()
  const state = owner.create('A')
  const controls = owner.persistence('A')
  io.set(key, '{changed')
  controls.reset()
  expect(io.get(key)).toBe('{changed')
  expect(state.getSnapshot().status).toBe('storageChanged')
  controls.retry()
  io.getItem.mockImplementationOnce(() => { throw new Error('denied') })
  controls.reset()
  expect(io.get(key)).toBe('{changed')
  expect(state.getSnapshot().status).toBe('unreadable')
})

it('reports refusal when a preflight guard could not commit', () => {
  const io = storage()
  const owner = createDraftStore()
  const state = owner.create('A')
  state.actions.save(draft)
  const before = io.get(key)
  io.setItem.mockImplementationOnce(() => { throw new Error('quota') })
  expect(owner.persistence('A').begin(8, [draft])).toBeNull()
  expect(io.get(key)).toBe(before)
  expect(state.getSnapshot().status).toBe('writeFailed')
})


it.each(['replaced', 'removed'] as const)('does not rebase a local edit when another writer %s its base', (interference) => {
  const io = storage()
  const owner = createDraftStore()
  const state = owner.create('A')
  const controls = owner.persistence('A')
  const other = { ...draft, id: 'other', seq: 9 }
  state.actions.save(draft)
  state.actions.save(other)
  const otherGuard = controls.begin(9, [other])!
  const token = controls.begin(8, [draft])!
  io.setItem.mockImplementationOnce(() => { throw new Error('quota') })
  state.actions.save({ ...draft, revision: 'memory edit' })
  const saved = JSON.parse(io.get(key)!) as { drafts: ReviewDraft[] }
  saved.drafts = interference === 'replaced' ? [{ ...draft, revision: 'external' }, other] : [other]
  io.set(key, JSON.stringify(saved))
  expect(controls.settle(8, token)).toBe(false)
  controls.retry()
  expect(controls.settle(8, token)).toBe(true)
  const after = io.get(key)
  controls.applyLocal()
  expect(state.getSnapshot()).toMatchObject({ status: 'localConflict', hasLocal: true, guards: { 9: { token: otherGuard } } })
  expect(io.get(key)).toBe(after)
  const reopened = createDraftStore().create('A').getSnapshot()
  expect(reopened.drafts).toEqual(saved.drafts)
  expect(reopened.guards[8]).toBeUndefined()
  expect(reopened.guards[9]?.token).toBe(otherGuard)
})

it('does not rebase memory edits or clear the guard when receipt cleanup also fails', () => {
  const io = storage()
  const owner = createDraftStore()
  const state = owner.create('A')
  const controls = owner.persistence('A')
  state.actions.save(draft)
  const token = controls.begin(8, [draft])!
  const before = io.get(key)
  io.setItem.mockImplementationOnce(() => { throw new Error('write quota') })
  const newer = { ...draft, revision: 'newer' }
  state.actions.save(newer)
  io.setItem.mockImplementationOnce(() => { throw new Error('cleanup quota') })
  expect(controls.settle(8, token)).toBe(false)
  expect(io.get(key)).toBe(before)
  expect(createDraftStore().create('A').getSnapshot()).toMatchObject({ drafts: [draft], guards: { 8: { token } } })
  controls.retry()
  controls.applyLocal()
  expect(createDraftStore().create('A').getSnapshot()).toMatchObject({ drafts: [newer], guards: { 8: { token } } })
})
