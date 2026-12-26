/** One text-only submission for the selected Turn's review comments. */
import type { ReviewDraft } from './drafts.ts'

/** Validated browser plugin settings affecting prompt assembly. */
export interface ReviewPromptConfig {
  includeHunkContext: boolean
  maxCommentsPerBatch: number
}

/** Admission-independent outcomes of assembling a batch. */
export type Batch = { kind: 'empty' | 'tooMany' | 'tooLarge' } | { kind: 'ready'; text: string }

/** Fixed safe input limit in Unicode code points per comment. */
export const COMMENT_LIMIT = 2_000
const BATCH_BYTES = 64 * 1024

/**
 * Bound the draft without cutting through a surrogate pair.
 * @param text - comment input.
 * @returns the bounded input and whether it was clipped.
 */
export function limitComment(text: string): { text: string; clipped: boolean } {
  let length = 0
  let count = 0
  for (const char of text) {
    if (count++ === COMMENT_LIMIT) return { text: text.slice(0, length), clipped: true }
    length += char.length
  }
  return { text, clipped: false }
}

function entry(draft: ReviewDraft, withContext: boolean): string {
  const range = draft.start === draft.end ? `line ${draft.start}` : `lines ${draft.start}-${draft.end}`
  const body = [`${JSON.stringify(draft.path)} — ${draft.side} ${range}`, ...draft.text.split('\n').map(line => `    ${line}`)]
  if (withContext && draft.context.length > 0) {
    body.push('  Comparison context:')
    const seen = new Map<string, Set<number>>()
    for (const hunk of draft.context) {
      let lines = seen.get(hunk.header)
      if (lines === undefined) {
        lines = new Set()
        seen.set(hunk.header, lines)
        body.push(`    ${hunk.header}`)
      }
      for (const { line, text } of hunk.lines) {
        if (lines.has(line)) continue
        lines.add(line)
        body.push(`    ${line}: ${text}`)
      }
    }
  }
  return body.join('\n')
}

/**
 * Produce one queued text block, or reject the complete batch without consuming any drafts.
 * @param drafts - nonblank drafts in one review, in saved order.
 * @param config - validated settings.
 * @returns one complete prompt, or a refusal.
 */
export function formatBatch(drafts: readonly ReviewDraft[], config: ReviewPromptConfig): Batch {
  const first = drafts[0]
  if (first === undefined) return { kind: 'empty' }
  if (drafts.length > config.maxCommentsPerBatch) return { kind: 'tooMany' }
  const sections = [`Review comments for turn ${first.turn} (comparison event ${first.seq})`]
  const encoder = new TextEncoder()
  let bytes = encoder.encode(sections[0]).byteLength
  for (const draft of drafts) {
    const block = entry(draft, config.includeHunkContext)
    bytes += 2 + encoder.encode(block).byteLength
    if (bytes > BATCH_BYTES) return { kind: 'tooLarge' }
    sections.push(block)
  }
  return { kind: 'ready', text: sections.join('\n\n') }
}
