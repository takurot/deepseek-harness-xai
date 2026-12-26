import { expect, it, vi } from 'vitest'
import { createBatchOperations, type BatchTarget } from '../src/client/send.ts'
import type { DraftPersistence } from '../src/client/draft-storage.ts'
import type { ReviewDraft } from '../src/client/drafts.ts'

const config = { includeHunkContext: true, maxCommentsPerBatch: 1 }
const draft: ReviewDraft = {
  id: 'd1', revision: 'r1', seq: 6, turn: 1, path: 'a', side: 'new', start: 2, end: 2, text: 'Comment', context: [],
}

function admission(remove: (cohort: readonly Pick<ReviewDraft, 'id' | 'revision'>[]) => void): Pick<DraftPersistence, 'begin' | 'settle'> {
  let captured: readonly Pick<ReviewDraft, 'id' | 'revision'>[] = []
  return { begin: (_seq, cohort) => { captured = cohort; return 'token' }, settle: () => { remove(captured); return true } }
}

it('calls nothing when the scope is missing or the batch exceeds its cap', async () => {
  const ops = createBatchOperations(() => config)
  const remove = vi.fn()
  const resolve = vi.fn(async () => {})
  await ops.submit('A', 6, 1, [draft, { ...draft, id: 'd2' }], resolve, admission(remove))
  expect(resolve).not.toHaveBeenCalled()
  expect(ops.state.getSnapshot().A?.[6]).toBe('tooMany')
  await ops.submit('A', 6, 1, [draft], resolve, admission(remove))
  expect(resolve).toHaveBeenCalledOnce()
  expect(ops.state.getSnapshot().A?.[6]).toBe('notSent')
  expect(remove).not.toHaveBeenCalled()
})

it('preserves drafts on post-call errors and refuses another attempt before acknowledgement', async () => {
  const ops = createBatchOperations(() => config)
  const remove = vi.fn()
  const send = vi.fn(async () => { throw new Error('conversation.send failed: session/agent-busy: refused') })
  const resolve = async (work: (target: BatchTarget) => Promise<void>) => {
    await work({ send, stillCurrent: () => true })
  }
  await ops.submit('A', 6, 1, [draft], resolve, admission(remove))
  await ops.submit('A', 6, 1, [draft], resolve, admission(remove))
  expect(send).toHaveBeenCalledOnce()
  expect(remove).not.toHaveBeenCalled()
  expect(ops.state.getSnapshot().A?.[6]).toBe('uncertain')
  expect(ops.notice.getSnapshot()).toMatchObject({ kind: 'uncertain', turn: 1 })
  expect(ops.state.getSnapshot().B).toBeUndefined()
  ops.acknowledge('A', 6)
  await ops.submit('A', 6, 1, [draft], resolve, admission(remove))
  expect(send).toHaveBeenCalledTimes(2)
})

it('clears only the captured cohort on acceptance and does not use stale actions', async () => {
  const ops = createBatchOperations(() => config)
  const removeA = vi.fn()
  const removeB = vi.fn()
  const a = Promise.withResolvers<undefined>()
  const send = vi.fn(() => a.promise)
  const resolve = async (work: (target: BatchTarget) => Promise<void>) => {
    await work({ send, stillCurrent: () => true })
  }
  const pending = ops.submit('A', 6, 1, [draft], resolve, admission(removeA))
  await ops.submit('A', 6, 1, [draft], resolve, admission(removeA))
  await ops.submit('B', 6, 1, [draft], work => work({ send: async () => {}, stillCurrent: () => false }), admission(removeB))
  expect(ops.state.getSnapshot().A?.[6]).toBe('pending')
  expect(ops.state.getSnapshot().B?.[6]).toBe('acceptedRetained')
  const retry = vi.fn()
  await ops.submit('B', 6, 1, [draft], retry, admission(removeB))
  expect(retry).not.toHaveBeenCalled()
  ops.acknowledge('B', 6)
  expect(ops.state.getSnapshot().B?.[6]).toBeUndefined()
  ops.acknowledge('A', 6)
  expect(ops.state.getSnapshot().A?.[6]).toBe('pending')
  a.resolve(undefined)
  await pending
  expect(send).toHaveBeenCalledOnce()
  expect(removeA).toHaveBeenCalledExactlyOnceWith([{ id: 'd1', revision: 'r1' }])
  expect(removeB).not.toHaveBeenCalled()
  expect(ops.state.getSnapshot().A?.[6]).toBe('accepted')
})


it('dismisses only the current notice', async () => {
  const ops = createBatchOperations(() => config)
  const unavailable = async () => {}
  await ops.submit('A', 6, 1, [draft], unavailable, admission(vi.fn()))
  const first = ops.notice.getSnapshot()!
  await ops.submit('A', 6, 1, [draft], unavailable, admission(vi.fn()))
  const second = ops.notice.getSnapshot()!
  expect(second).toMatchObject({ kind: 'notSent', seq: first.seq + 1 })
  ops.dismiss(first.seq)
  expect(ops.notice.getSnapshot()).toBe(second)
  ops.dismiss(second.seq)
  expect(ops.notice.getSnapshot()).toBeNull()
})

it('never starts a deferred send after its owner is disposed', async () => {
  const ops = createBatchOperations(() => config)
  const resume = Promise.withResolvers<undefined>()
  const send = vi.fn(async () => {})
  const remove = vi.fn()
  const pending = ops.submit('A', 6, 1, [draft], async (work) => {
    await resume.promise
    await work({ send, stillCurrent: () => true })
  }, admission(remove))
  expect(ops.state.getSnapshot().A?.[6]).toBe('pending')
  ops.dispose()
  resume.resolve(undefined)
  await pending
  expect(send).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
  expect(ops.notice.getSnapshot()).toBeNull()
})


it('does not invoke the transport if the durable guard fails to save', async () => {
  const ops = createBatchOperations(() => config)
  const send = vi.fn(async () => {})
  const settle = vi.fn(() => false)
  await ops.submit('A', 6, 1, [draft], work => work({ send, stillCurrent: () => true }), { begin: () => null, settle })
  expect(send).not.toHaveBeenCalled()
  expect(settle).not.toHaveBeenCalled()
  expect(ops.notice.getSnapshot()).toMatchObject({ kind: 'storageBlocked' })
})
