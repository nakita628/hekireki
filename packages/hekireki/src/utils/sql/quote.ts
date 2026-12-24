import { backslashQuoted } from '../literal/quoted.js'

// Names and values as SQL text, for the generators: er-sql, which quotes them for the statements
// Studio, seed and migrate run, brings a parser no generator needs.

/** A string as a SQL literal, a quote in it doubled. */
export function sqlString(value: string) {
  return `'${value.replaceAll("'", "''")}'`
}

/**
 * A PostgreSQL array literal of the values; the column's type reads each element.
 *
 * @example
 * ```sql
 * -- ['a', 'b "c"']
 * '{"a","b \"c\""}'
 * ```
 */
export function sqlArray(values: readonly string[]) {
  return sqlString(`{${values.map((value) => backslashQuoted(value)).join(',')}}`)
}

/**
 * A table, column or type name as the provider quotes one, the quote a name holds doubled.
 *
 * @example
 * ```sql
 * -- PostgreSQL, CockroachDB, SQLite
 * "User"
 * -- MySQL
 * `User`
 * -- SQL Server
 * [User]
 * ```
 */
export function quotedName(name: string, provider: string | undefined) {
  if (provider === 'mysql') return `\`${name.replaceAll('`', '``')}\``
  if (provider === 'sqlserver') return `[${name.replaceAll(']', ']]')}]`
  return `"${name.replaceAll('"', '""')}"`
}
