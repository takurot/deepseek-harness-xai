/** Gutter triggers, draft editor, and the comparison's send controls. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button, IconCheckOutlineRegular, IconPlusOutlineRegular, IconTrashOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { createDraftStore, ReviewDraft } from './drafts.ts'
import type { NS } from './locales.ts'
import { COMMENT_LIMIT, limitComment } from './prompt.ts'
import { covers, type Anchor, type Line, type createSelection } from './selection.ts'
import type { createBatchOperations } from './send.ts'
import { ReviewPreferences, type PreferenceInteraction } from './ReviewPreferences.tsx'
import css from './ReviewActions.module.css'

type Common = PropsLocale<typeof NS> & PropsStore<ReturnType<typeof createDraftStore>>
type SelectionState = ReturnType<typeof createSelection>['state']
type BatchState = ReturnType<typeof createBatchOperations>['state']

/** The callback and source supplied to both Session-scoped entries. */
export interface ReviewInteraction {
  hooks: { selection: SelectionState }
  open(key: string, line: Line, existing: ReviewDraft | undefined, focus?: Line): void
}

/** Batch callbacks supplied by the plugin through the original Session binding. */
export interface ReviewBatchInteraction extends PreferenceInteraction {
  hooks: PreferenceInteraction['hooks'] & { selection: SelectionState; batchState: BatchState }
  submit(seq: number, turn: number, drafts: readonly ReviewDraft[]): void
  acknowledge(seq: number, token: string): void
  recoverDrafts(intent: 'retry' | 'reset' | 'applyLocal' | 'discardLocal'): void
  edit(key: string, draft: ReviewDraft): void
  range(this: void, key: string): void
  close(this: void, key: string): void
}

type LineProps = Common & PropsRuntime<'deliverables.review.line.action'> & InjectFace<ReviewInteraction>
type BatchProps = Common & PropsRuntime<'deliverables.review.actions'> & InjectFace<ReviewBatchInteraction>

function location(draft: Anchor, t: Common['t']): string {
  const range = draft.start === draft.end ? String(draft.start) : `${draft.start}–${draft.end}`
  return `${draft.path} · ${t(draft.side)} ${range}`
}

const pane = '[data-changes-review]'
const trigger = 'button[data-review-comment-side]'
const launcher = 'button[data-review-comment-entry]'

function navigate(event: KeyboardEvent<HTMLButtonElement>): void {
  const node = event.currentTarget
  const root = node.closest(pane)
  if (root === null) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    root.querySelector<HTMLButtonElement>(launcher)?.focus()
    return
  }
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  const rows = Array.from(root.querySelectorAll<HTMLButtonElement>(trigger))
  const current = rows.indexOf(node)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
    : event.key === 'ArrowUp' ? Math.max(0, current - 1) : Math.min(rows.length - 1, current + 1)
  event.preventDefault()
  rows[next]?.focus()
}

function restore(tray: HTMLElement | null, target: Line): void {
  const root = tray?.closest(pane)
  const button = Array.from(root?.querySelectorAll<HTMLButtonElement>(trigger) ?? []).find(node =>
    node.dataset.reviewCommentPath === target.path && node.dataset.reviewCommentSide === target.side
    && node.dataset.reviewCommentLine === String(target.line))
  ;(button ?? root?.querySelector<HTMLButtonElement>(launcher))?.focus()
}

/**
 * Render one compact, accessible action in the supplied side's line number gutter.
 * @param props - Session store, numbered line, and selection action.
 * @returns the line trigger, with a marker when a draft covers it.
 */
export function LineAction(props: LineProps): ReactNode {
  const { sessionId, seq, side, line, path, turn, old, new: after, context, useStore, useSelection, t, open } = props
  const address = { seq, side, line, path, turn, old, new: after, context }
  const key = JSON.stringify([sessionId, seq])
  const selected = useSelection((state) => {
    const session = state[key]
    if (session?.selecting === true) {
      const { first } = session
      return first.path === path && first.side === side && first.line === line
    }
    return session !== undefined && covers(session.anchor, address)
  })
  const existing = useStore(state => state.drafts.find(draft => covers(draft, address)))
  const label = t(existing === undefined ? 'line' : 'marked', { side: t(side), line: String(line) })
  return <Tooltip label={label} side="top" delayMs={500}>
    <button type="button" tabIndex={-1} className={css.line} aria-label={label} aria-pressed={selected}
      data-review-comment-path={path} data-review-comment-side={side} data-review-comment-line={line}
      data-review-comment-marked={existing !== undefined || undefined}
      onKeyDown={navigate} onClick={(event) => { open(key, address, existing, event.detail === 0 ? address : undefined) }}>
      {existing === undefined ? <IconPlusOutlineRegular size={12} /> : <IconCheckOutlineRegular size={12} />}
    </button>
  </Tooltip>
}

function Editor({ anchor, draft, canRange, focusInput, actions, t, close, range }: {
  anchor: Anchor
  draft: ReviewDraft | undefined
  canRange: boolean
  focusInput: boolean
  actions: Common['actions']
  t: Common['t']
  close: () => void
  range: (byKeyboard: boolean) => void
}): ReactNode {
  const [clipped, setClipped] = useState(false)
  const [whitespace, setWhitespace] = useState('')
  return <div className={css.editor} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); close() } }}>
    <span className={css.location}>{location(anchor, t)}</span>
    <textarea autoFocus={focusInput} className={css.comment} aria-label={t('comment')} value={draft?.text ?? whitespace}
      onChange={(event) => {
        const { text, clipped: shortened } = limitComment(event.currentTarget.value)
        setClipped(shortened)
        if (text.trim() !== '') {
          setWhitespace('')
          actions.save({ ...anchor, revision: randomUUID(), text })
        } else {
          setWhitespace(text)
          if (draft !== undefined) actions.remove([draft])
        }
      }} />
    {clipped && <span role="status">{t('clipped', { count: String(COMMENT_LIMIT) })}</span>}
    <div className={css.controls}>
      {canRange && draft === undefined && <Button size="sm" onClick={(event) => { range(event.detail === 0) }}>{t('range')}</Button>}
      <Button size="sm" onClick={close}>{t('done')}</Button>
    </div>
  </div>
}

/**
 * Show drafts for the review's Turn, including other files, without changing diff row heights.
 * @param props - comparison identity, Session store, and explicit send callbacks.
 * @returns the review tray and send status.
 */
export function ReviewActions(props: BatchProps): ReactNode {
  const { sessionId, seq, turn, t, actions, useStore, useSelection, useBatchState,
    close, edit, range, usePreferences, applyPreferences, recoverDrafts, acknowledge, submit } = props
  const maxComments = usePreferences(state => state.value.maxCommentsPerBatch)
  const key = JSON.stringify([sessionId, seq])
  const selection = useSelection(state => state[key])
  const tray = useRef<HTMLDivElement>(null)
  const snapshot = useStore(state => state)
  const drafts = snapshot.drafts.filter(draft => draft.seq === seq)
  const guard = snapshot.guards[seq]
  const operation = useBatchState(state => state[sessionId]?.[seq])
  const status = operation ?? (guard === undefined ? undefined : 'uncertain')
  const uncertain = status === 'uncertain' || status === 'acceptedRetained'
  const pending = status === 'pending'
  const recover = snapshot.status !== 'ready'
  const blocked = recover || snapshot.hasLocal
  const issue = status === undefined || status === 'accepted' || status === 'pending' ? undefined : status
  const closeEditor = (): void => {
    const origin = selection?.selecting === true ? selection.first : selection?.focus
    close(key)
    if (origin !== undefined) restore(tray.current, origin)
  }
  return <div ref={tray} className={css.tray} data-review-comments>
    <Button className={css.navigate} size="sm" data-review-comment-entry
      onClick={(event) => { event.currentTarget.closest(pane)?.querySelector<HTMLButtonElement>(trigger)?.focus() }}>
      {t('navigate')}
    </Button>
    <details className={css.drafts}>
      <summary>{t('summary', { count: String(drafts.length) })}</summary>
      {drafts.map((draft) => {
        const at = location(draft, t)
        return <div key={draft.id} className={css.draft}>
          <span className={css.location}>{at}</span>
          <span className={css.excerpt}>{draft.text}</span>
          <Button size="sm" aria-label={t('edit', { location: at })} onClick={() => { edit(key, draft) }}>{t('comment')}</Button>
          <Button size="sm" icon={<IconTrashOutlineRegular size={12} />} aria-label={t('remove', { location: at })}
            onClick={() => { actions.remove([draft]) }} />
        </div>
      })}
    </details>
    {selection?.selecting === true && <div className={css.controls}>
      <span role={selection.wrongSide ? 'alert' : 'status'}>{t(selection.wrongSide ? 'wrong' : 'choose')}</span>
      <Button size="sm" onClick={closeEditor}>{t('cancel')}</Button>
    </div>}
    {selection?.selecting === false && <Editor key={selection.anchor.id} t={t} actions={actions} anchor={selection.anchor}
      canRange={selection.first !== undefined} focusInput={selection.focus !== undefined}
      draft={drafts.find(draft => draft.id === selection.anchor.id)}
      close={closeEditor} range={(byKeyboard) => {
        range(key)
        if (byKeyboard && selection.first !== undefined) restore(tray.current, selection.first)
      }} />}
    {issue !== undefined && <span className={css.reason} role="alert">{t(issue, { count: String(maxComments) })}</span>}
    <div className={css.controls}>
      {guard !== undefined && !pending && <Button size="sm" disabled={recover}
        onClick={() => { acknowledge(seq, guard.token) }}>{t('acknowledge')}</Button>}
      <Button size="sm" disabled={pending || uncertain || guard !== undefined || blocked || drafts.length === 0} onClick={() => { submit(seq, turn, drafts) }}>
        {t(pending ? 'sending' : 'send')}
      </Button>
    </div>
    {recover && <div className={css.reason} role="alert">{t(snapshot.status)}</div>}
    {snapshot.hasLocal && <span role="status">{t('draftsMemoryOnly')}</span>}
    {blocked && <div className={css.controls}>
      {recover && <Button size="sm" onClick={() => { recoverDrafts('retry') }}>{t('draftsRetry')}</Button>}
      {snapshot.status === 'damaged' && <details>
        <summary>{t('draftsReset')}</summary>
        <Button size="sm" onClick={() => { recoverDrafts('reset') }}>{t('draftsResetConfirm')}</Button>
      </details>}
      {snapshot.hasLocal && <>
        <Button size="sm" disabled={recover} onClick={() => { recoverDrafts('applyLocal') }}>{t('draftsApply')}</Button>
        <Button size="sm" onClick={() => { recoverDrafts('discardLocal') }}>{t('draftsDiscard')}</Button>
      </>}
    </div>}
    <ReviewPreferences t={t} usePreferences={usePreferences} applyPreferences={applyPreferences} />
  </div>
}
