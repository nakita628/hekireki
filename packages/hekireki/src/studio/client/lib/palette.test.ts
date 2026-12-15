import { readFileSync } from 'node:fs'

import { PALETTES } from 'er-chart-react'
import { describe, expect, it } from 'vite-plus/test'

// The ER diagram is drawn by er-chart-react in its own palette, on the canvas and in what it
// downloads; everything beside it (the fields table, the sidebar, the data grid) is painted from
// the `--c-*` values of styles.css. The two are one palette kept in two places, so a colour
// changed in one of them alone shows up as a page whose diagram disagrees with the rest of it.
describe('the palette the ER diagram is drawn in', () => {
  const NAMES = {
    canvas: 'canvas',
    surface: 'surface',
    ink: 'ink',
    muted: 'muted',
    faint: 'faint',
    lineStrong: 'line-strong',
    accent: 'accent',
    node: 'node',
    nodeText: 'node-text',
    edge: 'edge',
    dots: 'dots',
    key: 'key',
    unique: 'unique',
    enumeration: 'enum',
  } as const satisfies Partial<Record<keyof (typeof PALETTES)['light'], string>>

  /** The `--c-*` values of one block of styles.css. */
  function tokensOf(theme: 'light' | 'dark') {
    const css = readFileSync(new URL('../styles.css', import.meta.url).pathname, 'utf8')
    const start = css.indexOf(theme === 'light' ? ':root {' : '.dark {')
    const block = css.slice(start, css.indexOf('}', start))
    return Object.fromEntries(
      [...block.matchAll(/--c-(?<name>[a-z0-9-]+):\s*(?<value>#[0-9a-f]+)/gu)].map((match) => [
        match.groups?.['name'],
        match.groups?.['value'],
      ]),
    )
  }

  it.each(['light', 'dark'] as const)('matches the stylesheet in %s', (theme) => {
    const tokens = tokensOf(theme)
    const palette = PALETTES[theme]
    expect(
      Object.entries(NAMES).map(([key]) => [key, palette[key as keyof typeof NAMES]]),
    ).toStrictEqual(Object.entries(NAMES).map(([key, token]) => [key, tokens[token]]))
  })
})
