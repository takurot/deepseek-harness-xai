/** Layout preferences bound to the existing Host configuration form. */
import { SettingsForm, SettingsFormModel, settingsNumberField, settingsTextField } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { DEFAULT_RIGHT_PANEL_MODES, FRAME_PERSISTENCE_MODES, type LayoutPersistenceSettings } from '../settings.ts'
import { type dictionaries } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Layout settings labels. */
    'settings.frameLayout': keyof typeof dictionaries.en
  }
}

/**
 * Bind the three fields to one staged form with atomic saves.
 * @param scope - shared layout configuration namespace.
 * @returns form actions, its observable, and disposal.
 */
export function createLayoutSettingsForm(scope: ConfigForm<LayoutPersistenceSettings>) {
  const width = settingsNumberField('minPaneWidth')
  const decimal = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/u
  const form = new SettingsFormModel(scope, [
    settingsTextField('framePersistence'),
    settingsTextField('defaultRightPanel'),
    { ...width, parse(text) {
      const draft = text.trim()
      if (draft !== '' && (!decimal.test(draft) || Number(draft) < 0)) return undefined
      return width.parse(draft)
    } },
  ])
  const frameSettings = form.bind(() => ({
    ...form.shell(),
    framePersistence: form.field('framePersistence'),
    defaultRightPanel: form.field('defaultRightPanel'),
    minPaneWidth: form.field('minPaneWidth'),
  }))
  const face = { hooks: { frameSettings }, ...form.actions() }
  return { face, dispose: (): void => { form.dispose() } }
}

type SettingsFace = ReturnType<typeof createLayoutSettingsForm>['face']
type FrameLayoutSettingsProps = PropsLocale<'settings.frameLayout'> & InjectFace<SettingsFace>

/**
 * Render layout settings while their scope is served.
 * @param props - bound form data, actions, and localized labels.
 * @returns the staged settings form.
 */
export function FrameLayoutSettings(props: FrameLayoutSettingsProps) {
  const { t } = props
  const state = props.useFrameSettings(value => value)
  const disabled = !state.writable || state.saving
  const labels = { unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'), save: t('save'), saving: t('saving') }
  const fields = [
    { field: 'framePersistence', hint: 'framePersistenceHint', values: FRAME_PERSISTENCE_MODES },
    { field: 'defaultRightPanel', hint: 'defaultRightPanelHint', values: DEFAULT_RIGHT_PANEL_MODES },
  ] as const
  return <section aria-label={t('title')}>
    <h3>{t('title')}</h3>
    <SettingsForm labels={labels} state={state} onSave={props.save} onDiscard={props.discard}>
      {fields.map(({ field, hint, values }) => <div key={field}>
        <label htmlFor={`layout-${field}`}>{t(field)}</label>{' '}
        <select id={`layout-${field}`} aria-describedby={`layout-${field}-hint`} disabled={disabled}
          value={state[field].text} onChange={(event) => { props.edit(field, event.currentTarget.value) }}>
          {values.map(value => <option key={value} value={value}>{t(value)}</option>)}
        </select>
        <p id={`layout-${field}-hint`}>{t(hint)}</p>
      </div>)}
      <div>
        <label htmlFor="layout-minimum-width">{t('minPaneWidth')}</label>{' '}
        <input id="layout-minimum-width" inputMode="decimal" disabled={disabled} value={state.minPaneWidth.text}
          aria-describedby="layout-minimum-width-hint" aria-invalid={state.minPaneWidth.invalid}
          onChange={(event) => { props.edit('minPaneWidth', event.currentTarget.value) }} />
        <p id="layout-minimum-width-hint">{t(state.minPaneWidth.invalid ? 'invalidNumber' : 'minPaneWidthHint')}</p>
      </div>
    </SettingsForm>
  </section>
}
