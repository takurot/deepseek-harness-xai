/** Real review comments round trip through the browser, Loader, and existing prompt admission. */
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { deriveReplayScript, parseSessionLog } from '@deepseek-ai/dsh-llm-replay'
import {
  assertFinalWorkspaceSnapshot, compareOrRefreshGolden, fixtureUserPrompts, launchWebScaffold,
  readPersistedEvents, seedSession, watchConsole, webSnapshotMode,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, openSettings, pinBrowserClock, pinHostClock } from './support.ts'

const ROOT = fileURLToPath(new URL('../../../snapshots/web/review-comments/', import.meta.url))
const OVERLAY = fileURLToPath(new URL('./review-comments.overlay.yml', import.meta.url))
const PLUGIN = fileURLToPath(new URL('../../../packages/experimental/client-ui-review-comments/package.json', import.meta.url))
const FIXTURE = join(ROOT, 'session.v4.jsonl')
const MODE = webSnapshotMode()

async function seed(cwd: string): Promise<void> {
  await mkdir(cwd, { recursive: true })
  await writeFile(join(cwd, 'intro.md'), '# 示例项目\n\n一个用于演示的仓库。\n')
  await writeFile(join(cwd, 'notes.txt'), 'start\n')
  await writeFile(join(cwd, '.gitignore'), '*.local\n')
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'seed']]) {
    execFileSync('git', ['-c', 'user.email=seed@example.com', '-c', 'user.name=seed', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore' })
  }
}

async function openReview(page: Page, file: string): Promise<void> {
  await page.locator('[data-changed-files]').getByRole('button', { name: `View changes to ${file}`, exact: true }).click()
  await page.locator(`[data-review-file="${file}"]`).waitFor()
}

it.skipIf(MODE === 'record').each(['acknowledged', 'receipt lost', 'cleanup refused'] as const)('sends one Review prompt when %s', async (receipt) => {
  const scratch = await mkdtemp(join(tmpdir(), 'dsh-review-comments-replay-'))
  onTestFinished(() => rm(scratch, { recursive: true, force: true }))
  const clock = pinHostClock()
  onTestFinished(() => { clock.mockRestore() })
  const snapshot = await readFile(FIXTURE, 'utf8')
  const prompt = fixtureUserPrompts(snapshot)[0]
  if (prompt === undefined) throw new Error('review fixture has no initial prompt')
  const script = deriveReplayScript(parseSessionLog(snapshot))
  const override = join(scratch, 'replay.override.json')
  await writeFile(override, JSON.stringify(script).replaceAll('{{cwd}}', JSON.stringify('{{fromRequest:Current working directory: "([^"]+)"}}').slice(1, -1)))
  const scaffold = await launchWebScaffold({
    developerTools: false, extraOverlayPath: OVERLAY, extraInstallAnchors: [PLUGIN],
    replayFixture: FIXTURE, replayOverride: override, compareReplaySession: receipt === 'acknowledged',
  })
  onTestFinished(() => scaffold.close())
  await seed(join(scaffold.workspaceCwd, 'workspace'))
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await newEnglishPage(browser)
  await pinBrowserClock(page)
  const console = watchConsole(page)
  await page.goto(scaffold.authenticatedUrl)
  await page.waitForSelector('[class*="frame"]')
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  const initial = scaffold.whenTurnSettled()
  void initial.catch(() => undefined)
  const composer = page.locator('[data-composer-input][contenteditable="true"]').first()
  await composer.fill(prompt)
  await composer.press('Enter')
  const a = await initial
  await openSettings(page, 'en')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const coding = settings.getByRole('switch', { name: 'Show coding view' })
  await coding.click()
  await expect.poll(() => coding.getAttribute('aria-checked')).toBe('true')
  await settings.getByRole('button', { name: 'Close', exact: true }).click()

  const original = scaffold.ctx.agents.get(a)?.session
  if (original?.header.cwd === undefined) throw new Error('review fixture has no live workspace')
  const changed = (await readPersistedEvents(scaffold, a)).find(event => event.type === 'workspace/changes')
  if (changed === undefined) throw new Error('review fixture did not record workspace changes')
  await assertFinalWorkspaceSnapshot(ROOT, original.header.cwd, { ignoredRootEntries: ['.git'] })
  const neighborFixture = new URL('../../../snapshots/web/seeded-history/session.v3.jsonl', import.meta.url)
  const b = await seedSession(scaffold, await readFile(neighborFixture, 'utf8'), 'review-neighbor')
  const neighborBefore = await readPersistedEvents(scaffold, b)
  const neighborWorkspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Neighbor workspace')
  await neighborWorkspace.attachSession(b)
  await scaffold.ctx.sessionController.rename({ sessionId: b, title: 'Other review session' })
  await scaffold.ctx.sessionController.rename({ sessionId: a, title: 'Review source session' })
  const sessionRow = (title: string) => page.getByRole('treeitem').filter({ hasText: title }).last()
  const review = page.locator('[data-changes-review]')
  const line = (side: string, no: number) => review.locator(`[data-review-comment-side="${side}"][data-review-comment-line="${no}"]`)
  const editor = () => review.getByRole('textbox', { name: 'Review comment' })
  const count = (n: number) => review.getByText(`Review comments (${n})`, { exact: true })
  const send = () => review.getByRole('button', { name: 'Send review comments', exact: true })

  const openPreferences = () => review.getByText('Review comment settings', { exact: true }).click()
  const limit = () => review.getByRole('textbox', { name: 'Maximum comments per message' })
  const context = () => review.getByRole('switch', { name: 'Include hunk context' })
  const applyPreferences = () => review.getByRole('button', { name: 'Apply settings' }).click()
  await page.evaluate((key) => { localStorage.setItem(key, 'null') }, `dsh.review-comments.v1.${a}`)
  await openReview(page, 'intro.md')
  await review.getByRole('alert').filter({ hasText: 'Saved drafts are damaged' }).waitFor()
  await review.getByText('Reset damaged saved drafts', { exact: true }).click()
  await review.getByRole('button', { name: 'Confirm reset of damaged drafts' }).click()
  await openPreferences()
  expect(await limit().inputValue()).toBe('50')
  expect(await context().getAttribute('aria-checked')).toBe('true')
  await limit().fill('0')
  await applyPreferences()
  await review.getByRole('alert').filter({ hasText: 'Enter a whole number' }).waitFor()
  await limit().fill('2')
  await context().click()
  await applyPreferences()
  await page.reload()
  await sessionRow('Review source session').click()
  // Extend one real recorded hunk at the transport edge without changing the
  // reviewed endpoints or the durable Session fixture.
  await page.route('**/api/changes.diff?*', async (route) => {
    const response = await route.fetch()
    const diff = await response.json() as { display: string; hunks?: Array<{ oldLines: number; newLines: number; lines: string[] }> }
    if (diff.display === 'intro.md' && diff.hunks?.[0] !== undefined) {
      const hunk = diff.hunks[0]
      hunk.oldLines += 512
      hunk.newLines += 512
      hunk.lines.push(...Array.from({ length: 512 }, (_, at) => ` Context line ${String(at + 4)}`))
    }
    await route.fulfill({ response, json: diff })
  })
  await openReview(page, 'intro.md')
  await openPreferences()
  expect(await limit().inputValue()).toBe('2')
  expect(await context().getAttribute('aria-checked')).toBe('false')
  await openPreferences()
  const old = line('old', 3)
  await old.waitFor()
  const gutters = review.locator('[data-review-comment-side]')
  expect(await gutters.count()).toBeGreaterThan(1_000)
  expect(await gutters.evaluateAll(nodes => nodes.filter(node => node instanceof HTMLButtonElement && node.tabIndex === 0).length)).toBe(0)
  const enter = review.getByRole('button', { name: 'Navigate comment lines' })
  await review.locator('[data-review-tool="wrap"]').click()
  await review.locator('[data-review-tool="wrap"]').click()
  const focused = (locator: import('playwright').Locator) => locator.evaluate(node => node === document.activeElement)
  for (let step = 0; step < 12 && !await focused(enter); step++) await page.keyboard.press('Tab')
  expect(await focused(enter)).toBe(true)
  await page.keyboard.press('Enter')
  expect(await focused(line('old', 1))).toBe(true)
  await page.keyboard.press('End')
  expect(await gutters.last().evaluate(node => node === document.activeElement)).toBe(true)
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await expect.poll(() => focused(editor())).toBe(true)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect.poll(() => focused(line('old', 1))).toBe(true)
  for (let step = 0; step < 10 && !await focused(old); step++) await page.keyboard.press('ArrowDown')
  expect(await focused(old)).toBe(true)
  await page.keyboard.press('Enter')
  await expect.poll(() => focused(editor())).toBe(true)
  await page.keyboard.type('Explain the introduction.')
  await page.keyboard.press('Escape')
  await expect.poll(() => focused(old)).toBe(true)
  await count(1).waitFor()
  await review.getByRole('button', { name: 'Split view' }).click()
  await review.getByRole('button', { name: 'Line wrap' }).click()
  expect(await old.getAttribute('data-review-comment-marked')).not.toBeNull()
  await openReview(page, 'notes.txt')
  await line('new', 2).click()
  await editor().fill('Explain the appended line.')
  await review.getByRole('button', { name: 'Done', exact: true }).click()
  await count(2).waitFor()
  await line('new', 1).click()
  await editor().fill('Remove from this batch.')
  await review.getByRole('button', { name: 'Done', exact: true }).click()
  const rejectedRequests: string[] = []
  const observe = (request: import('playwright').Request) => {
    if (new URL(request.url()).pathname === '/api/session/prompt') rejectedRequests.push(request.method())
  }
  page.on('request', observe)
  await send().click()
  await review.getByRole('alert').filter({ hasText: 'Send up to 2 comments' }).waitFor()
  expect((await readPersistedEvents(scaffold, a)).filter(event => event.type === 'user/message' && event.data.source.kind === 'user')).toHaveLength(1)
  expect(rejectedRequests).toEqual([])
  page.off('request', observe)
  await count(3).click()
  await review.getByRole('button', { name: 'Remove comment at notes.txt · New 1' }).click()

  await page.reload()
  await sessionRow('Review source session').click()
  await openReview(page, 'intro.md')
  await count(2).waitFor()
  await line('old', 1).click()
  expect(await editor().inputValue()).toBe('Explain the introduction.')
  await review.getByRole('button', { name: 'Done', exact: true }).click()

  const held = Promise.withResolvers<{ accepted: boolean }>()
  const release = Promise.withResolvers<undefined>()
  let sends = 0
  await page.route('**/api/session/prompt', async (route) => {
    sends++
    const result = await route.fetch({ maxRetries: 0 })
    try {
      const envelope = await result.json() as { result?: { ok?: boolean; value?: { accepted?: boolean } } }
      held.resolve({ accepted: envelope.result?.ok === true && envelope.result.value?.accepted === true })
      await release.promise
      if (receipt === 'receipt lost') await route.abort('failed')
      else await route.fulfill({ response: result })
    } finally {
      await result.dispose()
    }
  })
  onTestFinished(async () => {
    release.resolve(undefined)
    if (!page.isClosed()) await page.unrouteAll({ behavior: 'wait' })
  })
  const completed = scaffold.whenTurnSettled()
  void completed.catch(() => undefined)
  await send().click()
  expect(await held.promise).toEqual({ accepted: true })
  const other = sessionRow('Other review session')
  if (!await other.isVisible()) await page.getByRole('treeitem').filter({ hasText: 'Neighbor workspace' }).first().click()
  await other.click()
  await review.waitFor({ state: 'hidden' })
  if (receipt === 'cleanup refused') {
    await page.evaluate((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')
      const setItem: unknown = descriptor?.value
      if (typeof setItem !== 'function') throw new Error('Storage.setItem is required for the fault injection')
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key) throw new DOMException('Review cleanup unavailable', 'QuotaExceededError')
        Reflect.apply(setItem, this, [name, value])
      }
    }, `dsh.review-comments.v1.${a}`)
  }
  release.resolve(undefined)
  expect(await completed).toBe(a)
  const notice = receipt === 'acknowledged' ? 'Review comments sent.' : receipt === 'receipt lost'
    ? 'Could not confirm delivery.' : 'Comments were accepted, but draft copies remain.'
  await page.getByText(notice, { exact: receipt === 'acknowledged' }).first().waitFor()
  const neighborAfter = await readPersistedEvents(scaffold, b)
  expect(neighborAfter.filter(event => event.type === 'user/message')).toEqual(neighborBefore.filter(event => event.type === 'user/message'))
  if (receipt !== 'acknowledged') await page.reload()
  await sessionRow('Review source session').click()
  const chat = page.locator('[data-chat-flow-kind="user"]').last()
  await chat.getByText(`Review comments for turn 1 (comparison event ${changed.seq})`, { exact: false }).first().waitFor()
  await openReview(page, 'notes.txt')
  if (receipt !== 'acknowledged') {
    await count(2).waitFor()
    await review.getByRole('alert').filter({ hasText: 'Could not confirm delivery.' }).waitFor()
    expect(await send().isEnabled()).toBe(false)
  } else {
    await count(0).waitFor()
    await compareOrRefreshGolden(join(ROOT, 'review.expected.md'), await chat.ariaSnapshot(), MODE)
  }
  const users = (await readPersistedEvents(scaffold, a)).filter(event => event.type === 'user/message' && event.data.source.kind === 'user')
  expect(users).toHaveLength(2)
  expect(users[1]?.data).toMatchObject({ source: { kind: 'user' }, content: [{ type: 'text', text: [
    `Review comments for turn 1 (comparison event ${changed.seq})`, '', '"intro.md" — old lines 1-3',
    '    Explain the introduction.', '', '"notes.txt" — new line 2', '    Explain the appended line.',
  ].join('\n') }] })
  expect(sends).toBe(1)
  expect(console.pageErrors).toEqual([])
  expect(console.warnings).toEqual([])
}, 120_000)
