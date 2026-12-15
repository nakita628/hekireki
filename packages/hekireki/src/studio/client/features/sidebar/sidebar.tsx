import { useLocation } from '@tanstack/react-router'
import { PaletteButton, shortcutLabel, SidebarFrame } from 'er-studio-react'
import type { NavItem, StatusLine } from 'er-studio-react'
import {
  LuBook,
  LuBraces,
  LuFileText,
  LuGitCompare,
  LuList,
  LuTable,
  LuTerminal,
  LuZap,
} from 'react-icons/lu'

import { studioLink } from '../../components/studio-link.js'
import { useDb } from '../../hooks/index.js'
import { useUiStore } from '../../lib/index.js'

type Schema = {
  readonly models: readonly { readonly name: string }[]
  readonly enums: readonly { readonly name: string }[]
}

// Migrate は Studio に出さない。機能は残してあるので、戻すときはここと routes/migrate.tsx の
// コメントを外す。
const PAGES = [
  { id: 'schema', label: 'Schema', icon: <LuGitCompare />, path: '/' },
  { id: 'prisma', label: 'Prisma schema', icon: <LuFileText />, path: '/prisma' },
  { id: 'sql', label: 'SQL', icon: <LuTerminal />, path: '/sql' },
  { id: 'client', label: 'Prisma Client', icon: <LuBraces />, path: '/client' },
  { id: 'docs', label: 'Docs', icon: <LuBook />, path: '/docs' },
] as const

const BRAND = {
  name: 'Hekireki Studio',
  icon: <LuZap size={18} />,
  target: { kind: 'page', id: 'schema' },
} as const

/** The platform the browser names, or none outside a browser, where there is no navigator. */
function platformOf(browser: { readonly platform: string } | undefined) {
  return browser?.platform ?? ''
}

function connectionLabelOf(connection: string) {
  if (connection === 'live') return 'Watching'
  return connection === 'offline' ? 'Disconnected' : 'Connecting'
}

function connectionStateOf(connection: string) {
  if (connection === 'live') return 'on'
  return connection === 'offline' ? 'warn' : 'off'
}

function databaseLabelOf(
  database: { readonly dialect: string | null; readonly url: string | null } | null,
  connected: boolean,
) {
  if (database === null) return 'Database: checking…'
  return connected
    ? `${database.dialect ?? 'database'} · ${database.url ?? ''}`
    : 'No database connected'
}

/** The page a path is on: the schema's only at `/` itself, every other one under its own path. */
function pageItems(pathname: string): readonly NavItem[] {
  return PAGES.map(({ id, label, icon, path }) => ({
    id,
    label,
    icon,
    target: { kind: 'page', id },
    active: path === '/' ? pathname === '/' : pathname.startsWith(path),
  }))
}

/**
 * Studio's sidebar on er-studio-react's frame: the pages, the schema's models and enums, and what
 * Studio watches — the schema files and the database.
 */
export function Sidebar({
  schema,
  schemaPath,
  onHide,
}: {
  readonly schema: Schema | null
  readonly schemaPath: string | null
  readonly onHide: () => void
}) {
  const connection = useUiStore((s) => s.connection)
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const setPaletteOpen = useUiStore((s) => s.setPaletteOpen)
  const pathname = decodeURIComponent(useLocation({ select: (location) => location.pathname }))
  const database = useDb().data ?? null
  const connected = database?.connected ?? false
  const databaseError = database?.error ?? null
  const models: readonly NavItem[] = (schema?.models ?? []).map(({ name }) => ({
    id: name,
    label: name,
    icon: <LuTable size={15} />,
    target: { kind: 'model', name },
    active: pathname === `/models/${name}`,
  }))
  const enums: readonly NavItem[] = (schema?.enums ?? []).map(({ name }) => ({
    id: name,
    label: name,
    icon: <LuList size={15} />,
    target: { kind: 'enum', name },
    active: pathname === `/enums/${name}`,
  }))
  const status: readonly StatusLine[] = [
    {
      id: 'schema',
      label: `${connectionLabelOf(connection)}${schemaPath === null || schemaPath === '' ? '' : ` · ${schemaPath}`}`,
      state: connectionStateOf(connection),
    },
    {
      id: 'database',
      label: databaseLabelOf(database, connected),
      state: connected ? 'on' : 'off',
      ...(databaseError === null ? {} : { title: databaseError }),
    },
  ]
  return (
    <SidebarFrame
      brand={BRAND}
      theme={theme}
      onToggleTheme={toggleTheme}
      onHide={onHide}
      search={
        <PaletteButton
          shortcut={shortcutLabel('k', platformOf(globalThis.navigator))}
          label="Search the schema"
          onPress={() => {
            setPaletteOpen(true)
          }}
        />
      }
      pages={pageItems(pathname)}
      sections={[
        { title: 'Models', items: models },
        ...(enums.length > 0 ? [{ title: 'Enums', items: enums }] : []),
      ]}
      status={status}
      link={studioLink}
    />
  )
}
