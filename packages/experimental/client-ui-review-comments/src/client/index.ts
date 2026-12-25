/** Opt-in client contributions to the historical comparison and app notices. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { createPreferences } from './preferences.ts'
import { createDraftStore } from './drafts.ts'
import { de, en, es, fr, ja, NS, pt, ru, zh, type ReviewKey } from './locales.ts'
import { LineAction, ReviewActions, type ReviewBatchInteraction, type ReviewInteraction } from './ReviewActions.tsx'
import { ReviewNotice, type ReviewNoticeInteraction } from './ReviewNotice.tsx'
import { createSelection } from './selection.ts'
import { createBatchOperations } from './send.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Review line labels, comment controls, and admission notices. */
    reviewComments: ReviewKey
  }
}

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** Holds the initiating Client Session while a review prompt settles. */
    reviewComments: unknown
  }
}

/** Client services read by the contribution and its scoped submission callback. */
export const inject = ['slots', 'locale', 'sessions', 'conversation']

/**
 * Install reversible contributions once their owning review positions exist.
 * @param ctx - Client plugin context.
 */
export function apply(ctx: Context): void {
  const preferences = createPreferences()
  const operations = createBatchOperations(() => preferences.state.getSnapshot().value)
  const selection = createSelection()
  const store = createDraftStore()
  let active = true
  ctx.effect(() => () => { active = false; operations.dispose() }, 'review comments: close operation owner')
  ctx.effect(() => ctx.locale.register(NS, { en, zh, ja, es, fr, de, pt, ru }), 'review comments: dictionaries')
  ctx.slots.inject('deliverables.review.line.action', () => ctx.slots.register({
    name: 'deliverables.review.line.action', id: NS, store, locale: NS,
    inject: (): ReviewInteraction => ({ hooks: { selection: selection.state }, open: selection.open }),
  }, LineAction))
  ctx.slots.inject('deliverables.review.actions', () => ctx.slots.register({
    name: 'deliverables.review.actions', id: NS, store, locale: NS,
    inject: (sessionId): ReviewBatchInteraction => {
      const expected = ctx.sessions.binding(sessionId)
      const persistence = store.persistence(sessionId)
      return {
        hooks: { selection: selection.state, batchState: operations.state, preferences: preferences.state },
        applyPreferences: preferences.apply,
        edit: selection.edit, range: selection.range, close: selection.close,
        recoverDrafts: (intent) => { if (active) persistence[intent]() },
        acknowledge: (seq, token) => {
          if (active && persistence.acknowledge(seq, token)) operations.acknowledge(sessionId, seq)
        },
        submit(seq, turn, drafts) {
          void operations.submit(sessionId, seq, turn, drafts, async (work) => {
            if (expected === undefined || ctx.sessions.binding(sessionId) !== expected) return
            await ctx.sessions.using(sessionId, { source: NS }, async (retained) => {
              if (retained.binding !== expected) return
              const conversation = expected.ctx.get('conversation')
              if (conversation === undefined) return
              await work({
                send: text => conversation.send(text),
                stillCurrent: () => ctx.sessions.binding(sessionId) === expected,
              })
            })
          }, persistence)
        },
      }
    },
  }, ReviewActions))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'review-comments.notice', locale: NS,
    inject: (): ReviewNoticeInteraction => ({ hooks: { notice: operations.notice }, dismiss: operations.dismiss }),
  }, ReviewNotice))
}
