// @vitest-environment jsdom
/** Saved layouts reject invalid structures and references before either rendering or inventory publication. */
import { afterEach, expect, it, vi } from 'vitest'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { createSurface, createSidebarRightStore } from '../src/client/stores.ts'
import { readSidebarLayout, writeSidebarLayout, clearSidebarLayout, sidebarPersistence } from '../src/client/persistence.ts'
import { SidebarTabInventory } from '../src/client/tab-inventory.ts'

const session = 'session'
const key = `${sidebarPersistence}.${session}`
const empty = createSurface()
const tab = { id: 'tab2', kind: 'terminal', contentId: 'sidebar://terminal/unique', title: 'Terminal' }
const pane = { id: 'pane1', kind: 'pane', host: 'dock', tabs: ['tab2'], activeTabId: 'tab2' }
const layout = { ...empty.layout, nodes: { pane1: pane }, tabs: { tab2: tab } }
const valid = { layout, minted: 2 }
const split = { id: 'split3', kind: 'split', axis: 'row', children: ['pane1', 'pane4'], sizes: [0.5, 0.5] }
const otherPane = { ...pane, id: 'pane4', tabs: [], activeTabId: undefined }
const splitLayout = { ...layout, rootId: 'split3', nodes: { pane1: pane, split3: split, pane4: otherPane } }

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

it.each([
  ['missing layout', { minted: 2 }],
  ['wrong tab fields', { ...valid, layout: { ...layout, tabs: { tab2: { ...tab, kind: null } } } }],
  ['mismatched tab identity', { ...valid, layout: { ...layout, tabs: { tab2: { ...tab, id: 'tab3' } } } }],
  ['reused future identity', { ...valid, minted: 1 }],
  ['missing root', { ...valid, layout: { ...layout, rootId: 'pane3' } }],
  ['unreachable node', { ...valid, minted: 4, layout: { ...layout, nodes: { pane1: pane, pane4: otherPane } } }],
  ['missing tab reference', { ...valid, minted: 3, layout: { ...layout, nodes: { pane1: { ...pane, tabs: ['tab3'], activeTabId: 'tab3' } } } }],
  ['duplicate tab reference', { ...valid, layout: { ...layout, nodes: { pane1: { ...pane, tabs: ['tab2', 'tab2'] } } } }],
  ['unreachable tab', { ...valid, layout: { ...layout, nodes: { pane1: { ...pane, tabs: [], activeTabId: undefined } } } }],
  ['missing selection', { ...valid, layout: { ...layout, nodes: { pane1: { ...pane, activeTabId: undefined } } } }],
  ['invalid selection', { ...valid, minted: 3, layout: { ...layout, nodes: { pane1: { ...pane, activeTabId: 'tab3' } } } }],
  ['selection in empty pane', { ...valid, layout: { ...layout, nodes: { pane1: { ...pane, tabs: [] } } } }],
  ['floating host in dock tree', { ...valid, layout: { ...layout, nodes: { pane1: { ...pane, host: 'float' } } } }],
  ['rectangle on dock pane', { ...valid, layout: { ...layout, nodes: { pane1: { ...pane, rect: { x: 0, y: 0, width: 100, height: 100 } } } } }],
  ['duplicate split child', { minted: 4, layout: { ...splitLayout, nodes: { ...splitLayout.nodes, split3: { ...split, children: ['pane1', 'pane1'] } } } }],
  ['split cycle', { minted: 4, layout: { ...splitLayout, nodes: { ...splitLayout.nodes, split3: { ...split, children: ['split3', 'pane1'] } } } }],
  ['invalid split sum', { minted: 4, layout: { ...splitLayout, nodes: { ...splitLayout.nodes, split3: { ...split, sizes: [0.4, 0.4] } } } }],
  ['mismatched split sizes', { minted: 4, layout: { ...splitLayout, nodes: { ...splitLayout.nodes, split3: { ...split, sizes: [0.2, 0.3, 0.5] } } } }],
  ['vertical split', { minted: 4, layout: { ...splitLayout, nodes: { ...splitLayout.nodes, split3: { ...split, axis: 'column' } } } }],
  ['three docked panes', { minted: 5, layout: { ...splitLayout, nodes: {
    ...splitLayout.nodes, pane5: { ...otherPane, id: 'pane5' },
    split3: { ...split, children: ['pane1', 'pane4', 'pane5'], sizes: [0.3, 0.3, 0.4] },
  } } }],
  ['nested split', { minted: 6, layout: { ...splitLayout, nodes: {
    ...splitLayout.nodes, pane6: { ...otherPane, id: 'pane6' },
    split3: { ...split, children: ['pane1', 'split5'] },
    split5: { ...split, id: 'split5', children: ['pane4', 'pane6'] },
  } } }],
  ['split as active pane', { minted: 4, layout: { ...splitLayout, activePaneId: 'split3' } }],
  ['floating split', { minted: 4, layout: { ...splitLayout, floats: ['split3'] } }],
  ['float without rectangle', { minted: 3, layout: { ...empty.layout, tabs: { tab2: tab }, floats: ['float3'], nodes: { ...empty.layout.nodes, float3: { ...pane, id: 'float3', host: 'float' } } } }],
  ['empty floating pane', { minted: 3, layout: { ...empty.layout, floats: ['float3'], nodes: { ...empty.layout.nodes, float3: { ...otherPane, id: 'float3', host: 'float', rect: { x: 0, y: 0, width: 100, height: 100 } } } } }],
] as const)('discards %s without affecting another Session', (_name, invalid) => {
  localStorage.setItem(key, JSON.stringify({ bySession: { [session]: invalid } }))
  writeSidebarLayout('other', empty)
  expect(createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session).getSnapshot()).toEqual({ bySession: {} })
  expect(localStorage.getItem(key)).toBeNull()
  expect(readSidebarLayout('other')).toEqual(empty)
  expect(new SidebarTabInventory().source.getSnapshot()).toEqual([])
})

it('discards structurally invalid JSON envelopes and keeps an empty saved Session usable', () => {
  for (const raw of ['null', '{"bySession":null}', '{"bySession":[]}']) {
    localStorage.setItem(key, raw)
    expect(readSidebarLayout(session)).toBeUndefined()
    expect(localStorage.getItem(key)).toBeNull()
  }
  localStorage.setItem(key, '{"bySession":{}}')
  expect(readSidebarLayout(session)).toBeUndefined()
})

it('keeps persisted bytes independent of focus history and preserves undo only in the live store', () => {
  const seed = () => ({ kind: 'guide', title: 'Start' })
  const current = createSidebarRightStore(seed).create(session)
  let a = tab.id as Parameters<typeof current.actions.focusTab>[1]
  let b = a
  current.actions.openContent(session, { kind: 'text', contentId: 'file:a', title: 'A' }, (id) => { a = id })
  current.actions.openContent(session, { kind: 'text', contentId: 'file:b', title: 'B' }, (id) => { b = id })
  const before = localStorage.getItem(key)
  for (let i = 0; i < 1000; i++) current.actions.focusTab(session, i % 2 === 0 ? a : b)
  expect(localStorage.getItem(key)).toBe(before)
  current.actions.setMode(session, 'fullscreen')
  expect(current.getSnapshot().bySession[session]!.layout.mode).toBe('fullscreen')
  current.actions.undo(session)
  expect(current.getSnapshot().bySession[session]!.layout.mode).toBe('push')
  const restored = createSidebarRightStore(seed).create(session)
  const saved = restored.getSnapshot()
  expect(saved.bySession[session]!.history).toEqual({ entries: [], cursor: 0 })
  restored.actions.undo(session)
  expect(restored.getSnapshot()).toBe(saved)
})

it('contains inaccessible storage and failed removal while keeping memory state available', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage blocked') })
  expect(readSidebarLayout(session)).toBeUndefined()
  vi.restoreAllMocks()
  localStorage.setItem(key, 'null')
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('Storage blocked') })
  expect(readSidebarLayout(session)).toBeUndefined()
  vi.stubGlobal('localStorage', undefined)
  expect(readSidebarLayout(session)).toBeUndefined()
  expect(() => { writeSidebarLayout(session, empty); clearSidebarLayout(session) }).not.toThrow()
})

it('does not persist a scope until the live store has a surface for it', () => {
  const instance = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  instance.store.set({ bySession: {} })
  expect(localStorage.getItem(key)).toBeNull()
  instance.actions.setExpanded(session, true)
  expect(readSidebarLayout(session)?.layout.expanded).toBe(true)
})

it('displays the frame presentation without overwriting the Session presentation', () => {
  const seed = () => ({ kind: 'guide', title: 'Start' })
  const store = createSidebarRightStore(seed)
  const first = store.create(session)
  const second = store.create('other')
  first.actions.openContent(session, { kind: 'text', contentId: 'a', title: 'A' }, () => {})
  second.actions.openContent('other', { kind: 'text', contentId: 'b', title: 'B' }, () => {})
  second.actions.setExpanded('other', false)
  const before = localStorage.getItem(key)
  const fullscreen = { expanded: true, mode: 'fullscreen' } as const

  first.actions.useFramePresentation(fullscreen)
  second.actions.useFramePresentation(fullscreen)
  const firstLayout = first.getSnapshot().bySession[session]!.layout
  expect(first.getSnapshot().bySession[session]!.layout).toBe(firstLayout)
  expect(firstLayout).toMatchObject(fullscreen)
  expect(second.getSnapshot().bySession.other!.layout).toMatchObject(fullscreen)
  expect(localStorage.getItem(key)).toBe(before)

  first.actions.splitPane(session)
  expect(createSidebarRightStore(seed).create(session).getSnapshot().bySession[session]!.layout).toMatchObject({
    expanded: true, mode: 'push', rootId: first.getSnapshot().bySession[session]!.layout.rootId,
  })

  second.actions.useFramePresentation(undefined)
  const secondLayout = second.getSnapshot().bySession.other!.layout
  expect(secondLayout).toMatchObject({ expanded: false, mode: 'push' })
  expect(Object.values(secondLayout.tabs).map(tab => tab.title)).toEqual(['B'])
})

it('retains redo across passive frame expansion of an empty Session', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.openContent(session, { kind: 'text', contentId: 'a', title: 'A' }, () => {})
  store.actions.undo(session)
  const before = localStorage.getItem(key)

  store.actions.useFramePresentation({ expanded: true, mode: 'fullscreen' })
  const tabs = () => Object.values(store.getSnapshot().bySession[session]!.layout.tabs).map(tab => tab.title)
  expect(tabs()).toEqual(['Start'])
  expect(localStorage.getItem(key)).toBe(before)
  store.actions.redo(session)
  expect(tabs()).toEqual(['A'])
  expect(store.getSnapshot().bySession[session]!.layout.mode).toBe('fullscreen')
  expect(readSidebarLayout(session)?.layout).toMatchObject({ expanded: false, mode: 'push' })
  store.actions.undo(session)
  expect(tabs()).toEqual(['Start'])
})

it('releases frame authority to the last legacy presentation even after the final docked tab closes', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  const opened = vi.fn<(id: TabId) => void>()
  store.actions.openContent(session, { kind: 'text', contentId: 'a', title: 'A' }, opened)
  store.actions.setMode(session, 'fullscreen')
  store.actions.useFramePresentation({ expanded: true, mode: 'push' })
  store.actions.closeTab(session, opened.mock.calls[0]![0])
  expect(store.getSnapshot().bySession[session]!.layout).toMatchObject({ expanded: false, mode: 'push' })
  expect(readSidebarLayout(session)?.layout).toMatchObject({ expanded: true, mode: 'fullscreen' })

  store.actions.useFramePresentation(undefined)
  const legacy = store.getSnapshot().bySession[session]!.layout
  expect(legacy).toMatchObject({ expanded: true, mode: 'fullscreen' })
  expect(Object.values(legacy.tabs).map(tab => tab.title)).toEqual(['Start'])
})

it('keeps presentation-only changes out of a fresh Session layout', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation({ expanded: false, mode: 'fullscreen' })
  store.actions.setExpanded(session, true)
  expect(localStorage.getItem(key)).toBeNull()
  store.actions.setExpanded(session, false)

  expect(store.getSnapshot().bySession[session]!.layout.expanded).toBe(false)
  expect(localStorage.getItem(key)).toBeNull()
})


it('skips legacy presentation-only history while undoing and redoing dock edits in local mode', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.openContent(session, { kind: 'text', contentId: 'a', title: 'A' }, () => {})
  store.actions.setMode(session, 'fullscreen')
  store.actions.useFramePresentation({ expanded: true, mode: 'push' })
  const tabs = () => Object.values(store.getSnapshot().bySession[session]!.layout.tabs).map(tab => tab.title)
  store.actions.undo(session)
  expect(tabs()).toEqual(['Start'])
  store.actions.redo(session)
  expect(tabs()).toEqual(['A'])
  store.actions.useFramePresentation(undefined)
  expect(store.getSnapshot().bySession[session]!.layout.mode).toBe('fullscreen')
})

it('keeps a projected dock guide out of a floating-panel move', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.openContent(session, { kind: 'text', contentId: 'floating', title: 'Float', destination: 'float' }, () => {})
  store.actions.useFramePresentation({ expanded: true, mode: 'push' })
  const float = store.getSnapshot().bySession[session]!.layout.floats[0]!
  store.actions.moveFloat(session, float, 12, 34)

  const saved = readSidebarLayout(session)!.layout
  expect(saved.nodes[float]).toMatchObject({ rect: { x: 12, y: 34 } })
  expect(Object.values(saved.tabs).map(tab => tab.title)).toEqual(['Float'])
  expect(Object.values(store.getSnapshot().bySession[session]!.layout.tabs).map(tab => tab.title)).toEqual(['Float', 'Start'])
})

it('keeps the projected page identity when a new default is registered before a dock edit', () => {
  let kind = 'files'
  const store = createSidebarRightStore(() => ({ kind, title: kind })).create(session)
  store.actions.useFramePresentation({ expanded: true, mode: 'push' })
  const projected = Object.values(store.getSnapshot().bySession[session]!.layout.tabs)[0]!
  kind = 'guide'
  store.actions.splitPane(session)
  const saved = readSidebarLayout(session)!.layout
  expect(saved.tabs[projected.id]).toEqual(projected)
  expect(Object.values(saved.tabs).map(tab => tab.kind)).toEqual(['files', 'guide'])
})

it('keeps the displayed guide identity and floating focus when opening a new float', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation({ expanded: true, mode: 'push' })
  const before = Object.values(store.getSnapshot().bySession[session]!.layout.tabs)[0]!
  const opened = vi.fn<(id: TabId) => void>()
  store.actions.openContent(session, { kind: 'text', contentId: 'floating', title: 'Float', destination: 'float' }, opened)
  const layout = store.getSnapshot().bySession[session]!.layout
  expect(layout.tabs[before.id]).toEqual(before)
  expect(opened.mock.calls[0]![0]).not.toBe(before.id)
  expect(layout.activePaneId).toBe(layout.floats[0])
  expect(readSidebarLayout(session)!.layout.tabs[before.id]).toBeUndefined()
  store.actions.openContent(session, { kind: 'text', contentId: 'floating', title: 'Float' }, () => {})
  store.actions.openContent(session, {
    kind: 'text', contentId: 'replacement', title: 'Replacement', replaceTab: opened.mock.calls[0]![0],
  }, () => {})
  expect(readSidebarLayout(session)!.layout.tabs[before.id]).toBeUndefined()
  expect(Object.values(readSidebarLayout(session)!.layout.tabs).map(tab => tab.title)).toEqual(['Replacement'])
})

it('keeps background operations from overwriting legacy presentation in local mode', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation(undefined, true)
  store.actions.openContent(session, { kind: 'text', contentId: 'background', title: 'Background' }, () => {})
  expect(readSidebarLayout(session)!.layout).toMatchObject({ expanded: false, mode: 'push' })
  expect(store.getSnapshot().bySession[session]!.layout.expanded).toBe(false)
  expect(Object.values(readSidebarLayout(session)!.layout.tabs).map(tab => tab.title)).toEqual(['Background'])
})

it('picks a new default after a transient guide is hidden', () => {
  let kind = 'files'
  const store = createSidebarRightStore(() => ({ kind, title: kind })).create(session)
  const show = (): void => { store.actions.useFramePresentation({ expanded: true, mode: 'push' }) }
  show()
  expect(Object.values(store.getSnapshot().bySession[session]!.layout.tabs)[0]!.kind).toBe('files')
  store.actions.setExpanded(session, false)
  store.getSnapshot()
  kind = 'guide'
  show()
  expect(Object.values(store.getSnapshot().bySession[session]!.layout.tabs)[0]!.kind).toBe('guide')
})


it('replays a dock opening into its own Session when pending settings resolve to off', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation({ expanded: false, mode: 'push' }, true, true)
  store.actions.openContent(session, { kind: 'text', contentId: 'early', title: 'Early' }, () => {})
  expect(readSidebarLayout(session)!.layout.expanded).toBe(false)
  store.actions.useFramePresentation(undefined, false, false)
  expect(readSidebarLayout(session)!.layout.expanded).toBe(true)
  expect(Object.values(readSidebarLayout(session)!.layout.tabs).map(tab => tab.title)).toEqual(['Early'])
})


it('restores a pending background dock opening when persistence turns off', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation(undefined, true, true)
  store.actions.openContent(session, { kind: 'text', contentId: 'background', title: 'Background' }, () => {})
  store.actions.openContent(session, { kind: 'text', contentId: 'float', title: 'Float', destination: 'float' }, () => {})
  expect(readSidebarLayout(session)!.layout.expanded).toBe(false)
  store.actions.useFramePresentation(undefined)
  expect(readSidebarLayout(session)!.layout.expanded).toBe(true)
})

it('reveals a floating tab docked during startup when persistence turns off', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  const open = vi.fn<(id: TabId) => void>()
  store.actions.openContent(session, { kind: 'text', contentId: 'float', title: 'Float' }, open)
  store.actions.floatTab(session, open.mock.calls[0]![0])
  store.actions.setExpanded(session, false)
  const [floating] = store.getSnapshot().bySession[session]!.layout.floats
  store.actions.useFramePresentation({ expanded: false, mode: 'push' }, true, true)
  store.actions.unfloatPane(session, floating!)
  expect(readSidebarLayout(session)!.layout.expanded).toBe(false)
  store.actions.useFramePresentation(undefined)
  expect(readSidebarLayout(session)!.layout.expanded).toBe(true)
})

it('uses the frame preference when a pending dock opening resolves to local mode', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation({ expanded: false, mode: 'push' }, true, true)
  store.actions.openContent(session, { kind: 'text', contentId: 'early', title: 'Early' }, () => {})
  const { framePreference } = store.getSnapshot()
  expect(framePreference?.expanded).toBe(true)
  store.actions.useFramePresentation(framePreference, true, false)
  expect(store.getSnapshot().bySession[session]!.layout.expanded).toBe(true)
  expect(readSidebarLayout(session)!.layout.expanded).toBe(false)
})


it('keeps pending dock intent per Session and cancels the open if the content is closed', () => {
  const handle = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' }))
  const first = handle.create(session)
  const second = handle.create('other')
  first.actions.useFramePresentation({ expanded: false, mode: 'push' }, true, true)
  const open = vi.fn<(id: TabId) => void>()
  first.actions.openContent(session, { kind: 'text', contentId: 'a', title: 'A' }, open)
  second.actions.useFramePresentation(first.getSnapshot().framePreference, true, true)
  second.actions.openContent('other', { kind: 'text', contentId: 'b', title: 'B' }, () => {})
  first.actions.closeTab(session, open.mock.calls[0]![0])
  first.actions.useFramePresentation(undefined)
  second.actions.useFramePresentation(undefined)
  expect(first.getSnapshot().bySession[session]!.layout.expanded).toBe(false)
  expect(second.getSnapshot().bySession.other!.layout.expanded).toBe(true)
})

it('does not recycle a transient guide ID after collapse', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation({ expanded: true, mode: 'push' })
  const guideId = Object.values(store.getSnapshot().bySession[session]!.layout.tabs)[0]!.id
  store.actions.setExpanded(session, false)
  store.getSnapshot()
  const open = vi.fn<(id: TabId) => void>()
  store.actions.openContent(session, { kind: 'text', contentId: 'a', title: 'A' }, open)
  expect(open.mock.calls[0]![0]).not.toBe(guideId)
})

it('replays a dismissal when a saved expanded dock leaves provisional frame ownership', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.setExpanded(session, true)
  store.actions.useFramePresentation({ expanded: false, mode: 'push' }, true, true)
  store.actions.setExpanded(session, true)
  store.actions.setExpanded(session, false)
  store.actions.useFramePresentation(undefined)
  expect(store.getSnapshot().bySession[session]!.layout.expanded).toBe(false)
})

it('keeps the visible default tab when the initial settings resolve to off', () => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  store.actions.useFramePresentation({ expanded: false, mode: 'push' }, true, true)
  store.actions.setExpanded(session, true)
  const visible = Object.values(store.getSnapshot().bySession[session]!.layout.tabs)[0]!
  store.actions.openContent(session, { kind: 'text', contentId: 'float', title: 'Float', destination: 'float' }, () => {})
  const floating = store.getSnapshot().bySession[session]!.layout.activePaneId
  store.actions.useFramePresentation(undefined)
  const { layout: saved } = readSidebarLayout(session)!
  expect(saved.tabs[visible.id]).toEqual(visible)
  expect(saved.floats).toContain(floating)
  expect(saved.activePaneId).toBe(floating)
})

it.each([false, true])('resets fullscreen after the final tab closes in pending mode (reopen: %s)', (reopen) => {
  const store = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create(session)
  const opened = vi.fn<(id: TabId) => void>()
  store.actions.openContent(session, { kind: 'text', contentId: 'sole', title: 'Sole' }, opened)
  store.actions.setMode(session, 'fullscreen')
  store.actions.useFramePresentation({ expanded: false, mode: 'push' }, true, true)
  store.actions.closeTab(session, opened.mock.calls[0]![0])
  if (reopen) store.actions.setExpanded(session, true)
  store.actions.useFramePresentation(undefined)
  const { layout: saved } = readSidebarLayout(session)!
  expect(saved).toMatchObject({ expanded: reopen, mode: 'push' })
  expect(Object.values(saved.tabs).map(entry => entry.title)).toEqual(reopen ? ['Start'] : [])
})
