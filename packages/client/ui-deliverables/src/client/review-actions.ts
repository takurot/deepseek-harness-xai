/** Row and batch extension positions for a Turn comparison, not the current file. */
import type { ReactNode } from 'react'
import type { DiffRow } from './FileDiff.tsx'

/** The review tab's immutable comparison address within the enclosing Session. */
export interface ReviewComparisonOwner {
  readonly seq: number
  readonly turn: number
}

/** Bounded lines from one side of the exact hunk in the comparison. */
export interface ReviewLineContext {
  readonly header: string
  readonly lines: readonly { readonly line: number; readonly text: string }[]
}

/** A real, rendered line; context lines expose an independent position on each side. */
export interface ReviewLineOwner extends ReviewComparisonOwner {
  readonly path: string
  readonly side: 'old' | 'new'
  readonly line: number
  readonly old: number | undefined
  readonly new: number | undefined
  readonly context: ReviewLineContext
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** Compact gutter contributions, once for each rendered side with a real line number. */
    'deliverables.review.line.action': { kind: 'list'; scope: 'session'; owner: ReviewLineOwner }
    /** Review-wide contributions, including when the selected file has no text comparison. */
    'deliverables.review.actions': { kind: 'list'; scope: 'session'; owner: ReviewComparisonOwner }
  }
}

/** The internal FileDiff callback; previews do not supply it. */
export type RenderLineAction = (owner: Omit<ReviewLineOwner, keyof ReviewComparisonOwner | 'path'>) => ReactNode

function contextText(text: string): string {
  const limit = 256
  if (text.length <= limit) return text
  const last = text.charCodeAt(limit - 1)
  return `${text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit)}…`
}

/**
 * Index the actual hunk rows before layout pairing, so padding and paired replacements never invent coordinates.
 * @param rows - numbered rows in one displayed hunk.
 * @param header - the hunk's original boundaries.
 * @param render - the optional review-only gutter contribution.
 * @returns the renderer for one side's real line number, or undefined when no contribution is mounted.
 */
export function lineActions(rows: readonly DiffRow[], header: string, render: RenderLineAction | undefined):
  ((side: ReviewLineOwner['side'], line: number | undefined) => ReactNode) | undefined {
  if (render === undefined) return undefined
  const bySide = { old: new Map<number, DiffRow>(), new: new Map<number, DiffRow>() }
  for (const row of rows) {
    if (row.old !== undefined) bySide.old.set(row.old, row)
    if (row.new !== undefined) bySide.new.set(row.new, row)
  }
  return (side, line) => {
    if (line === undefined) return null
    const index = bySide[side]
    const row = index.get(line)
    if (row === undefined) return null
    const lines = []
    for (let offset = -2; offset <= 2; offset++) {
      const no = line + offset
      const near = index.get(no)
      if (near !== undefined) lines.push({ line: no, text: contextText(near.text) })
    }
    return render({ side, line, old: row.old, new: row.new, context: { header, lines } })
  }
}
