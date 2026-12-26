/** Review batch admission state that outlives the pane. */
import { createSnapshotStore, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ReviewDraft } from './drafts.ts'
import type { DraftPersistence } from './draft-storage.ts'
import { formatBatch, type ReviewPromptConfig } from './prompt.ts'

/** A retained Session generation's conversation, not the currently selected Session. */
export interface BatchTarget {
  send(text: string): Promise<void>
  stillCurrent(): boolean
}

type Outcome = 'accepted' | 'acceptedRetained' | 'uncertain' | 'notSent' | 'storageBlocked'
type Status = Outcome | 'pending' | 'empty' | 'tooMany' | 'tooLarge'
type Statuses = Readonly<Record<string, Readonly<Record<number, Status | undefined>> | undefined>>
type Notice = { seq: number; kind: Outcome; turn: number }
type RetainTarget = (work: (target: BatchTarget) => Promise<void>) => Promise<void>
type Admission = Pick<DraftPersistence, 'begin' | 'settle'>

interface BatchOperations {
  readonly state: ObservableSnapshot<Statuses>
  readonly notice: ObservableSnapshot<Notice | null>
  dismiss(this: void, seq: number): void
  dispose(): void
  acknowledge(sessionId: string, seq: number): void
  submit(sessionId: string, seq: number, turn: number, drafts: readonly ReviewDraft[],
    withTarget: RetainTarget, admission: Admission): Promise<void>
}

/**
 * Keep admission state per comparison and a notice in the app overlay.
 * @param preferences - reads the most recent committed browser settings at the send gesture.
 * @returns transient admission controls owned by one Client plugin instance.
 */
export function createBatchOperations(preferences: () => ReviewPromptConfig): BatchOperations {
  const state = createSnapshotStore<Statuses>({})
  const notice = createSnapshotStore<Notice | null>(null)
  let ordinal = 0
  let disposed = false
  // The owning fiber may dispose while either asynchronous call is pending.
  const isDisposed = (): boolean => disposed
  const publish = (sessionId: string, seq: number, status: Status | undefined): void => {
    const current = state.getSnapshot()
    if (status === undefined) {
      const { [seq]: _cleared, ...remaining } = { ...current[sessionId] }
      state.set({ ...current, [sessionId]: remaining })
    } else state.set({ ...current, [sessionId]: { ...current[sessionId], [seq]: status } })
  }
  return {
    state, notice,
    dismiss(seq: number): void {
      if (notice.getSnapshot()?.seq === seq) notice.set(null)
    },
    dispose(): void { disposed = true },
    acknowledge(sessionId: string, seq: number): void {
      const status = state.getSnapshot()[sessionId]?.[seq]
      if (status === 'uncertain' || status === 'acceptedRetained') publish(sessionId, seq, undefined)
    },
    async submit(sessionId: string, seq: number, turn: number, drafts: readonly ReviewDraft[],
      withTarget: (work: (target: BatchTarget) => Promise<void>) => Promise<void>,
      admission: Admission): Promise<void> {
      const status = state.getSnapshot()[sessionId]?.[seq]
      if (isDisposed() || status === 'pending' || status === 'uncertain' || status === 'acceptedRetained') return
      const batch = formatBatch(drafts, preferences())
      if (batch.kind !== 'ready') {
        publish(sessionId, seq, batch.kind)
        return
      }
      publish(sessionId, seq, 'pending')
      const captured = drafts.map(({ id, revision }) => ({ id, revision }))
      let outcome: Outcome = 'notSent'
      try {
        await withTarget(async (target) => {
          if (isDisposed()) return
          const token = admission.begin(seq, captured)
          if (token === null) { outcome = 'storageBlocked'; return }
          outcome = 'uncertain'
          await target.send(batch.text)
          outcome = 'acceptedRetained'
          if (isDisposed() || !target.stillCurrent()) return
          if (admission.settle(seq, token)) outcome = 'accepted'
        })
      } catch (_error) {
        // Only void fulfillment establishes admission; retain copies if that proof or safe cleanup is missing.
      }
      if (isDisposed()) return
      publish(sessionId, seq, outcome)
      notice.set({ seq: ++ordinal, kind: outcome, turn })
    },
  }
}
