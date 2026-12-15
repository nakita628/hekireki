import { createFileRoute, useLocation } from '@tanstack/react-router'
import { DocsView } from 'er-studio-react'

import { useDocs } from '../hooks/index.js'

export const Route = createFileRoute('/docs')({ component: DocsPage })

// The docs describe the last schema that parsed, so they stay up while an edit is broken; they
// are drawn by er-studio-react, which is handed the page's hash to scroll to once they are there.
function DocsPage() {
  const hash = useLocation({ select: (location) => location.hash })
  const docsQuery = useDocs()
  const docs = docsQuery.data ?? null
  if (docsQuery.isError && docs === null) {
    return <pre className="error-box m-6">Could not load the documentation.</pre>
  }
  if (docs === null) return <div className="p-10 text-muted">Loading schema…</div>
  return <DocsView docs={docs} hash={hash} />
}
