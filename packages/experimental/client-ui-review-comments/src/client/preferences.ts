/** Browser preferences shared by the review tray and the send operation. */
import { createSnapshotStore, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ReviewPromptConfig } from './prompt.ts'

const KEY = 'dsh.review-comments.preferences.v1'
const DEFAULTS: ReviewPromptConfig = { includeHunkContext: true, maxCommentsPerBatch: 50 }

/** Storage for the browser's complete review preference envelope. */
export interface PreferenceStorage {
  read(): string | null
  write(value: string): void
}

interface Preferences {
  readonly state: ObservableSnapshot<{
    readonly value: ReviewPromptConfig
    readonly recovered: boolean
    readonly unsaved: boolean
  }>
  apply(this: void, includeHunkContext: boolean, input: string): boolean
}

const browserStorage: PreferenceStorage = {
  read: () => localStorage.getItem(KEY),
  write: (raw) => { localStorage.setItem(KEY, raw) },
}

/**
 * Parse the user's exact integer input without rounding or accepting numeric shorthand.
 * @param input - decimal count from the text box.
 * @returns a positive safe integer, or undefined for invalid input.
 */
export function parseLimit(input: string): number | undefined {
  return /^[0-9]+$/u.test(input) && !/\s/u.test(input) && validLimit(Number(input)) ? Number(input) : undefined
}

function validLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function parseSaved(raw: string): ReviewPromptConfig | undefined {
  let value: unknown
  try { value = JSON.parse(raw) } catch (_error) { return undefined }
  if (value === null || typeof value !== 'object' || !('version' in value) || value.version !== 1
    || !('includeHunkContext' in value) || typeof value.includeHunkContext !== 'boolean'
    || !('maxCommentsPerBatch' in value) || !validLimit(value.maxCommentsPerBatch)) return undefined
  return { includeHunkContext: value.includeHunkContext, maxCommentsPerBatch: value.maxCommentsPerBatch }
}

/**
 * Restore one atomic preference value, keeping valid changes usable if local storage fails.
 * @param storage - browser storage adapter.
 * @returns the accepted snapshot and explicit commit action.
 */
export function createPreferences(storage: PreferenceStorage = browserStorage): Preferences {
  const write = (value: ReviewPromptConfig): boolean => {
    try { storage.write(JSON.stringify({ version: 1, ...value })); return true } catch (_error) { return false }
  }
  const restore = () => {
    let raw: string | null
    try { raw = storage.read() } catch (_error) { return { value: DEFAULTS, recovered: false, unsaved: true } }
    if (raw === null) return { value: DEFAULTS, recovered: false, unsaved: false }
    const value = parseSaved(raw)
    return value === undefined ? { value: DEFAULTS, recovered: true, unsaved: !write(DEFAULTS) }
      : { value, recovered: false, unsaved: false }
  }
  const state = createSnapshotStore(restore())
  return {
    state,
    apply(includeHunkContext: boolean, input: string): boolean {
      const maxCommentsPerBatch = parseLimit(input)
      if (maxCommentsPerBatch === undefined) return false
      const value = { includeHunkContext, maxCommentsPerBatch }
      state.set({ value, recovered: false, unsaved: !write(value) })
      return true
    },
  }
}
