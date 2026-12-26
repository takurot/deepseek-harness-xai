/** Keep admission and recovery notices visible after the comparison closes. */
import type { ReactNode } from 'react'
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import type { createBatchOperations } from './send.ts'

/** Overlay source and identity-aware dismissal. */
export interface ReviewNoticeInteraction {
  hooks: { notice: ReturnType<typeof createBatchOperations>['notice'] }
  dismiss(seq: number): void
}

/**
 * Report an action outcome outside the tab that initiated it.
 * @param props - bound notice, dismissal and translation.
 * @returns the current notice or no overlay.
 */
export function ReviewNotice({ useNotice, dismiss, t }: InjectFace<ReviewNoticeInteraction> & PropsLocale<typeof NS>): ReactNode {
  const notice = useNotice(value => value)
  if (notice === null) return null
  return <Toast key={notice.seq} text={t(notice.kind)}
    {...notice.kind === 'accepted' ? { tone: 'success' as const } : { icon: <IconWarningOutlineRegular /> }}
    onDone={() => { dismiss(notice.seq) }} />
}
