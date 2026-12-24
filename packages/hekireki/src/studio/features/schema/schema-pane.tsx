import type { SchemaHighlight } from 'er-chart-react'

import { SchemaCanvas } from './schema-view.js'

type Schema = Parameters<typeof SchemaCanvas>[0]['schema']

function SchemaBody({
  schema,
  touched,
}: {
  readonly schema: Schema | null
  readonly touched: SchemaHighlight | null
}) {
  if (schema === null) return null
  if (schema.models.length === 0) {
    return <div className="p-6 text-muted">No models in the schema.</div>
  }
  return <SchemaCanvas schema={schema} focus={null} touched={touched} compact />
}

/**
 * The schema beside an editor, the whole height of the page: what the text in the editor touches is
 * lit up, and `note` says in the title bar what that is.
 */
export function SchemaPane({
  schema,
  touched,
  note,
}: {
  readonly schema: Schema | null
  /** What is touched, by the lowercased name of its table; null while nothing is. */
  readonly touched: SchemaHighlight | null
  readonly note: string
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <div className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2 text-code text-muted">
        <span className="heading mb-0">Schema</span>
        <span className="truncate">{note}</span>
      </div>
      <SchemaBody schema={schema} touched={touched} />
    </div>
  )
}
