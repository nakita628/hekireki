import type { DMMF } from '@prisma/generator-helper'

// What a field's `@default` asks for. DMMF carries one as a function call (`{ name, args }`), a list
// or a plain value.

/** Whether a default is a function call: `now()`, `uuid(7)`, `dbgenerated("...")`. */
export function isFunctionDefault(
  def: DMMF.Field['default'],
): def is { readonly name: string; readonly args: readonly (string | number)[] } {
  return typeof def === 'object' && !Array.isArray(def) && 'name' in def
}

/** The function a field's `@default` calls, by its name and arguments; null for a literal, and for none. */
export function defaultFunction(field: DMMF.Field) {
  return isFunctionDefault(field.default) ? field.default : null
}

/** Whether the database numbers the field: `@default(autoincrement())`. */
export function isAutoincrement(field: DMMF.Field) {
  return defaultFunction(field)?.name === 'autoincrement'
}

/**
 * Whether the field is `@default(sequence())`, CockroachDB's: the database fills the column from a
 * sequence, as it does an `autoincrement()` one.
 */
export function isSequenceDefault(field: DMMF.Field) {
  return defaultFunction(field)?.name === 'sequence'
}

/** Whether the field is a DateTime with `@default(now())`: the time of the insert, which Prisma Client writes. */
export function isNowDefault(field: DMMF.Field) {
  return field.type === 'DateTime' && defaultFunction(field)?.name === 'now'
}

/**
 * Whether Prisma Client fills the field with the time of the write where the data leaves it out: on
 * a create for `@default(now())`, on every write for `@updatedAt`.
 */
export function takesWriteTime(field: DMMF.Field) {
  return isNowDefault(field) || field.isUpdatedAt === true
}

/**
 * The SQL a field's `@default(dbgenerated("..."))` gives; null for one that gives none, and for any
 * other default.
 *
 * @example
 * ```sql
 * -- @default(dbgenerated("gen_random_uuid()"))
 * gen_random_uuid()
 * ```
 */
export function dbGeneratedExpression(field: DMMF.Field) {
  const generated = defaultFunction(field)
  if (generated?.name !== 'dbgenerated') return null
  const [sql] = generated.args
  return typeof sql === 'string' ? sql : null
}

/** The version `@default(uuid())` asks for, 4 unless `uuid(7)`; null for any other default. */
export function uuidDefaultVersion(field: DMMF.Field) {
  const generated = defaultFunction(field)
  if (generated?.name !== 'uuid') return null
  return generated.args[0] === 7 ? 7 : 4
}

/** Whether the field is `@default(ulid())`. */
export function isUlidDefault(field: DMMF.Field) {
  return defaultFunction(field)?.name === 'ulid'
}

/** The version `@default(cuid())` asks for, 1 unless `cuid(2)`; null for any other default. */
export function cuidDefaultVersion(field: DMMF.Field) {
  const generated = defaultFunction(field)
  if (generated?.name !== 'cuid') return null
  return generated.args[0] === 2 ? 2 : 1
}

/**
 * What `@default(nanoid())` asks for: the length `nanoid(16)` names, or a length of null where it
 * names none and Prisma's 21 stands. Null for any other default.
 */
export function nanoidDefault(field: DMMF.Field) {
  const generated = defaultFunction(field)
  if (generated?.name !== 'nanoid') return null
  const [length] = generated.args
  return { length: typeof length === 'number' ? length : null }
}
