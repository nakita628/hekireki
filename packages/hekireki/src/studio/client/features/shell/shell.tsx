import { Link, Outlet, useLocation } from '@tanstack/react-router'
import { SchemaErrorBanner, StudioShell } from 'er-studio-react'
import type { InferResponseType } from 'hono/client'

import type { schemaClient } from '../../api/index.js'
import { useStudioEvents } from '../../hooks/events.js'
import { useSchema } from '../../hooks/index.js'
import { StudioPalette } from '../palette/palette.js'
import { Sidebar } from '../sidebar/sidebar.js'

// Whether the sidebar is folded away, as er-studio-react's shell remembers it.
const SIDEBAR_KEY = 'hekireki-studio:sidebar'

type Snapshot = InferResponseType<typeof schemaClient.schema.$get, 200>

/**
 * Says the schema on disk does not parse while a page shows its last valid version; the editor
 * says so in its own way.
 */
function StaleSchemaBanner({
  snapshot,
  pathname,
}: {
  readonly snapshot: Snapshot | null
  readonly pathname: string
}) {
  if (snapshot === null) return null
  if (snapshot.schema === null || pathname === '/prisma') return null
  const { error, diagnostics } = snapshot
  if (error === null || error === '') return null
  const firstError = diagnostics.find((diagnostic) => diagnostic.severity === 'error')
  return (
    <SchemaErrorBanner
      error={error}
      diagnostics={diagnostics}
      note="Showing the last valid version."
      action={
        <Link
          className="shrink-0 underline"
          to="/prisma"
          search={
            firstError === undefined
              ? {}
              : { file: firstError.path, line: firstError.range.start.line + 1 }
          }
        >
          Fix it in the editor
        </Link>
      }
    />
  )
}

/**
 * The Studio frame around every page, on er-studio-react's shell: the sidebar (a drawer on a
 * narrow screen), the schema-error banner and the routed page.
 */
export function Shell() {
  useStudioEvents()
  const snapshot = useSchema().data ?? null
  const schema = snapshot?.schema ?? null
  const pathname = useLocation({ select: (location) => location.pathname })
  return (
    <>
      <StudioShell
        storageKey={SIDEBAR_KEY}
        bar={<strong className="truncate text-lead">Hekireki Studio</strong>}
        // oxlint-disable-next-line react/no-unstable-nested-components -- StudioShell takes its sidebar as a function of `hide`, not as a component
        sidebar={({ hide }) => (
          <Sidebar schema={schema} schemaPath={snapshot?.files[0]?.path ?? null} onHide={hide} />
        )}
      >
        <main className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <StaleSchemaBanner snapshot={snapshot} pathname={pathname} />
          <Outlet />
        </main>
      </StudioShell>
      <StudioPalette schema={schema} />
    </>
  )
}
