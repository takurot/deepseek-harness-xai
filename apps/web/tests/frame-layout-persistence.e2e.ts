/** Reload the real Web frame with opt-in layout persistence and a recorded Session. */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, type Locator, type Page } from 'playwright'
import { describe, expect, it, onTestFailed } from 'vitest'
import { browserLifecycle } from './browser-lifecycle.ts'
import { compareOrRefreshGolden, launchWebScaffold, seedSession, selectedSessionFixture, watchConsole, webSnapshotMode } from './scaffold.ts'
import { newEnglishPage, openSettings, saveFailureShot } from './support.ts'

const FIXTURE = new URL('../../../snapshots/web/navigation-panes/session.v3.jsonl', import.meta.url)
const EXPECTED = new URL('../../../snapshots/web/navigation-panes/frame-layout.expected.md', import.meta.url)
const PLUGIN = new URL('../../../packages/experimental/client-ui-layout-persistence/', import.meta.url)
const BUNDLE = new URL('./fixtures/plugins/fixture-frame-layout/', import.meta.url)
const STORAGE = 'dsh.frame-layout.v1'
const DOCK_STORAGE = 'dsh.sidebar-right.v1.frame-layout-e2e'

async function drag(page: Page, handle: Locator, dx: number): Promise<void> {
  const box = await handle.boundingBox()
  if (box === null) throw new Error('Frame resize handle is missing')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await page.mouse.move(x + dx, y, { steps: 4 })
  } finally {
    await page.mouse.up()
  }
}

describe.skipIf(webSnapshotMode() === 'record')('frame layout persistence', () => {
  it('restores widths and manual presentation around a recorded Session', async (test) => {
    const lifecycle = browserLifecycle(test, chromium)
    const scaffold = await lifecycle.acquire('scaffold', () => launchWebScaffold({
      profile: { hmr: false, packages: [
        { dir: fileURLToPath(PLUGIN) }, { dir: fileURLToPath(BUNDLE), enabled: true },
      ] },
    }), scaffold => scaffold.close())
    const recording = await readFile(await selectedSessionFixture(fileURLToPath(FIXTURE)), 'utf8')
    await seedSession(scaffold, recording, 'frame-layout-e2e')
    const page = await newEnglishPage(await lifecycle.launch())
    onTestFailed(() => saveFailureShot(page, 'frame-layout-persistence'))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const console = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl)
    await openSettings(page, 'en')
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await expect.poll(() => settings.getByLabel('Remember frame layout').count(), {
      message: 'The opt-in layout settings should be available',
    }).toBe(1)
    expect(console.pageErrors).toEqual([])
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    const search = page.getByRole('button', { name: 'Search sessions' })
    await search.click()
    await page.getByPlaceholder('Search session names', { exact: false }).fill('NavScenario')
    await page.getByRole('tree', { name: 'Search results' }).getByRole('treeitem').click()
    await page.getByRole('tab', { name: 'Chat', exact: true }).click()
    await page.getByText('FIRST_DONE', { exact: true }).waitFor()

    const frame = page.locator('[style*="grid-template-columns"]').filter({ has: page.locator('[data-rightbar-col]') }).last()
    const width = (): Promise<string> => frame.evaluate(element => getComputedStyle(element).gridTemplateColumns)
    const panel = page.locator('[data-sidebar-right-panel][data-sidebar-right-open]')
    const expand = page.locator('[data-sidebar-right-expand]')
    const record = (key: string) => page.evaluate(name => localStorage.getItem(name), key)
    expect(await record(DOCK_STORAGE)).toBeNull()
    await expand.click()
    await panel.waitFor()
    await drag(page, frame.locator('[data-side="sidebar"]'), 48)
    await drag(page, frame.locator('[data-side="rightbar"]'), 110)
    const wide = await width()
    expect(wide).toMatch(/^328px \d+px \d+px$/u)

    await page.setViewportSize({ width: 710, height: 900 })
    await expect.poll(async () => panel.getAttribute('data-sidebar-right-panel')).toBe('fullscreen')
    await page.reload()
    await page.getByText('FIRST_DONE', { exact: true }).waitFor()
    await expect.poll(async () => panel.getAttribute('data-sidebar-right-panel')).toBe('fullscreen')
    await page.setViewportSize({ width: 1680, height: 900 })
    await expect.poll(async () => panel.getAttribute('data-sidebar-right-panel')).toBe('push')
    await expect.poll(width).toBe(wide)

    await panel.getByRole('button', { name: 'Fullscreen', exact: true }).click()
    await page.reload()
    await page.getByText('FIRST_DONE', { exact: true }).waitFor()
    expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key) ?? 'null', STORAGE))).toMatchObject({
      sidebar: 328, rightPanel: { expanded: true, mode: 'fullscreen' },
    })
    await expect.poll(async () => panel.getAttribute('data-sidebar-right-panel')).toBe('fullscreen')
    await expect.poll(width).toBe(wide)

    await panel.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
    await expect.poll(async () => panel.getAttribute('data-sidebar-right-panel')).toBe('push')
    await compareOrRefreshGolden(fileURLToPath(EXPECTED), [
      `tracks: ${await width()}`,
      `right panel: ${await panel.getAttribute('data-sidebar-right-panel')}`,
      `dock tabs: ${await panel.locator('[data-dockkit-tab]').allTextContents()}`,
      'recorded reply: FIRST_DONE',
    ].join('\n'), webSnapshotMode())

    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
    await page.reload()
    await page.getByText('FIRST_DONE', { exact: true }).waitFor()
    await expect.poll(width).toBe('56px 978px 646px')

    await expect.poll(() => record(STORAGE)).toContain('"sidebar":0')
    const saved = await record(STORAGE)
    expect(await record(DOCK_STORAGE)).toBeNull()

    await openSettings(page, 'en')
    await page.getByLabel('Remember frame layout').selectOption('off')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => settings.getByRole('button', { name: 'Save', exact: true }).isDisabled()).toBe(true)
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    await expand.waitFor()
    expect(await record(STORAGE)).toBe(saved)
    await page.reload()
    await page.getByText('FIRST_DONE', { exact: true }).waitFor()
    await openSettings(page, 'en')
    await expect.poll(() => settings.getByLabel('Remember frame layout').inputValue()).toBe('off')
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    await expand.waitFor()
    expect(await width()).toMatch(/^280px /u)
    expect(await record(STORAGE)).toBe(saved)
    expect(console.pageErrors).toEqual([])
  })
})
