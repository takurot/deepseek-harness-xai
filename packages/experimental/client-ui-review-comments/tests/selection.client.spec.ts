import { expect, it } from 'vitest'
import { covers, createSelection, type Line } from '../src/client/selection.ts'

const first: Line = {
  seq: 8, turn: 1, path: 'src/a.ts', side: 'old', line: 4, old: 4, new: 7,
  context: { header: '@@ -1,4 +4,4 @@', lines: [{ line: 4, text: 'last' }] },
}

it('rejects crossed file and side selections, normalizes reverse ranges and isolates other turns', () => {
  const selection = createSelection()
  const key = '["A",8]'
  const other = '["A",9]'
  selection.open(key, first, undefined)
  selection.range(key)
  selection.open(key, { ...first, path: 'src/b.ts' }, undefined)
  expect(selection.state.getSnapshot()[key]).toMatchObject({ selecting: true, wrongSide: true })
  selection.open(other, { ...first, seq: 9, turn: 2 }, undefined)
  selection.open(key, { ...first, side: 'new', line: 7 }, undefined)
  expect(selection.state.getSnapshot()[key]).toMatchObject({ selecting: true, wrongSide: true })
  selection.open(key, { ...first, line: 2, old: 2, new: undefined }, undefined)
  const active = selection.state.getSnapshot()[key]
  if (active?.selecting !== false) throw new Error('range did not open the editor')
  expect(active.anchor).toMatchObject({ start: 2, end: 4, side: 'old' })
  expect(covers(active.anchor, { ...first, line: 3 })).toBe(true)
  expect(covers(active.anchor, { ...first, seq: 9 })).toBe(false)
  expect(covers(active.anchor, { ...first, side: 'new' })).toBe(false)
  selection.range(key)
  expect(selection.state.getSnapshot()[key]).toBe(active)
  selection.close(key)
  expect(selection.state.getSnapshot()[key]).toBeUndefined()
  expect(selection.state.getSnapshot()[other]).toMatchObject({ anchor: { turn: 2, start: 4, end: 4 } })
})
