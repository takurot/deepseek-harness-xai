import { expect, it, vi } from 'vitest'
import { createPreferences, parseLimit } from '../src/client/preferences.ts'

it('persists one validated set of preferences and restores it on reload', () => {
  let raw: string | null = null
  const io = { read: () => raw, write: (next: string) => { raw = next } }
  const preferences = createPreferences(io)
  expect(preferences.state.getSnapshot().value).toEqual({ includeHunkContext: true, maxCommentsPerBatch: 50 })
  expect(preferences.apply(false, '0')).toBe(false)
  expect(raw).toBeNull()
  expect(preferences.apply(false, '2')).toBe(true)
  expect(createPreferences(io).state.getSnapshot()).toEqual({
    value: { includeHunkContext: false, maxCommentsPerBatch: 2 }, recovered: false, unsaved: false,
  })
})

it.each(['bad JSON', 'null', '[]', '{"version":2}', '{"version":1,"includeHunkContext":true,"maxCommentsPerBatch":0}'])('recovers invalid saved preferences: %s', (raw) => {
  const write = vi.fn<(next: string) => void>()
  const preferences = createPreferences({ read: () => raw, write })
  expect(preferences.state.getSnapshot()).toEqual({
    value: { includeHunkContext: true, maxCommentsPerBatch: 50 }, recovered: true, unsaved: false,
  })
  expect(write).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ version: 1, includeHunkContext: true, maxCommentsPerBatch: 50 }))
})

it('makes read and write failures visible without rolling back usable edits', () => {
  const write = vi.fn().mockImplementationOnce(() => { throw new Error('quota') })
  const preferences = createPreferences({ read: () => { throw new Error('unavailable') }, write })
  expect(preferences.state.getSnapshot().unsaved).toBe(true)
  expect(preferences.apply(false, '2')).toBe(true)
  expect(preferences.state.getSnapshot()).toMatchObject({ value: { maxCommentsPerBatch: 2 }, unsaved: true })
  expect(preferences.apply(true, '5')).toBe(true)
  expect(preferences.state.getSnapshot().unsaved).toBe(false)
})

it('accepts exactly a positive, safe decimal integer', () => {
  expect(parseLimit('1')).toBe(1)
  expect(parseLimit(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER)
  for (const value of ['', '0', '-1', '1.5', '1e2', 'Infinity', ' ', '2\n', String(Number.MAX_SAFE_INTEGER + 1)]) {
    expect(parseLimit(value)).toBeUndefined()
  }
})
