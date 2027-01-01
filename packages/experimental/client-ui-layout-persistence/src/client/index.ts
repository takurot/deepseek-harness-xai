/** Browser plugin for saved panel widths and manual right-panel presentation. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: ctx.layout and its frame geometry face.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: ctx.configForms.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { LAYOUT_SETTINGS_NAMESPACE, type LayoutPersistenceSettings } from '../settings.ts'
import { FramePersistence } from './persistence.ts'
import { createLayoutSettingsForm, FrameLayoutSettings } from './FrameLayoutSettings.tsx'
import { dictionaries } from './locales.ts'

export { FRAME_LAYOUT_STORAGE_KEY, FRAME_LAYOUT_STORAGE_VERSION } from './storage.ts'

/** Frame, configuration form, locale, and General settings slot providers. */
export const inject = ['layout', 'configForms', 'locale', 'slots']

/**
 * Restore the saved geometry once a ready settings snapshot arrives, then save later changes.
 * Without a ready snapshot the plugin neither restores nor saves.
 * @param ctx - plugin context; every subscription is disposed with it.
 */
export function apply(ctx: Context): void {
  const form = ctx.configForms.get<LayoutPersistenceSettings>(LAYOUT_SETTINGS_NAMESPACE)
  const mirror = ctx.configForms.describe()
  const locale = 'settings.frameLayout'
  ctx.effect(() => ctx.locale.register(locale, dictionaries))
  const editor = createLayoutSettingsForm(form)
  ctx.effect(() => () => { editor.dispose() })
  ctx.effect(() => ctx.configForms.whileServed([LAYOUT_SETTINGS_NAMESPACE], () =>
    ctx.slots.inject('settings.general.item', () => ctx.slots.register({
      name: 'settings.general.item', id: LAYOUT_SETTINGS_NAMESPACE, locale, order: 80, inject: () => editor.face,
    }, FrameLayoutSettings))))
  const persistence = new FramePersistence({
    layout: ctx.layout,
    storage: browserStorage,
    warn: (message) => { ctx.logger.warn(message) },
  })
  const sync = (): void => {
    const snapshot = form.getSnapshot()
    const described = mirror.getSnapshot()
    if (snapshot.status === 'loading' && described.view === undefined && described.error === null) persistence.prepare()
    else if (snapshot.status === 'ready' && snapshot.value !== undefined) persistence.configure(snapshot.value)
    else persistence.unavailable()
  }
  ctx.effect(() => form.subscribe(sync))
  ctx.effect(() => mirror.subscribe(sync))
  ctx.effect(() => {
    const flush = (): void => { persistence.flush() }
    globalThis.addEventListener('pagehide', flush)
    return () => { globalThis.removeEventListener('pagehide', flush); persistence.dispose() }
  })
  sync()
}

/** @returns the browser's local storage, or undefined when it is missing or access throws. */
function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch (_error: unknown) {
    // Blocked site data makes the property getter throw; the caller reports unavailable storage.
    return undefined
  }
}
