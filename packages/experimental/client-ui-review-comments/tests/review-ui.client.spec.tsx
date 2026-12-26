// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { SlotTestRuntime, usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { IConversation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { apply as hostApply } from '../src/index.ts'
import { apply, inject } from '../src/client/index.ts'
import type { ReviewBatchInteraction } from '../src/client/ReviewActions.tsx'
import type { Line } from '../src/client/selection.ts'

usePinnedBrowserLanguages('en-US')

const first: Line = {
  seq: 8, turn: 3, path: 'src/a.ts', side: 'old', line: 4, old: 4, new: 7,
  context: { header: '@@ -1,4 +4,4 @@', lines: [{ line: 4, text: 'last' }] },
}
const summary = { seq: first.seq, turn: first.turn }

async function fixture(send = vi.fn<IConversation['send']>(async () => {}), reason?: 'changed before retain' | 'replaced during retain' | 'conversation absent') {
  const runtime = await SlotTestRuntime.create()
  onTestFinished(() => runtime.dispose())
  const root = runtime.ctx
  const unexpected = () => { throw new Error('Review should only call conversation.send') }
  root.provide('conversation', {
    send,
    input: { for: unexpected, requestDraftInitialization: unexpected },
    blocks: { set: unexpected, storeFor: unexpected, forget: unexpected },
    updateQueue: unexpected, cancel: unexpected, loadOlder: unexpected,
  })
  const locale = new LocaleRuntime(root)
  root.provide('locale', locale)
  runtime.slots.installLocale(locale)
  const mounted = root.plugin({ apply, inject })
  await mounted.await()
  await runtime.declare({
    'deliverables.review.actions': { kind: 'list', scope: 'session' },
    'deliverables.review.line.action': { kind: 'list', scope: 'session' },
    'shell.overlay': { kind: 'list', scope: 'root' },
  })
  const id = await runtime.sessions.add({ id: 'review-unit' })
  const session = runtime.sessions.retain(id)
  await session.ready
  if (reason === 'conversation absent') {
    const get = session.binding.ctx.get.bind(session.binding.ctx)
    vi.spyOn(session.binding.ctx, 'get').mockImplementation((key) => {
      if (key === 'conversation') return undefined
      const service: unknown = get(key)
      return service
    })
  }
  const batch = runtime.renderSlot('deliverables.review.actions', summary, { session })
  const line = runtime.renderSlot('deliverables.review.line.action', first, { session })
  const overlay = runtime.renderSlot('shell.overlay', {})
  await runtime.flush()
  expect(runtime.slots.entries('deliverables.review.line.action')).toHaveLength(1)
  return { runtime, batch, line, overlay, id, mounted, send }
}

afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

it('registers after the owner declares the slots and retracts the whole feature on disposal', async () => {
  hostApply()
  const h = await fixture()
  expect(h.line.view.getByRole('button', { name: 'Comment on Old line 4' })).toBeTruthy()
  expect(h.batch.view.getByRole('button', { name: 'Send review comments' })).toHaveProperty('disabled', true)
  expect(h.overlay.view.queryByText('Review comments sent.')).toBeNull()
  await act(async () => { await h.mounted.dispose() })
  expect(h.line.view.queryByRole('button')).toBeNull()
  expect(h.batch.view.queryByRole('button')).toBeNull()
  expect(h.runtime.slots.entries('shell.overlay')).toHaveLength(0)
})

it('selects, edits, reloads the row marker, removes and submits a range through the scoped conversation', async () => {
  const h = await fixture()
  const { view } = h.batch
  const openLine = () => fireEvent.click(h.line.view.getByRole('button'))
  const editor = () => view.getByRole('textbox', { name: 'Review comment' })
  const send = () => view.getByRole('button', { name: 'Send review comments' })
  openLine()
  fireEvent.click(view.getByRole('button', { name: 'Select a range' }))
  expect(view.getByRole('status').textContent).toContain('Choose the other end')
  h.line.update({ ...first, path: 'src/b.ts' })
  openLine()
  expect(view.getByRole('alert').textContent).toContain('original file')
  fireEvent.click(view.getByRole('button', { name: 'Cancel range' }))
  expect(view.queryByRole('alert')).toBeNull()
  h.line.update(first)
  openLine()
  fireEvent.click(view.getByRole('button', { name: 'Select a range' }))
  h.line.update({ ...first, line: 2, old: 2, new: undefined })
  openLine()
  fireEvent.change(editor(), { target: { value: ' ' } })
  expect(view.getByText('Review comments (0)')).toBeTruthy()
  fireEvent.change(editor(), { target: { value: '🔍'.repeat(2_001) } })
  expect(view.getByRole('status').textContent).toContain('shortened')
  fireEvent.change(editor(), { target: { value: ' ' } })
  expect(view.getByText('Review comments (0)')).toBeTruthy()
  fireEvent.change(editor(), { target: { value: 'Describe the range' } })
  fireEvent.keyDown(editor(), { key: 'Tab' })
  expect(editor()).toHaveProperty('value', 'Describe the range')
  fireEvent.keyDown(editor(), { key: 'Escape' })
  expect(view.queryByRole('textbox')).toBeNull()
  expect(h.line.view.getByRole('button', { name: 'View comment on Old line 2' })).toBeTruthy()
  openLine()
  expect(editor()).toHaveProperty('value', 'Describe the range')
  fireEvent.click(view.getByRole('button', { name: 'Done' }))
  view.getByText('Review comments (1)').closest('details')!.open = true
  fireEvent.click(view.getByRole('button', { name: /Edit comment at/ }))
  fireEvent.change(editor(), { target: { value: '\n ' } })
  expect(view.getByText('Review comments (0)')).toBeTruthy()
  fireEvent.change(editor(), { target: { value: 'Describe this revision' } })
  fireEvent.click(view.getByRole('button', { name: 'Done' }))
  fireEvent.click(view.getByRole('button', { name: /Remove comment at/ }))
  expect(send()).toHaveProperty('disabled', true)
  openLine()
  fireEvent.change(editor(), { target: { value: 'Describe line two' } })
  fireEvent.click(view.getByRole('button', { name: 'Done' }))
  await act(async () => { fireEvent.click(send()) })
  expect(h.send).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('"src/a.ts" — old line 2'))
  expect(view.getByText('Review comments (0)')).toBeTruthy()
  const notice = screen.getByText('Review comments sent.')
  await waitFor(() => { expect(notice.isConnected).toBe(false) }, { timeout: 6500 })
}, 8000)

it('reports uncertain receipt, keeps the cohort and requires explicit acknowledgement', async () => {
  const reply = Promise.withResolvers<undefined>()
  const h = await fixture(vi.fn<IConversation['send']>(() => reply.promise))
  fireEvent.click(h.line.view.getByRole('button'))
  fireEvent.change(h.batch.view.getByRole('textbox'), { target: { value: 'Keep this draft' } })
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' }))
  expect(h.batch.view.getByRole('button', { name: 'Sending review comments…' })).toHaveProperty('disabled', true)
  await waitFor(() => { expect(h.send).toHaveBeenCalledOnce() })
  await act(async () => { reply.reject(new Error('receipt lost')) })
  expect(h.batch.view.getByRole('alert').textContent).toContain('Could not confirm delivery')
  expect(screen.getAllByText(/Could not confirm delivery/)).toHaveLength(2)
  expect(h.batch.view.getByRole('textbox')).toHaveProperty('value', 'Keep this draft')
  expect(h.batch.view.getByRole('button', { name: 'Send review comments' })).toHaveProperty('disabled', true)
  fireEvent.click(h.batch.view.getByRole('button', { name: 'I checked the queue and conversation' }))
  expect(h.batch.view.getByRole('button', { name: 'Send review comments' })).toHaveProperty('disabled', false)
  expect(h.send).toHaveBeenCalledOnce()
})

it('shows recovery and unwritable settings, rejects bad input and applies one pair', async () => {
  localStorage.setItem('dsh.review-comments.preferences.v1', 'null')
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  const h = await fixture()
  const { view } = h.batch
  const disclosure = view.getByText('Review comment settings')
  fireEvent.click(disclosure)
  const input = await view.findByRole('textbox', { name: 'Maximum comments per message' })
  expect(input).toHaveProperty('value', '50')
  expect(view.getByText('Unreadable settings were reset to defaults.')).toBeTruthy()
  expect(view.getByText(/cannot be saved in this browser/)).toBeTruthy()
  const form = input.closest('form')!
  fireEvent.change(input, { target: { value: '0' } })
  fireEvent.submit(form)
  expect(view.getByText(/Enter a whole number/)).toBeTruthy()
  expect(document.activeElement).toBe(input)
  fireEvent.click(view.getByRole('switch', { name: 'Include hunk context' }))
  fireEvent.change(input, { target: { value: '2' } })
  fireEvent.submit(form)
  expect(view.queryByText(/Enter a whole number/)).toBeNull()
  expect(view.queryByText(/reset to defaults/)).toBeNull()
  expect(view.getByText(/cannot be saved in this browser/)).toBeTruthy()
  expect(write).toHaveBeenLastCalledWith('dsh.review-comments.preferences.v1', '{"version":1,"includeHunkContext":false,"maxCommentsPerBatch":2}')
  fireEvent.click(disclosure)
  await waitFor(() => { expect(view.queryByRole('textbox')).toBeNull() })
  fireEvent.click(disclosure)
  expect(await view.findByRole('textbox')).toHaveProperty('value', '2')
})

it.each([
  'changed before retain', 'replaced during retain', 'conversation absent',
] as const)(
  'does not send or remove comments when its Session target is %s', async (reason) => {
    const h = await fixture(undefined, reason)
    fireEvent.click(h.line.view.getByRole('button'))
    fireEvent.change(h.batch.view.getByRole('textbox'), { target: { value: 'Do not route this elsewhere' } })
    if (reason === 'changed before retain') vi.spyOn(h.runtime.sessions, 'binding').mockReturnValue(undefined)
    if (reason === 'replaced during retain') {
      const other = await h.runtime.sessions.add({ id: 'other-generation' })
      const useOriginal = h.runtime.sessions.using.bind(h.runtime.sessions)
      vi.spyOn(h.runtime.sessions, 'using').mockImplementation((_target, options, callback) => useOriginal(other, options, callback))
    }
    await act(async () => { fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' })) })
    expect(h.send).not.toHaveBeenCalled()
    expect(h.batch.view.getByRole('alert').textContent).toContain('Comments were not sent')
    expect(h.batch.view.getByRole('textbox')).toHaveProperty('value', 'Do not route this elsewhere')
  },
)


it('rejects an action handle assembled after its owning scope is gone', async () => {
  const h = await fixture()
  const registered = h.runtime.slots.entries('deliverables.review.actions')[0]!
  const binding = vi.spyOn(h.runtime.sessions, 'binding').mockReturnValue(undefined)
  const injectActions = registered.inject as (id: typeof h.id) => Pick<ReviewBatchInteraction, 'submit'>
  const interaction = injectActions(h.id)
  binding.mockRestore()
  await act(async () => {
    interaction.submit(8, 3, [
      { id: 'd', revision: 'r', seq: 8, turn: 3, path: 'src/a.ts', side: 'old', start: 4, end: 4, text: 'Do not reroute', context: [] },
    ])
  })
  expect(h.send).not.toHaveBeenCalled()
  expect(localStorage.getItem(draftKey)).toBeNull()
  expect(h.batch.view.getByRole('alert').textContent).toContain('Comments were not sent')
})


it('keeps no gutter tab stops, supports navigation and restores focus to a visible fallback', async () => {
  const h = await fixture()
  const host = h.line.container.closest('[data-slot="root"]')!
  const row = () => h.line.view.getByRole('button')
  const launcher = h.batch.view.getByRole('button', { name: 'Navigate comment lines' })
  const textarea = () => h.batch.view.getByRole('textbox', { name: 'Review comment' })
  fireEvent.keyDown(row(), { key: 'ArrowUp' })
  expect(document.activeElement).not.toBe(row())
  host.setAttribute('data-changes-review', '')
  expect(row()).toHaveProperty('tabIndex', -1)
  fireEvent.click(launcher)
  expect(document.activeElement).toBe(row())
  for (const key of ['Home', 'End', 'ArrowUp', 'ArrowDown']) {
    fireEvent.keyDown(row(), { key })
    expect(document.activeElement).toBe(row())
  }
  fireEvent.keyDown(row(), { key: 'Tab' })
  expect(document.activeElement).toBe(row())
  fireEvent.keyDown(row(), { key: 'Escape' })
  expect(document.activeElement).toBe(launcher)
  fireEvent.click(row(), { detail: 1 })
  expect(document.activeElement).not.toBe(textarea())
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Select a range' }), { detail: 1 })
  expect(document.activeElement).toBe(launcher)
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Cancel range' }))
  fireEvent.click(row(), { detail: 0 })
  expect(document.activeElement).toBe(textarea())
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Select a range' }), { detail: 0 })
  expect(document.activeElement).toBe(row())
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Cancel range' }))
  expect(document.activeElement).toBe(row())
  fireEvent.click(row(), { detail: 0 })
  expect(document.activeElement).toBe(textarea())
  h.line.update({ ...first, path: 'src/other.ts' })
  fireEvent.keyDown(textarea(), { key: 'Escape' })
  expect(document.activeElement).toBe(launcher)
})


const draftKey = 'dsh.review-comments.v1.review-unit'

function writeComment(h: Awaited<ReturnType<typeof fixture>>, text: string): void {
  fireEvent.click(h.line.view.getByRole('button', { name: /comment on/i }))
  fireEvent.change(h.batch.view.getByRole('textbox', { name: 'Review comment' }), { target: { value: text } })
}

async function remount(h: Awaited<ReturnType<typeof fixture>>): Promise<void> {
  await act(async () => {
    await h.mounted.dispose()
    await h.runtime.ctx.plugin({ apply, inject }).await()
  })
  await h.runtime.flush()
}

it('keeps the preflight guard through Cordis detach, remount and late receipt', async () => {
  const receipt = Promise.withResolvers<undefined>()
  const h = await fixture(vi.fn<IConversation['send']>(() => receipt.promise))
  writeComment(h, 'Accepted by Host while the receipt is held')
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' }))
  await waitFor(() => { expect(h.send).toHaveBeenCalledOnce() })
  await remount(h)
  const send = h.batch.view.getByRole('button', { name: 'Send review comments' })
  expect(send).toHaveProperty('disabled', true)
  expect(h.batch.view.getByRole('alert').textContent).toContain('Could not confirm delivery')
  const before = localStorage.getItem(draftKey)
  await act(async () => { receipt.resolve(undefined) })
  expect(localStorage.getItem(draftKey)).toBe(before)
  expect(send).toHaveProperty('disabled', true)
  expect(h.send).toHaveBeenCalledOnce()
})

it('blocks duplicate sending after receipt when clearing the durable drafts hits quota', async () => {
  const receipt = Promise.withResolvers<undefined>()
  const h = await fixture(vi.fn<IConversation['send']>(() => receipt.promise))
  writeComment(h, 'Retain this if durable cleanup fails')
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' }))
  await waitFor(() => { expect(h.send).toHaveBeenCalledOnce() })
  const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  await act(async () => { receipt.resolve(undefined) })
  expect(h.batch.view.getAllByRole('alert').some(element => element.textContent?.includes('accepted, but'))).toBe(true)
  writes.mockRestore()
  await remount(h)
  expect(h.batch.view.getByText('Review comments (1)')).toBeTruthy()
  expect(h.batch.view.getByRole('button', { name: 'Send review comments' })).toHaveProperty('disabled', true)
  expect(h.send).toHaveBeenCalledOnce()
})

it('does not overwrite malformed drafts until explicit reset and preserves the typed draft', async () => {
  localStorage.setItem(draftKey, '{malformed')
  const h = await fixture()
  writeComment(h, 'This was typed while recovery was required')
  expect(localStorage.getItem(draftKey)).toBe('{malformed')
  expect(h.batch.view.getByRole('alert').textContent).toMatch(/saved.*damaged/i)
  h.batch.view.getByText('Reset damaged saved drafts').closest('details')!.open = true
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Confirm reset of damaged drafts' }))
  expect(h.batch.view.getByRole('textbox', { name: 'Review comment' })).toHaveProperty('value', 'This was typed while recovery was required')
  expect(localStorage.getItem(draftKey)).toContain('This was typed while recovery was required')
})

it('does not write while storage is unreadable and restores a prior guard without wiping typed text', async () => {
  const existing = JSON.stringify({ version: 2, drafts: [], guards: { 8: { token: 'old-token', cohort: [] } } })
  localStorage.setItem(draftKey, existing)
  const get = localStorage.getItem.bind(localStorage)
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function(this: Storage, key: string) {
    if (key === draftKey) throw new Error('denied')
    return get(key)
  })
  const written = vi.spyOn(Storage.prototype, 'setItem')
  const h = await fixture()
  writeComment(h, 'In-memory text')
  expect(written).not.toHaveBeenCalled()
  expect(h.batch.view.queryByText('Reset damaged saved drafts')).toBeNull()
  expect(h.batch.view.getByRole('button', { name: 'Send review comments' })).toHaveProperty('disabled', true)
  expect(h.send).not.toHaveBeenCalled()
  read.mockRestore()
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Retry reading saved drafts' }))
  expect(written).not.toHaveBeenCalled()
  expect(localStorage.getItem(draftKey)).toBe(existing)
  expect(h.batch.view.getByRole('textbox', { name: 'Review comment' })).toHaveProperty('value', 'In-memory text')
  expect(h.batch.view.getByText(/Could not confirm delivery/)).toBeTruthy()
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Apply local edits' }))
  expect(JSON.parse(localStorage.getItem(draftKey)!)).toMatchObject({ guards: { 8: { token: 'old-token' } } })
})

it('cannot settle an obsolete token over the currently saved guard', async () => {
  const receipt = Promise.withResolvers<undefined>()
  const h = await fixture(vi.fn<IConversation['send']>(() => receipt.promise))
  writeComment(h, 'Original text')
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' }))
  await waitFor(() => { expect(h.send).toHaveBeenCalledOnce() })
  const saved = JSON.parse(localStorage.getItem(draftKey)!) as { guards: Record<string, { token: string }> }
  saved.guards = { 8: { ...saved.guards?.[8], token: 'other-token' } }
  localStorage.setItem(draftKey, JSON.stringify(saved))
  await act(async () => { receipt.resolve(undefined) })
  expect(JSON.parse(localStorage.getItem(draftKey)!)).toMatchObject({ guards: { 8: { token: 'other-token' } } })
  expect(h.batch.view.getByRole('button', { name: 'Send review comments' })).toHaveProperty('disabled', true)
})


it('discards one session’s unsaved edits without attempting a write', async () => {
  const h = await fixture()
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  writeComment(h, 'In memory only')
  expect(h.batch.view.getByText('These edits are only in memory.')).toBeTruthy()
  expect(write).toHaveBeenCalledOnce()
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Discard local edits' }))
  expect(write).toHaveBeenCalledOnce()
  expect(h.batch.view.getByRole('textbox', { name: 'Review comment' })).toHaveProperty('value', '')
})

it('fences acknowledgment and recovery callbacks captured before unplugging', async () => {
  const h = await fixture(vi.fn<IConversation['send']>(async () => { throw new Error('receipt missing') }))
  writeComment(h, 'Guarded first copy')
  await act(async () => { fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' })) })
  const registration = h.runtime.slots.entries('deliverables.review.actions')[0]!
  const injectActions = registration.inject as (id: typeof h.id) => Pick<ReviewBatchInteraction, 'recoverDrafts' | 'acknowledge'>
  const read = JSON.parse(localStorage.getItem(draftKey)!) as { guards: Record<string, { token: string }> }
  const oldToken = read.guards[8]!.token
  const stale = injectActions(h.id)
  await remount(h)
  const before = localStorage.getItem(draftKey)
  await act(async () => { stale.recoverDrafts('retry'); stale.acknowledge(8, oldToken) })
  expect(localStorage.getItem(draftKey)).toBe(before)
  expect(h.batch.view.getByRole('button', { name: 'Send review comments' })).toHaveProperty('disabled', true)
  const current = h.runtime.slots.entries('deliverables.review.actions')[0]!.inject as typeof injectActions
  await act(async () => { current(h.id).acknowledge(8, 'obsolete') })
  expect(localStorage.getItem(draftKey)).toBe(before)
})


it('can save the memory-only edit after the older receipt removes its exact base revision', async () => {
  const receipt = Promise.withResolvers<undefined>()
  const h = await fixture(vi.fn<IConversation['send']>(() => receipt.promise))
  writeComment(h, 'First revision sent')
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' }))
  await waitFor(() => { expect(h.send).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('First revision sent')) })
  const before = localStorage.getItem(draftKey)
  const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota') })
  fireEvent.change(h.batch.view.getByRole('textbox', { name: 'Review comment' }), { target: { value: 'Newer revision in memory' } })
  expect(h.batch.view.getByText('These edits are only in memory.')).toBeTruthy()
  expect(localStorage.getItem(draftKey)).toBe(before)
  fail.mockRestore()
  await act(async () => { receipt.resolve(undefined) })
  expect(JSON.parse(localStorage.getItem(draftKey)!)).toEqual({ version: 2, drafts: [], guards: {} })
  expect(h.batch.view.getByRole('textbox', { name: 'Review comment' })).toHaveProperty('value', 'Newer revision in memory')
  fireEvent.click(h.batch.view.getByRole('button', { name: 'Apply local edits' }))
  expect(h.batch.view.queryByText('These edits are only in memory.')).toBeNull()
  const saved: unknown = JSON.parse(localStorage.getItem(draftKey)!)
  expect(saved).toMatchObject({ guards: {}, drafts: [{ text: 'Newer revision in memory' }] })
  await remount(h)
  fireEvent.click(h.line.view.getByRole('button', { name: /View comment on/ }))
  expect(h.batch.view.getByRole('textbox', { name: 'Review comment' })).toHaveProperty('value', 'Newer revision in memory')
  expect(h.send).toHaveBeenCalledOnce()
})


it('edits and sends on HTTP origins without native randomUUID', async () => {
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => { throw new Error('Unavailable outside secure contexts') })
  const h = await fixture()
  writeComment(h, 'Review this line on a LAN browser')
  expect(h.batch.view.getByText('Review comments (1)')).toBeTruthy()
  await act(async () => { fireEvent.click(h.batch.view.getByRole('button', { name: 'Send review comments' })) })
  expect(h.send).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Review this line on a LAN browser'))
})
