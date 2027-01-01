// @vitest-environment jsdom

import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, FRAME_LAYOUT_STORAGE_KEY, inject } from '../src/client/index.ts'
import type { LayoutPersistenceSettings } from '../src/settings.ts'

interface Preference { expanded: boolean; mode: 'push' | 'fullscreen' }
interface Geometry { sidebar: number; rightbar: number | null; rightPanel?: Preference; rightPanelPending?: true }

const collapsed: Preference = { expanded: false, mode: 'push' }
const fullscreen: Preference = { expanded: true, mode: 'fullscreen' }

const owners = new Set<Fiber>()

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})

afterEach(async () => {
  for (const owner of owners) await owner.dispose()
  owners.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function bench(
  settings: Partial<LayoutPersistenceSettings> | 'loading' = {},
  restoreImpl: (geometry: Geometry, store: { set: (value: Geometry) => void }) => void = (requested, store) => { store.set(requested) },
) {
  const geometry = createSnapshotStore<Geometry>({ sidebar: 280, rightbar: null })
  const restoreFrameGeometry = vi.fn((requested: Geometry) => { restoreImpl(requested, geometry) })
  const setRightPanelPreference = (rightPanel: Preference | undefined, pending = false): void => {
    const { sidebar, rightbar } = geometry.getSnapshot()
    geometry.set({
      sidebar, rightbar, ...rightPanel === undefined ? {} : { rightPanel }, ...pending ? { rightPanelPending: true } : {},
    })
  }
  const form = stubConfigForm<LayoutPersistenceSettings>()
  const publish = (value: Partial<LayoutPersistenceSettings>): void => {
    form.publish({
      status: 'ready',
      value: { framePersistence: 'local', minPaneWidth: 264, defaultRightPanel: 'collapsed', ...value },
    })
  }
  if (settings !== 'loading') publish(settings)
  const mirror = createSnapshotStore<{ error: string | null; view?: object }>({ error: null })
  const root = new Context()
  const warn = vi.spyOn(root.logger, 'warn').mockImplementation(() => {})
  root.provide('layout', { frameGeometry: geometry, restoreFrameGeometry, setRightPanelPreference } as never)
  const register = vi.fn((options: { inject: () => object }) => {
    options.inject()
    return () => {}
  })
  const whileServed = vi.fn((_namespaces: string[], contribute: () => () => void) => contribute())
  root.provide('configForms', { get: () => form.scope, whileServed, describe: () => mirror } as never)
  root.provide('slots', { inject: (_name: string, contribute: () => () => void) => contribute(), register } as never)
  root.provide('locale', { register: () => () => {} } as never)
  const owner = root.plugin({ inject, apply })
  owners.add(owner)
  await owner.await()
  return { geometry, restoreFrameGeometry, form, mirror, publish, warn, owner, register, whileServed }
}

const stored = (value: unknown): void => { localStorage.setItem(FRAME_LAYOUT_STORAGE_KEY, JSON.stringify(value)) }

describe('frame layout persistence', () => {
  it('registers the layout form under General settings while its namespace is served', async () => {
    const { register, whileServed } = await bench()
    expect(whileServed).toHaveBeenCalledWith(['layout'], expect.any(Function))
    expect(register).toHaveBeenCalledWith(expect.objectContaining({
      name: 'settings.general.item', id: 'layout', locale: 'settings.frameLayout',
    }), expect.any(Function))
  })

  it('does not write on pagehide while there is no pending geometry change', async () => {
    await bench()
    const write = vi.spyOn(Storage.prototype, 'setItem')
    window.dispatchEvent(new Event('pagehide'))
    expect(write).not.toHaveBeenCalled()
  })

  it('restores a valid save once and floors widths at minPaneWidth', async () => {
    stored({ version: 1, sidebar: 200, rightbar: null })
    const { restoreFrameGeometry, warn } = await bench()
    expect(restoreFrameGeometry).toHaveBeenCalledTimes(1)
    expect(restoreFrameGeometry).toHaveBeenCalledWith({ sidebar: 264, rightbar: null, rightPanel: collapsed })
    expect(warn).not.toHaveBeenCalled()
  })

  it('restores the frame preference over the configured right-panel default', async () => {
    stored({ version: 1, sidebar: 320, rightbar: 440, rightPanel: fullscreen })
    const { geometry } = await bench()
    expect(geometry.getSnapshot()).toEqual({ sidebar: 320, rightbar: 440, rightPanel: fullscreen })
  })

  it('uses the configured presentation with an existing width-only record', async () => {
    stored({ version: 1, sidebar: 320, rightbar: 440 })
    const { geometry, publish } = await bench({ defaultRightPanel: 'fullscreen' })
    expect(geometry.getSnapshot()).toEqual({ sidebar: 320, rightbar: 440, rightPanel: fullscreen })

    publish({ framePersistence: 'off' })
    expect(geometry.getSnapshot()).toEqual({ sidebar: 320, rightbar: 440 })
    publish({})
    expect(geometry.getSnapshot()).toEqual({ sidebar: 320, rightbar: 440, rightPanel: collapsed })
  })

  it('records an explicit dismissal when the width-only record matched the final presentation', async () => {
    stored({ version: 1, sidebar: 320, rightbar: 440 })
    const { geometry } = await bench()
    const layout = geometry.getSnapshot()
    geometry.set({ ...layout, rightPanel: { expanded: true, mode: 'push' } })
    geometry.set({ ...layout, rightPanel: collapsed })
    window.dispatchEvent(new Event('pagehide'))
    expect(JSON.parse(localStorage.getItem(FRAME_LAYOUT_STORAGE_KEY)!)).toMatchObject({ rightPanel: collapsed })
  })

  it('remembers a dismissal during startup even when it returns to the provisional presentation', async () => {
    stored({ version: 1, sidebar: 320, rightbar: 440, rightPanel: fullscreen })
    const { geometry, publish } = await bench('loading')
    const layout = geometry.getSnapshot()
    geometry.set({ ...layout, rightPanel: { expanded: true, mode: 'push' } })
    geometry.set({ ...layout, rightPanel: collapsed })
    publish({})
    expect(geometry.getSnapshot().rightPanel).toEqual({ expanded: false, mode: 'fullscreen' })
  })

  it('saves the last preference when the page is reloaded before the debounce', async () => {
    const { geometry, owner } = await bench()
    geometry.set({ sidebar: 320, rightbar: 440, rightPanel: fullscreen })
    window.dispatchEvent(new Event('pagehide'))
    await owner.dispose()

    const restarted = await bench()
    expect(restarted.geometry.getSnapshot()).toEqual({ sidebar: 320, rightbar: 440, rightPanel: fullscreen })
  })

  it('keeps a closed sidebar closed and floors a saved right panel', async () => {
    stored({ version: 1, sidebar: 0, rightbar: 100 })
    const { restoreFrameGeometry } = await bench()
    expect(restoreFrameGeometry).toHaveBeenCalledWith({ sidebar: 0, rightbar: 264, rightPanel: collapsed })
  })

  it('waits for the settings to resolve before restoring', async () => {
    stored({ version: 1, sidebar: 300, rightbar: 400 })
    const { restoreFrameGeometry, publish } = await bench('loading')
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    publish({})
    expect(restoreFrameGeometry).toHaveBeenCalledTimes(1)
    expect(restoreFrameGeometry).toHaveBeenCalledWith({ sidebar: 300, rightbar: 400, rightPanel: collapsed })
  })

  it('releases the provisional frame if the first settings read fails', async () => {
    const { geometry, mirror, publish } = await bench('loading')
    expect(geometry.getSnapshot().rightPanelPending).toBe(true)
    mirror.set({ error: 'Settings unavailable' })
    expect(geometry.getSnapshot().rightPanel).toBeUndefined()
    expect(geometry.getSnapshot().rightPanelPending).toBeUndefined()
    mirror.set({ error: null })
    publish({ defaultRightPanel: 'expanded' })
    expect(geometry.getSnapshot().rightPanel).toEqual({ expanded: true, mode: 'push' })
    expect(geometry.getSnapshot().rightPanelPending).toBeUndefined()
  })

  it('does not retain frame ownership if the returned section cannot be decoded', async () => {
    const { geometry, mirror } = await bench('loading')
    expect(geometry.getSnapshot().rightPanelPending).toBe(true)
    mirror.set({ error: null, view: {} })
    expect(geometry.getSnapshot().rightPanel).toBeUndefined()
  })

  it('merges an early resize and expansion without replacing the saved manual mode', async () => {
    stored({ version: 1, sidebar: 320, rightbar: 440, rightPanel: { expanded: false, mode: 'fullscreen' } })
    const { geometry, publish } = await bench('loading')
    geometry.set({ ...geometry.getSnapshot(), rightbar: 580 })
    geometry.set({ ...geometry.getSnapshot(), rightPanel: { expanded: true, mode: 'push' } })
    publish({})
    expect(geometry.getSnapshot()).toEqual({ sidebar: 320, rightbar: 580, rightPanel: fullscreen })
  })

  it('retains a manual choice made before the local mode resolves', async () => {
    stored({ version: 1, sidebar: 320, rightbar: 440, rightPanel: collapsed })
    const { geometry, form, publish } = await bench('loading')
    expect(geometry.getSnapshot().rightPanel).toEqual(collapsed)
    geometry.set({ ...geometry.getSnapshot(), sidebar: 360, rightPanel: fullscreen })
    form.publish({ status: 'loading' })
    expect(geometry.getSnapshot().rightPanel).toEqual(fullscreen)
    publish({})
    window.dispatchEvent(new Event('pagehide'))
    expect(geometry.getSnapshot()).toEqual({ sidebar: 360, rightbar: 440, rightPanel: fullscreen })
    expect(JSON.parse(localStorage.getItem(FRAME_LAYOUT_STORAGE_KEY)!)).toMatchObject({ rightPanel: fullscreen })
  })

  it('releases presentation and cancels saves when the Host stops serving the namespace', async () => {
    const { geometry, form, publish } = await bench()
    const write = vi.spyOn(Storage.prototype, 'setItem')
    geometry.set({ ...geometry.getSnapshot(), rightPanel: fullscreen })
    form.publish({ status: 'unavailable' })
    expect(geometry.getSnapshot().rightPanel).toBeUndefined()
    window.dispatchEvent(new Event('pagehide'))
    expect(write).not.toHaveBeenCalled()
    publish({})
    expect(geometry.getSnapshot().rightPanel).toEqual(collapsed)
  })

  it('does nothing until a ready snapshot arrives, and not at all while off', async () => {
    stored({ version: 1, sidebar: 300, rightbar: 400 })
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { restoreFrameGeometry, form, geometry, warn } = await bench('loading')
    form.publish({ status: 'unavailable' })
    expect(getItem).not.toHaveBeenCalled()
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    form.publish({ status: 'ready', value: { framePersistence: 'off', minPaneWidth: 264, defaultRightPanel: 'collapsed' } })
    geometry.set({ sidebar: 350, rightbar: 450 })
    await vi.advanceTimersByTimeAsync(500)
    expect(getItem).not.toHaveBeenCalled()
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('does nothing when the form never resolves', async () => {
    stored({ version: 1, sidebar: 300, rightbar: 400 })
    const { restoreFrameGeometry, geometry } = await bench('loading')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    geometry.set({ sidebar: 350, rightbar: 450 })
    await vi.advanceTimersByTimeAsync(500)
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
  })

  it('writes the geometry the layout actually applied, not the requested one', async () => {
    stored({ version: 1, sidebar: 300, rightbar: 700 })
    const { geometry } = await bench({}, (requested, store) => {
      store.set({ ...requested, rightbar: 560 })
    })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    geometry.set({ sidebar: 300, rightbar: 560, rightPanel: collapsed })
    await vi.advanceTimersByTimeAsync(300)
    expect(setItem).not.toHaveBeenCalled()
    geometry.set({ sidebar: 300, rightbar: 500 })
    await vi.advanceTimersByTimeAsync(300)
    expect(setItem).toHaveBeenCalledTimes(1)
  })

  it('debounces a drag into one versioned write', async () => {
    const { geometry } = await bench()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    for (const sidebar of [300, 320, 340]) {
      geometry.set({ sidebar, rightbar: 500 })
      await vi.advanceTimersByTimeAsync(50)
    }
    expect(setItem).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem(FRAME_LAYOUT_STORAGE_KEY)!)).toEqual({ version: 1, sidebar: 340, rightbar: 500 })
  })

  it('does not rewrite the geometry it just restored', async () => {
    stored({ version: 1, sidebar: 300, rightbar: 400, rightPanel: collapsed })
    const { geometry } = await bench()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    geometry.set({ sidebar: 320, rightbar: 400, rightPanel: collapsed })
    geometry.set({ sidebar: 300, rightbar: 400, rightPanel: collapsed })
    await vi.advanceTimersByTimeAsync(300)
    expect(setItem).not.toHaveBeenCalled()
  })

  it.each([
    ['corrupt JSON', '{nope'],
    ['unknown version', JSON.stringify({ version: 2, sidebar: 300, rightbar: null })],
    ['non-numeric sidebar', JSON.stringify({ version: 1, sidebar: '300', rightbar: null })],
    ['negative sidebar', JSON.stringify({ version: 1, sidebar: -1, rightbar: null })],
    ['non-finite rightbar', '{"version":1,"sidebar":300,"rightbar":1e999}'],
    ['invalid presentation', JSON.stringify({ version: 1, sidebar: 300, rightbar: null, rightPanel: { expanded: true, mode: 'float' } })],
    ['missing rightbar', JSON.stringify({ version: 1, sidebar: 300 })],
    ['non-object', '42'],
  ])('discards %s with one diagnostic and no restore', async (_name, raw) => {
    localStorage.setItem(FRAME_LAYOUT_STORAGE_KEY, raw)
    const { restoreFrameGeometry, warn } = await bench()
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(localStorage.getItem(FRAME_LAYOUT_STORAGE_KEY)).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('emits exactly one diagnostic when the invalid record cannot be removed either', async () => {
    localStorage.setItem(FRAME_LAYOUT_STORAGE_KEY, '{nope')
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('locked') })
    const { restoreFrameGeometry, warn } = await bench()
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('cleanup failed: locked')
  })

  it("neither restores nor saves in 'off' mode", async () => {
    stored({ version: 1, sidebar: 300, rightbar: 400 })
    const { geometry, restoreFrameGeometry } = await bench({ framePersistence: 'off' })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    geometry.set({ sidebar: 350, rightbar: 450 })
    await vi.advanceTimersByTimeAsync(500)
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
  })

  it("stops saving, including a pending write, when the mode flips to 'off'", async () => {
    const { geometry, publish } = await bench()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    geometry.set({ sidebar: 350, rightbar: null })
    publish({ framePersistence: 'off' })
    await vi.advanceTimersByTimeAsync(500)
    expect(setItem).not.toHaveBeenCalled()
    geometry.set({ sidebar: 355, rightbar: null })
    await vi.advanceTimersByTimeAsync(500)
    expect(setItem).not.toHaveBeenCalled()
    publish({ framePersistence: 'local' })
    geometry.set({ sidebar: 360, rightbar: null })
    await vi.advanceTimersByTimeAsync(300)
    expect(setItem).toHaveBeenCalledTimes(1)
  })

  it('reports a write failure once and keeps attempting later writes', async () => {
    const { geometry, warn } = await bench()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    geometry.set({ sidebar: 300, rightbar: null })
    await vi.advanceTimersByTimeAsync(300)
    geometry.set({ sidebar: 310, rightbar: null })
    await vi.advanceTimersByTimeAsync(300)
    expect(setItem).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('starts with one diagnostic when localStorage is missing', async () => {
    vi.stubGlobal('localStorage', undefined)
    const { geometry, restoreFrameGeometry, warn } = await bench()
    geometry.set({ sidebar: 300, rightbar: null })
    await vi.advanceTimersByTimeAsync(300)
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('starts with one diagnostic when reading localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    const { restoreFrameGeometry, warn } = await bench()
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('retries after a failed write and succeeds', async () => {
    const { geometry, warn } = await bench()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota') })
    geometry.set({ sidebar: 300, rightbar: null })
    await vi.advanceTimersByTimeAsync(300)
    geometry.set({ sidebar: 310, rightbar: null })
    await vi.advanceTimersByTimeAsync(300)
    expect(setItem).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem(FRAME_LAYOUT_STORAGE_KEY)!)).toMatchObject({ sidebar: 310 })
  })

  it('does not throw when storage disappears before a save', async () => {
    const { geometry, warn } = await bench()
    vi.stubGlobal('localStorage', undefined)
    geometry.set({ sidebar: 300, rightbar: null })
    await vi.advanceTimersByTimeAsync(300)
    expect(warn).not.toHaveBeenCalled()
  })

  it('reports once when the localStorage getter throws', async () => {
    vi.stubGlobal('localStorage', undefined)
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked') } })
    const { restoreFrameGeometry, warn } = await bench()
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('records the first manual change after re-enabling even if it returns to the current default', async () => {
    stored({ version: 1, sidebar: 280, rightbar: null, rightPanel: fullscreen })
    const { geometry, publish } = await bench({ framePersistence: 'off' })
    publish({})
    geometry.set({ ...geometry.getSnapshot(), rightPanel: fullscreen })
    geometry.set({ ...geometry.getSnapshot(), rightPanel: collapsed })
    await vi.advanceTimersByTimeAsync(300)
    expect(JSON.parse(localStorage.getItem(FRAME_LAYOUT_STORAGE_KEY)!)).toMatchObject({ rightPanel: collapsed })
  })

  it('starts saving without restoring when switched from off to local', async () => {
    stored({ version: 1, sidebar: 300, rightbar: 400 })
    const { geometry, publish, restoreFrameGeometry } = await bench({ framePersistence: 'off' })
    publish({ framePersistence: 'local' })
    expect(restoreFrameGeometry).not.toHaveBeenCalled()
    geometry.set({ sidebar: 320, rightbar: 400 })
    await vi.advanceTimersByTimeAsync(300)
    expect(JSON.parse(localStorage.getItem(FRAME_LAYOUT_STORAGE_KEY)!)).toMatchObject({ sidebar: 320 })
  })

  it('releases its subscriptions and timer on dispose', async () => {
    const { geometry, form, owner } = await bench()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    geometry.set({ sidebar: 300, rightbar: null })
    await owner.dispose()
    await vi.advanceTimersByTimeAsync(500)
    expect(setItem).not.toHaveBeenCalled()
    expect(form.listenerCount()).toBe(0)
  })
})
