/**
 * A field's type as the ER diagram's cards write it: `[]` for a list, `?` when nullable. Written
 * here rather than asked of er-chart, which is a WebAssembly module in the browser: a page that
 * lists fields and draws no diagram does not load it for one label.
 */
export function fieldTypeLabel(field: {
  readonly type: string
  readonly isList: boolean
  readonly isRequired: boolean
}) {
  return `${field.type}${field.isList ? '[]' : ''}${field.isRequired || field.isList ? '' : '?'}`
}
