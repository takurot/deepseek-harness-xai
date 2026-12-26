/** Edit the browser-local settings from the review tray. */
import { useState, type ReactNode } from 'react'
import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import type { createPreferences } from './preferences.ts'
import css from './ReviewActions.module.css'

/** The stable preference snapshot and commit action supplied from apply. */
export interface PreferenceInteraction {
  hooks: { preferences: ReturnType<typeof createPreferences>['state'] }
  applyPreferences: ReturnType<typeof createPreferences>['apply']
}

type Props = PropsLocale<typeof NS> & InjectFace<PreferenceInteraction>

function Fields({ t, usePreferences, applyPreferences }: Props): ReactNode {
  const saved = usePreferences(state => state.value)
  const [context, setContext] = useState(saved.includeHunkContext)
  const [limit, setLimit] = useState(String(saved.maxCommentsPerBatch))
  const [invalid, setInvalid] = useState(false)
  return <form className={css.editor} noValidate onSubmit={(event) => {
    event.preventDefault()
    const applied = applyPreferences(context, limit)
    setInvalid(!applied)
    if (!applied) event.currentTarget.querySelector('input')?.focus()
  }}>
    <div className={css.controls}>
      <span>{t('preferenceContext')}</span>
      <Switch checked={context} onChange={setContext} label={t('preferenceContext')} />
    </div>
    <span>{t('preferenceContextHint')}</span>
    <label>{t('preferenceLimit')}
      <input className={css.commentLimit} type="text" inputMode="numeric" aria-invalid={invalid || undefined}
        value={limit} onChange={(event) => { setLimit(event.currentTarget.value); setInvalid(false) }} />
    </label>
    {invalid && <span role="alert">{t('preferenceInvalid')}</span>}
    <Button size="sm" type="submit">{t('preferenceApply')}</Button>
  </form>
}

/**
 * Present both controls together and discard unapplied changes when closed.
 * @param props - bound preference snapshot, commit operation, and locale.
 * @returns the collapsed settings disclosure and any storage status.
 */
export function ReviewPreferences(props: Props): ReactNode {
  const { t, usePreferences } = props
  const recovered = usePreferences(state => state.recovered)
  const unsaved = usePreferences(state => state.unsaved)
  const [open, setOpen] = useState(false)
  return <details className={css.drafts} onToggle={(event) => { setOpen(event.currentTarget.open) }}>
    <summary>{t('preferences')}</summary>
    {open && <Fields {...props} />}
    {recovered && <span role="status">{t('preferenceRecovered')}</span>}
    {unsaved && <span role="alert">{t('preferenceUnsaved')}</span>}
  </details>
}
