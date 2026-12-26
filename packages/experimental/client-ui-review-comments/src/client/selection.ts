/** Range selection is scoped to one comparison and never persisted. */
import { createSnapshotStore, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-ui-deliverables/client'
import type { SlotMap } from '@deepseek-ai/dsh-client-ui-slots'
import type { ReviewDraft } from './drafts.ts'

/** Owner of one numbered gutter occurrence in the comparison. */
export type Line = SlotMap['deliverables.review.line.action']['owner']

/** The draft coordinates currently open in the review tray. */
export type Anchor = Omit<ReviewDraft, 'text' | 'revision'>

/** An open editor, or the anchor while the user chooses the other end. */
export type Selection =
  | { anchor: Anchor; first?: Line; focus?: Line; selecting: false }
  | { first: Line; selecting: true; wrongSide: boolean }

type Selections = Readonly<Record<string, Selection | undefined>>
interface SelectionControls {
  readonly state: ObservableSnapshot<Selections>
  open(this: void, key: string, line: Line, existing: ReviewDraft | undefined, focus?: Line): void
  edit(this: void, key: string, draft: ReviewDraft): void
  range(this: void, key: string): void
  close(this: void, key: string): void
}

/**
 * Compare inclusive line coordinates on the same side of the same snapshot file.
 * @param draft - saved coordinates.
 * @param line - displayed line.
 * @returns whether the draft covers that location.
 */
export function covers(draft: Anchor, line: Line): boolean {
  return draft.seq === line.seq && draft.path === line.path && draft.side === line.side
    && draft.start <= line.line && line.line <= draft.end
}

function anchor(first: Line, second: Line): Anchor {
  const [start, end] = first.line <= second.line ? [first, second] : [second, first]
  return {
    id: JSON.stringify([start.seq, start.path, start.side, start.line, end.line]),
    seq: start.seq, turn: start.turn, path: start.path, side: start.side,
    start: start.line, end: end.line,
    context: first.line === second.line ? [start.context] : [start.context, end.context],
  }
}

/**
 * Hold in-progress UI state shared by the row contributions and tray.
 * @returns a source and Session/Turn-addressed selection callbacks.
 */
export function createSelection(): SelectionControls {
  const state = createSnapshotStore<Selections>({})
  const publish = (key: string, selection: Selection | undefined): void => {
    const current = state.getSnapshot()
    if (selection === undefined) {
      const { [key]: _closed, ...remaining } = current
      state.set(remaining)
    } else state.set({ ...current, [key]: selection })
  }
  return {
    state,
    open(key: string, line: Line, existing: ReviewDraft | undefined, focus?: Line): void {
      const activation = focus === undefined ? {} : { focus }
      const active = state.getSnapshot()[key]
      if (active?.selecting === true) {
        const { first } = active
        if (first.path !== line.path || first.side !== line.side || first.seq !== line.seq) {
          publish(key, { ...active, wrongSide: true })
          return
        }
        publish(key, { anchor: anchor(first, line), selecting: false, ...activation })
        return
      }
      publish(key, existing === undefined
        ? { anchor: anchor(line, line), first: line, selecting: false, ...activation }
        : { anchor: existing, selecting: false, ...activation })
    },
    edit(key: string, draft: ReviewDraft): void { publish(key, { anchor: draft, selecting: false }) },
    range(key: string): void {
      const active = state.getSnapshot()[key]
      if (active?.selecting === false && active.first !== undefined) {
        publish(key, { first: active.first, selecting: true, wrongSide: false })
      }
    },
    close(key: string): void { publish(key, undefined) },
  }
}
