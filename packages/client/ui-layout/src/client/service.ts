/**
 * LayoutController: the cross-plugin panel-action face behind ctx.layout.
 * Panel geometry and main-panel selection live in the root layout store;
 * the current-session selection lives with the runtime sessions service, and
 * the per-session active view dissolved into ui-conversation's session store
 * (its only consumer). What remains here is the contract other plugins'
 * apply worlds reach for panel transitions (main-panel selection and sidebar toggle,
 * right-panel show/hide from ui-sidebar-right) — writes stay inside the
 * store's declared action set, shared with the root registration.
 */
import type { BoundActions, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { createLayoutStore } from './stores.ts'

/** Identity shared by a sidebar panel entry and its main-slot occupant. */
export type MainPanelId = Branded<'MainPanelId'>

/** Root-scoped navigation state exposed to panel-aware components. */
export interface PanelInfo {
  /** Selected global panel; null displays the current Conversation. */
  readonly activePanelId: MainPanelId | null
}

/** User-selected right-panel presentation, independent of viewport constraints. */
export interface RightPanelPreference {
  /** Whether the right panel should open when a conversation is visible. */
  readonly expanded: boolean
  /** The preferred presentation when open, including after an ordinary collapse. */
  readonly mode: 'push' | 'fullscreen'
}

/** Frame-owned panel geometry that survives reload. */
export interface FrameGeometry {
  /** Sidebar width preference in px; 0 means closed. */
  readonly sidebar: number
  /** Right panel width preference in px; null before its first opening. */
  readonly rightbar: number | null
  /** Frame-wide right-panel preference when the optional persistence plugin is enabled. */
  readonly rightPanel?: RightPanelPreference | undefined
  /** Initial settings read is still deciding which scope owns presentation. */
  readonly rightPanelPending?: true
  /** The occupant currently renders the frame-owned panel. */
  readonly rightPanelShown?: true
}

/** The layout store's bound action set (framework-baked, draft params peeled). */
export type PanelActions = BoundActions<ReturnType<typeof createLayoutStore>>

/** Panel navigation and geometry actions exposed through ctx.layout. */
export interface ILayout {
  /** Selected central panel from the same root store used by `usePanelInfo`. */
  readonly panelInfo: HostObservable<PanelInfo>
  /** Frame-owned widths and optional frame-wide right-panel preference. */
  readonly frameGeometry: HostObservable<FrameGeometry>
  /**
   * Adopt saved preferences before computing responsive column widths.
   * @param geometry - sidebar preference (0 = closed; otherwise clamped to the
   *   sidebar drag range), right-panel preferred width (null or at least its
   *   drag minimum), and the frame-wide presentation if supplied.
   */
  restoreFrameGeometry(geometry: FrameGeometry): void
  /**
   * Set the manual right-panel preference independently of its rendered presentation.
   * @param preference - the frame-wide preference, or undefined to use Session presentation.
   * @param pending - whether the initial settings read is still resolving.
   */
  setRightPanelPreference(preference: RightPanelPreference | undefined, pending?: boolean): void
  /**
   * Select a global central panel without changing the current Session.
   * @param panelId - registered main key, or null to show the Conversation.
   * @throws if the selected main key is not registered; preserves the current selection.
   */
  selectPanel(panelId: MainPanelId | null): void
  /**
   * Start an asynchronous navigation, superseding any earlier pending navigation.
   * @returns a signal aborted by the next navigation or layout disposal; check it before committing UI state.
   */
  beginNavigation(): AbortSignal
  /** Toggle the sidebar panel (closed ⟷ contract default width). */
  toggleSidebar(): void
  /**
   * Report the right panel's presentation without changing its expanded state.
   * @param track - whether the normal panel width reserves a grid track,
   *   including beneath a fullscreen overlay.
   * @param fullscreen - whether the panel covers the frame and hides its outer
   *   resize handle; independent of the underlying grid track.
   */
  openRightbar(track: boolean, fullscreen: boolean): void
  /** Report the right panel as hidden: no track, no handle. */
  closeRightbar(): void
}

/** Cross-plugin panel-action face (ctx.layout). */
export class LayoutController implements ILayout {
  private navigation = new AbortController()

  /**
   * @param panels - actions of the instance shared with the root entry.
   * @param hasMainPanel - checks the live main-slot registry for a panel id.
   * @param panelInfo - root store's shared central-panel selection source.
   * @param frameGeometry - root store's shared frame geometry source.
   */
  constructor(
    private readonly panels: PanelActions,
    private readonly hasMainPanel: (id: MainPanelId) => boolean,
    readonly panelInfo: HostObservable<PanelInfo>,
    readonly frameGeometry: HostObservable<FrameGeometry>,
  ) {}

  /** Adopt saved preferences before computing responsive column widths. */
  restoreFrameGeometry(geometry: FrameGeometry): void {
    this.panels.restoreFrame(geometry.sidebar, geometry.rightbar, geometry.rightPanel)
  }

  /** Set or release the frame-wide right-panel preference. */
  setRightPanelPreference(preference: RightPanelPreference | undefined, pending?: boolean): void {
    this.panels.setRightPanelPreference(preference, pending)
  }

  /** Select a global panel or return to the Conversation. */
  selectPanel(panelId: MainPanelId | null): void {
    if (panelId !== null && !this.hasMainPanel(panelId)) {
      throw new Error(`layout.selectPanel: main panel "${panelId}" is not registered`)
    }
    this.navigation.abort()
    this.panels.selectPanel(panelId)
  }

  /** @returns the new pending navigation's cancellation signal. */
  beginNavigation(): AbortSignal {
    this.navigation.abort()
    this.navigation = new AbortController()
    return this.navigation.signal
  }

  /** Invalidate pending navigations when the layout owner is unloaded. */
  dispose(): void {
    this.navigation.abort()
  }

  /** Toggle the sidebar panel (closed ⟷ contract default width). */
  toggleSidebar(): void {
    this.panels.toggleSidebar()
  }

  /** Report the right panel's track and fullscreen presentation. */
  openRightbar(track: boolean, fullscreen: boolean): void {
    this.panels.openRightbar(track, fullscreen)
  }

  /** Report the right panel as hidden: no track, no handle. */
  closeRightbar(): void {
    this.panels.closeRightbar()
  }
}
