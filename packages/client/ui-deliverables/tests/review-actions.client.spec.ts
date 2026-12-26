import { expect, it, vi } from 'vitest'
import { lineActions } from '../src/client/review-actions.ts'

it('clips nearby hunk context without splitting a surrogate pair and ignores unrepresented positions', () => {
  const render = vi.fn(() => null)
  const actions = lineActions([
    { kind: 'del', old: 10, new: undefined, text: 'a'.repeat(257) },
    { kind: 'context', old: 11, new: 15, text: `${'b'.repeat(255)}🔍tail` },
  ], '@@ -10,2 +15,1 @@', render)!
  expect(actions('old', 12)).toBeNull()
  expect(actions('new', undefined)).toBeNull()
  expect(render).not.toHaveBeenCalled()
  actions('old', 10)
  expect(render).toHaveBeenCalledExactlyOnceWith({
    side: 'old', line: 10, old: 10, new: undefined,
    context: { header: '@@ -10,2 +15,1 @@', lines: [
      { line: 10, text: `${'a'.repeat(256)}…` }, { line: 11, text: `${'b'.repeat(255)}…` },
    ] },
  })
})
