function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** What a run or a preview sent, as er-studio-react's result pane names it: `statements`. */
export function sentOf<Statement>(data: {
  readonly queries: readonly Statement[]
  readonly durationMs: number
}) {
  return { statements: data.queries, durationMs: data.durationMs }
}

/**
 * A bound value as the SQL page takes it in its address: text, a number, a boolean or null as it
 * is, anything else (a date, bytes, JSON) as its JSON text.
 */
export function bindable(value: unknown) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  return JSON.stringify(value)
}

/**
 * What a failed request says: the `detail` of its problem body (hono's client keeps the body on
 * the error it throws), else the status line.
 */
export function problemMessage(error: unknown) {
  if (!(error instanceof Error)) return 'The query could not be run.'
  const detail: unknown = Reflect.get(error, 'detail')
  const data: unknown = isRecord(detail) ? detail['data'] : undefined
  try {
    const body: unknown = typeof data === 'string' ? JSON.parse(data) : data
    return isRecord(body) && typeof body['detail'] === 'string' ? body['detail'] : error.message
  } catch {
    return error.message
  }
}
