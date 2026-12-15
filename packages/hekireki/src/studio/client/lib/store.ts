import type { Theme } from 'er-chart-react'
import {
  applyTheme,
  loadString,
  nextTheme,
  prefersDark,
  resolveTheme,
  saveString,
} from 'er-studio-react'
import { create } from 'zustand'

import { nextWireStyle, resolveWireStyle, WIRE_STYLE_KEY } from './wire-style.js'
import type { WireStyle } from './wire-style.js'

type Connection = 'connecting' | 'live' | 'offline'

type UiStore = {
  readonly theme: Theme
  /** How the ER diagram's wires run, on every canvas and in what it downloads. */
  readonly wireStyle: WireStyle
  readonly connection: Connection
  readonly paletteOpen: boolean
  readonly toggleTheme: () => void
  readonly toggleWireStyle: () => void
  readonly setConnection: (connection: Connection) => void
  readonly setPaletteOpen: (open: boolean) => void
}

const THEME_KEY = 'hekireki-studio:theme'

function initialTheme() {
  const theme = resolveTheme(loadString(THEME_KEY), prefersDark())
  applyTheme(theme)
  return theme
}

export const useUiStore = create<UiStore>()((set, get) => ({
  theme: initialTheme(),
  wireStyle: resolveWireStyle(loadString(WIRE_STYLE_KEY)),
  connection: 'connecting',
  // The palette is a moment, not a setting: it opens on the shortcut and is gone again.
  paletteOpen: false,
  toggleTheme: () => {
    const theme = nextTheme(get().theme)
    saveString(THEME_KEY, theme)
    applyTheme(theme)
    set({ theme })
  },
  toggleWireStyle: () => {
    const wireStyle = nextWireStyle(get().wireStyle)
    saveString(WIRE_STYLE_KEY, wireStyle)
    set({ wireStyle })
  },
  setConnection: (connection) => {
    set({ connection })
  },
  setPaletteOpen: (paletteOpen) => {
    set({ paletteOpen })
  },
}))
