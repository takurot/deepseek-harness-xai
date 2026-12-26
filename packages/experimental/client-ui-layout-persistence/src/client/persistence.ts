/** Restore-once, save-on-change controller for the frame geometry. */
import type { FrameGeometry, ILayout, RightPanelPreference } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { LayoutPersistenceSettings } from '../settings.ts'
import { FRAME_LAYOUT_STORAGE_KEY, readStoredGeometry, serializeGeometry } from './storage.ts'

/** Quiet period in milliseconds after the last geometry change before one write. */
const SAVE_DEBOUNCE_MS = 200

/** Services the controller needs. */
export interface FramePersistenceDeps {
  /** Observe layout preferences, restore a record, and set or release the frame presentation. */
  readonly layout: Pick<ILayout, 'frameGeometry' | 'restoreFrameGeometry' | 'setRightPanelPreference'>
  /** @returns the storage, or undefined when unavailable. */
  readonly storage: () => Storage | undefined
  /** Report one diagnostic. */
  readonly warn: (message: string) => void
}

interface EarlyEdits {
  sidebar?: number
  rightbar?: number | null
  rightPanel?: { expanded?: boolean; mode?: RightPanelPreference['mode'] }
}

/**
 * Restores once and saves changes in local mode. Disabling preserves current
 * widths and returns right-panel presentation to the Session.
 */
export class FramePersistence {
  private mode: LayoutPersistenceSettings['framePersistence'] = 'off'
  private configured = false
  private pending: { stop: () => void; edits: EarlyEdits } | undefined
  private unsubscribe: (() => void) | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private lastSerialized: string | undefined
  private lastObserved: string | undefined
  private writeFailureReported = false

  constructor(private readonly deps: FramePersistenceDeps) {}

  /** Keep early presentation actions in the frame while the settings request settles. */
  prepare(): void {
    if (this.configured || this.pending !== undefined) return
    const preference: RightPanelPreference = { expanded: false, mode: 'push' }
    const source = this.deps.layout.frameGeometry
    this.deps.layout.setRightPanelPreference(preference, true)
    let previous = source.getSnapshot()
    const edits: EarlyEdits = {}
    const stop = source.subscribe(() => {
      const current = source.getSnapshot()
      if (current.sidebar !== previous.sidebar) edits.sidebar = current.sidebar
      if (current.rightbar !== previous.rightbar) edits.rightbar = current.rightbar
      const panel = current.rightPanel
      if (panel !== undefined) {
        if (panel.expanded !== previous.rightPanel?.expanded) edits.rightPanel = { ...edits.rightPanel, expanded: panel.expanded }
        if (panel.mode !== previous.rightPanel?.mode) edits.rightPanel = { ...edits.rightPanel, mode: panel.mode }
      }
      previous = current
    })
    this.pending = { stop, edits }
  }

  /** Release the frame when its settings namespace disappears. */
  unavailable(): void {
    this.mode = 'off'
    this.dispose()
  }

  /**
   * Apply resolved settings. A `local` first configuration restores the saved
   * geometry; every `local` configuration starts saving, and `off` stops it.
   * @param settings - the accepted preferences.
   */
  configure(settings: LayoutPersistenceSettings): void {
    const startup = !this.configured
    const previousMode = this.mode
    this.configured = true
    this.mode = settings.framePersistence
    if (this.mode === previousMode && this.pending === undefined) return
    if (this.mode === 'off') {
      this.dispose()
      return
    }
    const early = this.pending?.edits ?? {}
    const earlyEdit = early.sidebar !== undefined || early.rightbar !== undefined || early.rightPanel !== undefined
    this.pending?.stop()
    this.pending = undefined
    const defaultPanel: RightPanelPreference = {
      expanded: settings.defaultRightPanel !== 'collapsed',
      mode: settings.defaultRightPanel === 'fullscreen' ? 'fullscreen' : 'push',
    }
    const restored = startup ? this.restore(settings.minPaneWidth, defaultPanel, early) : undefined
    if (restored === undefined) this.deps.layout.setRightPanelPreference({ ...defaultPanel, ...early.rightPanel })
    this.lastObserved = serializeGeometry(this.deps.layout.frameGeometry.getSnapshot())
    this.lastSerialized = restored === undefined ? undefined : serializeGeometry(restored)
    this.unsubscribe = this.deps.layout.frameGeometry.subscribe(() => {
      const observed = serializeGeometry(this.deps.layout.frameGeometry.getSnapshot())
      if (observed === this.lastObserved) return
      this.lastObserved = observed
      this.schedule()
    })
    if (earlyEdit) this.schedule()
  }

  /** Cancel the pending write and stop observing the layout. */
  dispose(): void {
    this.cancelPending()
    if (this.unsubscribe === undefined && this.pending === undefined) return
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.pending?.stop()
    this.pending = undefined
    this.deps.layout.setRightPanelPreference(undefined)
  }

  /** Flush pending changes before a browser reload. */
  flush(): void {
    if (this.timer === undefined) return
    this.cancelPending()
    this.save()
  }

  private restore(minPaneWidth: number, defaultPanel: RightPanelPreference, early: EarlyEdits): FrameGeometry | undefined {
    const storage = this.deps.storage()
    if (storage === undefined) {
      this.deps.warn('frame layout persistence: local storage is unavailable; using the default layout')
      return undefined
    }
    let stored
    try {
      stored = readStoredGeometry(storage)
    } catch (error: unknown) {
      this.deps.warn(`frame layout persistence: reading ${FRAME_LAYOUT_STORAGE_KEY} failed: ${describe(error)}`)
      return undefined
    }
    if (stored.kind === 'absent') return undefined
    if (stored.kind === 'invalid') {
      const cleanup = this.removeKey(storage)
      this.deps.warn(`frame layout persistence: discarded ${FRAME_LAYOUT_STORAGE_KEY}: ${stored.reason}${cleanup}`)
      return undefined
    }
    const { sidebar, rightbar, rightPanel } = stored.geometry
    const savedRightbar = rightbar === null ? null : Math.max(rightbar, minPaneWidth)
    const geometry: FrameGeometry = {
      sidebar: early.sidebar ?? (sidebar === 0 ? 0 : Math.max(sidebar, minPaneWidth)),
      rightbar: early.rightbar === undefined ? savedRightbar : early.rightbar,
      rightPanel: { ...rightPanel ?? defaultPanel, ...early.rightPanel },
    }
    this.deps.layout.restoreFrameGeometry(geometry)
    return stored.geometry
  }

  /** @returns an empty string, or the diagnostic suffix naming why the record could not be removed. */
  private removeKey(storage: Storage): string {
    try {
      storage.removeItem(FRAME_LAYOUT_STORAGE_KEY)
      return ''
    } catch (error: unknown) {
      return `; cleanup failed: ${describe(error)}`
    }
  }

  private schedule(): void {
    this.cancelPending()
    this.timer = setTimeout(() => { this.save() }, SAVE_DEBOUNCE_MS)
  }

  private cancelPending(): void {
    if (this.timer === undefined) return
    clearTimeout(this.timer)
    this.timer = undefined
  }

  /** Write the current geometry. A failed write is reported once; later changes still try again. */
  private save(): void {
    this.timer = undefined
    const serialized = serializeGeometry(this.deps.layout.frameGeometry.getSnapshot())
    if (serialized === this.lastSerialized) return
    const storage = this.deps.storage()
    if (storage === undefined) return
    try {
      storage.setItem(FRAME_LAYOUT_STORAGE_KEY, serialized)
    } catch (error: unknown) {
      if (!this.writeFailureReported) {
        this.writeFailureReported = true
        this.deps.warn(`frame layout persistence: saving ${FRAME_LAYOUT_STORAGE_KEY} failed: ${describe(error)}`)
      }
      return
    }
    this.lastSerialized = serialized
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
