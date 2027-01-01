// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { bindSnapshotSelector, stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { afterEach, expect, it } from 'vitest'
import { createLayoutSettingsForm, FrameLayoutSettings } from '../src/client/FrameLayoutSettings.tsx'
import { dictionaries } from '../src/client/locales.ts'
import type { LayoutPersistenceSettings } from '../src/settings.ts'

afterEach(cleanup)

function bench() {
  const defaults = { framePersistence: 'local', defaultRightPanel: 'collapsed', minPaneWidth: 264 } satisfies LayoutPersistenceSettings
  const form = stubConfigForm<LayoutPersistenceSettings>()
  form.publish({ status: 'ready', base: defaults, value: { ...defaults, minPaneWidth: 320 }, user: { minPaneWidth: 320 }, revision: 1, writable: true })
  const editor = createLayoutSettingsForm(form.scope)
  const { ja } = dictionaries
  const props = {
    ...editor.face, t: (key: keyof typeof ja) => ja[key], useFrameSettings: bindSnapshotSelector(editor.face.hooks.frameSettings),
  }
  const mounted = render(<FrameLayoutSettings {...props as Parameters<typeof FrameLayoutSettings>[0]} />)
  return { ja, mutate: form.mutate, dispose: () => { mounted.unmount(); editor.dispose() } }
}

it('shows translated settings and saves all three edits together', async () => {
  const { ja, mutate, dispose } = bench()
  try {
    expect(screen.getByLabelText(ja.framePersistence)).toHaveProperty('value', 'local')
    fireEvent.change(screen.getByLabelText(ja.framePersistence), { target: { value: 'off' } })
    fireEvent.change(screen.getByLabelText(ja.framePersistence), { target: { value: 'local' } })
    expect(screen.getByRole('button', { name: ja.save })).toHaveProperty('disabled', true)
    fireEvent.change(screen.getByLabelText(ja.framePersistence), { target: { value: 'off' } })
    fireEvent.change(screen.getByLabelText(ja.defaultRightPanel), { target: { value: 'fullscreen' } })
    fireEvent.change(screen.getByLabelText(ja.minPaneWidth), { target: { value: '-10' } })
    expect(screen.getByRole('button', { name: ja.save })).toHaveProperty('disabled', true)
    fireEvent.change(screen.getByLabelText(ja.minPaneWidth), { target: { value: '300' } })
    const response = Promise.withResolvers<boolean>()
    mutate.mockReturnValueOnce(response.promise)
    fireEvent.click(screen.getByRole('button', { name: ja.save }))
    expect(screen.getByLabelText(ja.framePersistence)).toHaveProperty('disabled', true)
    response.resolve(true)
    await waitFor(() => {
      expect(mutate).toHaveBeenCalledWith([
        { op: 'set', path: ['framePersistence'], value: 'off' },
        { op: 'set', path: ['defaultRightPanel'], value: 'fullscreen' },
        { op: 'set', path: ['minPaneWidth'], value: 300 },
      ], 1)
    })
  } finally { dispose() }
})

it('resets the minimum width to the configured default', async () => {
  const { ja, mutate, dispose } = bench()
  try {
    fireEvent.change(screen.getByLabelText(ja.minPaneWidth), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: ja.save }))
    await waitFor(() => { expect(mutate).toHaveBeenCalledWith([{ op: 'unset', path: ['minPaneWidth'] }], 1) })
  } finally { dispose() }
})

it.each(['1e', '0x100', '0b10'])('preserves invalid width draft %s and blocks saves', (draft) => {
  const { ja, mutate, dispose } = bench()
  try {
    const width = screen.getByLabelText(ja.minPaneWidth)
    fireEvent.change(width, { target: { value: draft } })
    expect(width).toHaveProperty('value', draft)
    expect(screen.getByRole('button', { name: ja.save })).toHaveProperty('disabled', true)
    expect(mutate).not.toHaveBeenCalled()
  } finally { dispose() }
})
