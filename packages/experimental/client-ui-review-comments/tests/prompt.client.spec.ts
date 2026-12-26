import { describe, expect, it } from 'vitest'
import type { ReviewDraft } from '../src/client/drafts.ts'
import { formatBatch, limitComment } from '../src/client/prompt.ts'

const comment: ReviewDraft = {
  id: 'a', revision: '1', seq: 8, turn: 3, path: 'src/a.ts', side: 'old', start: 2, end: 4, text: 'Check this branch.\nWhy? ',
  context: [{ header: '@@ -1,5 +1,5 @@', lines: [{ line: 2, text: 'if (ready) {' }] }],
}

const second = { ...comment, id: 'b', path: 'notes.md', side: 'new' as const, start: 9, end: 9, text: 'Fix the spelling.' }

describe('review prompt', () => {
  it('describes the historical turn, files, exact sides and inclusive coordinates in one prompt', () => {
    expect(formatBatch([comment, second], { includeHunkContext: false, maxCommentsPerBatch: 2 })).toEqual({
      kind: 'ready', text: [
        'Review comments for turn 3 (comparison event 8)',
        '',
        '"src/a.ts" — old lines 2-4',
        '    Check this branch.',
        '    Why? ',
        '',
        '"notes.md" — new line 9',
        '    Fix the spelling.',
      ].join('\n'),
    })
    const result = formatBatch([comment], { includeHunkContext: true, maxCommentsPerBatch: 1 })
    expect(result.kind).toBe('ready')
    if (result.kind !== 'ready') throw new Error('comment did not fit')
    expect(result.text).toContain('    @@ -1,5 +1,5 @@\n    2: if (ready) {')
  })

  it('rejects an oversized or empty batch without dropping any comments', () => {
    expect(formatBatch([], { includeHunkContext: true, maxCommentsPerBatch: 1 })).toEqual({ kind: 'empty' })
    expect(formatBatch([comment, second], { includeHunkContext: true, maxCommentsPerBatch: 1 })).toEqual({ kind: 'tooMany' })
    const options = { includeHunkContext: false, maxCommentsPerBatch: 1 }
    const multiline = { ...second, path: '多'.repeat(22_000) + '\nfile' }
    expect(formatBatch([multiline], options)).toEqual({ kind: 'tooLarge' })
  })

  it('deduplicates overlapping endpoint context and does not add a heading to a context-free draft', () => {
    const context = comment.context[0]!
    const secondEndpoint = { ...context, lines: [...context.lines, { line: 3, text: 'run()' }] }
    const result = formatBatch([{ ...comment, context: [context, secondEndpoint] }, { ...second, context: [] }], {
      includeHunkContext: true, maxCommentsPerBatch: 2,
    })
    if (result.kind !== 'ready') throw new Error('two comments should fit')
    expect(result.text.match(/Comparison context:/gu)).toHaveLength(1)
    expect(result.text.match(/@@ -1,5 \+1,5 @@/gu)).toHaveLength(1)
    expect(result.text.match(/2: if \(ready\)/gu)).toHaveLength(1)
    expect(result.text).toContain('    3: run()')
  })

  it('clips pasted Unicode text without splitting a surrogate pair', () => {
    const limit = '🔍'.repeat(2_000)
    expect(limitComment(limit)).toEqual({ text: limit, clipped: false })
    expect(limitComment(`${limit}\n中文`)).toEqual({ text: limit, clipped: true })
  })
})
