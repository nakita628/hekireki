// What went wrong, as text for a person.

/** The message of what was thrown: an `Error`'s own, or anything else as text. */
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * A value as a message shows it: as JSON, or, for what JSON has no form of, a date in ISO 8601, a
 * bigint as `1n`, bytes by how many there are, and `nothing` for undefined.
 */
export function describeValue(value: unknown) {
  if (value === undefined) return 'nothing'
  if (typeof value === 'bigint') return `${value.toString()}n`
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Uint8Array) return `<${value.length} bytes>`
  return JSON.stringify(value)
}

/**
 * An issue a schema (zod, or any Standard Schema) found, on one line: where in the value, and what is
 * wrong there.
 *
 * @example
 * issueLine({ path: ['decisions', 0, 'kind'], message: 'Invalid input' })
 * // 'decisions.0.kind: Invalid input'
 * issueLine({ path: [], message: 'Expected an object' })
 * // '(root): Expected an object'
 */
export function issueLine(issue: {
  readonly path?: readonly unknown[] | undefined
  readonly message: string
}) {
  return `${(issue.path ?? []).map(String).join('.') || '(root)'}: ${issue.message}`
}

/** Every issue a schema found, on one line, a `;` between them. */
export function issueList(issues: readonly Parameters<typeof issueLine>[0][]) {
  return issues.map((issue) => issueLine(issue)).join('; ')
}
