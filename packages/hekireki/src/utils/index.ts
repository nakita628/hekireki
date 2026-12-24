// The functions any module may need. Each does one thing with its arguments and stands alone: this
// module imports nothing, declares nothing but them, and none calls another
// (`custom/standalone-function`). What needs a table, a package, Prisma's types or another function
// is in the directory of its subject: annotation, literal, naming, prisma, sql.

/** Whether a value is a list, as `Array.isArray` says, but narrowing a `readonly` one too. */
export function isReadonlyArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

/** Whether a value is an object of any kind, a list included: not null, which `typeof` calls one. */
export function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

/** Whether a value is an object with properties to read: not null, and not a list. */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Whether a value is an object with a function under each of the names, its own or inherited: how a
 * module or a client the project brings is told from another.
 */
export function hasMethods(value: unknown, names: readonly string[]): value is object {
  return (
    typeof value === 'object' &&
    value !== null &&
    names.every((name) => typeof Reflect.get(value, name) === 'function')
  )
}

/** The items in runs of at most `size`, in order: a batch of rows per statement. */
export function chunks<T>(items: readonly T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  )
}

/** Whether two lists hold the same items in the same order. */
export function isSameList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

/** The value as a list to spread into another: its one item, or none for null. */
export function nonNull<T>(value: T | null) {
  return value === null ? [] : [value]
}

/** The items by their `name`, to look one up without going through the list. */
export function indexByName<T extends { readonly name: string }>(items: readonly T[]) {
  return new Map(items.map((item) => [item.name, item]))
}

/** The items of those names, in the order of the names; a name that has none is left out. */
export function itemsNamed<T>(names: readonly string[], items: ReadonlyMap<string, T>) {
  return names.flatMap((name) => {
    const item = items.get(name)
    return item === undefined ? [] : [item]
  })
}

/** Orders two strings by their UTF-16 code units, the same on every machine and in every locale. */
export function compareCodeUnits(a: string, b: string) {
  if (a < b) return -1
  return a > b ? 1 : 0
}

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
 * The issues a schema (zod, or any Standard Schema) found, a line each: where in the value, and what
 * is wrong there.
 *
 * @example
 * issueLines([{ path: ['decisions', 0, 'kind'], message: 'Invalid input' }])
 * // ['decisions.0.kind: Invalid input']
 * issueLines([{ path: [], message: 'Expected an object' }])
 * // ['(root): Expected an object']
 */
export function issueLines(
  issues: readonly {
    readonly path?: readonly unknown[] | undefined
    readonly message: string
  }[],
) {
  return issues.map(
    ({ path = [], message }) => `${path.map(String).join('.') || '(root)'}: ${message}`,
  )
}

/**
 * A double as a language reads it that tells one from an integer by its fraction.
 *
 * @example
 * floatLiteral(1) // '1.0'
 * floatLiteral(0.5) // '0.5'
 */
export function floatLiteral(value: number) {
  const text = String(value)
  return /^-?\d+$/u.test(text) ? `${text}.0` : text
}

/**
 * The whole number above zero that a text or a value spells, such as the length of `nanoid(16)` or
 * `VarChar(255)`; null for anything else, and for nothing.
 *
 * @example
 * positiveInteger('16') // 16
 * positiveInteger('0') // null
 */
export function positiveInteger(value: unknown) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

/** A whole number in at least `width` digits, two unless given: the month of a date, the hour of a time. */
export function zeroPadded(value: number, width = 2) {
  return String(value).padStart(width, '0')
}

/** The text with its first character in upper case, the rest as it is. */
export function upperFirst(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The text with its first character in lower case: a model's Prisma Client delegate, a label. */
export function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1)
}

/**
 * A camelCase or PascalCase name in snake_case. An acronym is one word, and joins what follows it.
 *
 * @example
 * makeSnakeCase('createdAt') // 'created_at'
 * makeSnakeCase('HTMLParser') // 'htmlparser'
 */
export function makeSnakeCase(name: string) {
  return name.replaceAll(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase()
}

/**
 * A snake_case name in PascalCase; the casing inside a word is the author's and is kept.
 *
 * @example
 * makePascalCase('order_lineItem') // 'OrderLineItem'
 */
export function makePascalCase(name: string) {
  return name
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
}

/**
 * A Prisma name as the name of a type: in PascalCase, but a word in capitals throughout is
 * lower-cased after its first letter, and a name that would start with a digit gets an underscore.
 * Any other casing is the schema author's and is kept.
 *
 * @example
 * makeTypeName('PENDING_REVIEW') // 'PendingReview'
 * makeTypeName('userID') // 'UserID'
 * makeTypeName('1st') // '_1st'
 */
export function makeTypeName(name: string) {
  const text = name
    .split('_')
    .map((word) => {
      const rest = word.slice(1)
      return `${word.charAt(0).toUpperCase()}${word === word.toUpperCase() ? rest.toLowerCase() : rest}`
    })
    .join('')
  return /^\p{L}/u.test(text) ? text : `_${text}`
}

/**
 * A text between double quotes with a backslash before each backslash and quote in it, and nothing
 * else changed: an element of a PostgreSQL array literal, a string of YAML on one line.
 *
 * @example
 * backslashQuoted('say "hi"') // '"say \\"hi\\""'
 */
export function backslashQuoted(value: string) {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

/**
 * A double-quoted string literal, as Python and Rust read one: a backslash, a quote and a line break
 * are escaped. A language in which something else is special between the quotes, such as Ruby's
 * `#{`, escapes that in the result.
 *
 * @example
 * doubleQuoted('say "hi"') // '"say \\"hi\\""'
 */
export function doubleQuoted(value: string) {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
  return `"${escaped}"`
}

/**
 * A single-quoted TypeScript string literal: a backslash, a quote and a line break are escaped, so
 * a name holding any of them (`@map("rock 'n' roll")`) is written as the string it is.
 */
export function tsString(value: string) {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
  return `'${escaped}'`
}

/**
 * A text with every character escaped that cannot stand raw between the quotes of a C# or a Kotlin
 * string: those in `escapes` as it says, and a C0 or C1 control or a Unicode line terminator as
 * `\uXXXX`. A surrogate pair passes through as its two halves.
 *
 * @example
 * escapedText('a\u0007b"', new Map([['"', '\\"']])) // 'a\\u0007b\\"'
 */
export function escapedText(value: string, escapes: ReadonlyMap<string, string>) {
  return Array.from({ length: value.length }, (_, index) => value.charAt(index))
    .map((char) => {
      const code = char.codePointAt(0) ?? 0
      const isControl =
        code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x20_28 || code === 0x20_29
      const unicode = `\\u${code.toString(16).toUpperCase().padStart(4, '0')}`
      return escapes.get(char) ?? (isControl ? unicode : char)
    })
    .join('')
}

/**
 * Texts that need no escaping, such as the names in a schema, each in quotes and with commas between
 * them.
 *
 * @example
 * quotedList(['theme', 'wireStyle']) // '"theme", "wireStyle"'
 * quotedList(['USER', 'ADMIN'], "'") // "'USER', 'ADMIN'"
 */
export function quotedList(items: readonly string[], quote = '"') {
  return items.map((item) => `${quote}${item}${quote}`).join(', ')
}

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
  const elements = values.map(
    (value) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`,
  )
  return `'{${elements.join(',').replaceAll("'", "''")}}'`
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

/**
 * The prose of a `///` comment as the line comments of a language: its `marker`, indented as the
 * commented line is, before each line, and alone on a blank one. No lines when there is no prose.
 *
 * @example
 * commentLines('First.\n\nSecond.', '  //') // ['  // First.', '  //', '  // Second.']
 */
export function commentLines(text: string | undefined, marker: string) {
  if (text === undefined || text === '') return []
  return text.split('\n').map((line) => (line === '' ? marker : `${marker} ${line}`))
}

/**
 * The prose of a `///` comment as a JSDoc comment (also KDoc and PHPDoc) at `indent`: no lines
 * when there is none, one line `/** … *\/` for one line of prose, and a block for more. A `*\/` in
 * the text cannot close the comment early.
 */
export function docBlockLines(text: string | undefined, indent: string) {
  if (text === undefined) return []
  const prose = text.replaceAll('*/', '*\\/')
  if (!prose.includes('\n')) return [`${indent}/** ${prose} */`]
  const lines = prose
    .split('\n')
    .map((line) => (line === '' ? `${indent} *` : `${indent} * ${line}`))
  return [`${indent}/**`, ...lines, `${indent} */`]
}

/**
 * Whether a host name is this machine's own: `localhost` or a name under it, or a loopback address,
 * the IPv6 one with or without its brackets.
 */
export function isLoopbackHostname(hostname: string) {
  const bare = hostname.replace(/^\[(.*)\]$/u, '$1').toLowerCase()
  return (
    bare === 'localhost' || bare.endsWith('.localhost') || bare === '127.0.0.1' || bare === '::1'
  )
}

/**
 * A setting of a generator block that takes one text: the first of a list, undefined where it is not
 * set. Prisma hands a setting over as text, or as a list of texts where the schema writes `[...]`.
 */
export function getString(v: string | string[] | undefined) {
  if (typeof v === 'string') return v
  return Array.isArray(v) ? v[0] : undefined
}

/** A setting that takes one text or several, as a list; undefined where it is not set. */
export function getStrings(v: string | string[] | undefined) {
  if (typeof v === 'string') return [v]
  return Array.isArray(v) ? v : undefined
}

/** Whether a setting is on: `true`, as a boolean, a text or the first of a list. */
export function getBool(v: unknown) {
  return v === true || v === 'true' || (Array.isArray(v) && v[0] === 'true')
}

/** The provider of the schema's datasource, which the code is written for; undefined for a schema without one. */
export function activeProvider(options: {
  readonly datasources: readonly { readonly activeProvider: string }[]
}) {
  return options.datasources[0]?.activeProvider
}

/** Whether the database is PostgreSQL or CockroachDB, which takes PostgreSQL's types, arrays and drivers. */
export function isPostgresFamily(
  provider: string | null | undefined,
): provider is 'postgresql' | 'cockroachdb' {
  return provider === 'postgresql' || provider === 'cockroachdb'
}

/** Whether the provider is a database SQL is written for. */
export function isSqlProvider(
  provider: string | null | undefined,
): provider is 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite' {
  return (
    provider === 'postgresql' ||
    provider === 'cockroachdb' ||
    provider === 'mysql' ||
    provider === 'sqlite'
  )
}

/** The dialect a database's SQL and column types are in: PostgreSQL's for CockroachDB, else its own. */
export function dialectOf(provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite') {
  return provider === 'cockroachdb' ? 'postgresql' : provider
}

/**
 * The dialect of any provider a schema may declare, `postgres` being Prisma's other name for
 * `postgresql`; null for a database no SQL is written for, and for a schema without a datasource.
 */
export function dialectOrNull(
  provider: string | null | undefined,
): 'postgresql' | 'mysql' | 'sqlite' | null {
  if (provider === 'postgres' || provider === 'cockroachdb') return 'postgresql'
  return provider === 'postgresql' || provider === 'mysql' || provider === 'sqlite'
    ? provider
    : null
}

/**
 * The name something in the schema has in the database: the one `@map` or `@@map` gives a model, a
 * field, an enum or one of its values, or else its own.
 *
 * @example
 * dbNameOf({ name: 'createdAt', dbName: 'created_at' }) // 'created_at'
 * dbNameOf({ name: 'email', dbName: null }) // 'email'
 */
export function dbNameOf(item: {
  readonly name: string
  readonly dbName?: string | null | undefined
}) {
  return item.dbName ?? item.name
}

/** The names of the fields a model or an index lists, in its order. */
export function fieldNamesOf(item: { readonly fields: readonly { readonly name: string }[] }) {
  return item.fields.map((field) => field.name)
}

/** The column a field of `model` named `fieldName` is stored in; the name itself where there is no such field. */
export function fieldColumn(
  model:
    | {
        readonly fields: readonly {
          readonly name: string
          readonly dbName?: string | null | undefined
        }[]
      }
    | undefined,
  fieldName: string,
) {
  return model?.fields.find((field) => field.name === fieldName)?.dbName ?? fieldName
}

/**
 * The columns of the fields of `model` that a key, an index or a relation names, in its order. None
 * for a relation field that names none, being the end without the foreign key.
 */
export function fieldColumns(
  model:
    | {
        readonly fields: readonly {
          readonly name: string
          readonly dbName?: string | null | undefined
        }[]
      }
    | undefined,
  fieldNames: readonly string[] | undefined,
) {
  const columns = new Map(model?.fields.map((field) => [field.name, field.dbName]))
  return (fieldNames ?? []).map((name) => columns.get(name) ?? name)
}

/** The field a model marks `@id`; undefined for one whose key is an `@@id`, or that has none. */
export function idFieldOf<F extends { readonly isId: boolean }>(
  model: { readonly fields: readonly F[] } | undefined,
) {
  return model?.fields.find((field) => field.isId)
}

/** Whether any field of the models passes a test: what a generated file has to bring along. */
export function someField<F>(
  models: readonly { readonly fields: readonly F[] }[],
  test: (field: F) => boolean,
) {
  return models.some((model) => model.fields.some((field) => test(field)))
}

/**
 * Whether a field is a column: a scalar or an enum. Not a relation, nor a field of an `Unsupported`
 * type, which Prisma Client cannot read (DMMF leaves it out of the model itself).
 */
export function isScalarField(field: { readonly kind: string }) {
  return field.kind === 'scalar' || field.kind === 'enum'
}

/** The fields a column is written for: the scalars and the enums. */
export function scalarFieldsOf<F extends { readonly kind: string }>(model: {
  readonly fields: readonly F[]
}) {
  return model.fields.filter((field) => field.kind === 'scalar' || field.kind === 'enum')
}

/** The relation fields of a model, the end that holds the foreign key and the other alike. */
export function relationFieldsOf<F extends { readonly kind: string }>(model: {
  readonly fields: readonly F[]
}) {
  return model.fields.filter((field) => field.kind === 'object')
}

/** Whether a type of Prisma's holds whole numbers: `Int`, or the 64-bit `BigInt`. */
export function isIntegerType(type: string) {
  return type === 'Int' || type === 'BigInt'
}

/** Whether a field is one DateTime, and not a list of them. */
export function isDateTime(field: {
  readonly kind: string
  readonly type: string
  readonly isList: boolean
}) {
  return field.kind === 'scalar' && field.type === 'DateTime' && !field.isList
}
