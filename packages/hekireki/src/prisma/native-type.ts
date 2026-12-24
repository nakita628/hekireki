import type { DMMF } from '@prisma/generator-helper'

// A field's native type (`@db.VarChar(10)`), which DMMF carries as `['VarChar', ['10']]`.

/** The name of a native type and its arguments, as DMMF carries them. */
type NativeType = readonly [string, readonly string[]]

/** Whether a field names its type in the database, with an `@db.`: DMMF has undefined or null for one that does not. */
export function hasNativeType<F extends { readonly nativeType?: NativeType | null | undefined }>(
  field: F,
): field is F & { readonly nativeType: NativeType } {
  return field.nativeType !== undefined && field.nativeType !== null
}

/**
 * The arguments of a field's native type, `['10']` of `@db.VarChar(10)`. DMMF types them as a list
 * but can leave them null for a type written without any (`@db.Inet`), so they are read here.
 */
export function nativeArgs(field: DMMF.Field): readonly string[] {
  return orEmpty(field.nativeType?.[1])
}

function orEmpty(args: readonly string[] | null | undefined) {
  return args ?? []
}

/** The length a native type's first argument gives (`@db.VarChar(255)`), or null. */
export function lengthArg(args: readonly string[]) {
  const [length] = args
  return length !== undefined && /^\d+$/u.test(length) ? length : null
}

/**
 * Whether a field is a PostgreSQL `Decimal @db.Money`, which a driver hands over as text with a
 * currency sign. Not a list: no driver reads `money[]` the same way.
 */
export function isMoney(field: DMMF.Field, provider: string | undefined) {
  return (
    provider === 'postgresql' &&
    field.type === 'Decimal' &&
    field.nativeType?.[0] === 'Money' &&
    !field.isList
  )
}

/** Whether a field is a PostgreSQL `Json @db.Json`, or a list of them: `json`, which keeps its text, where a Json is `jsonb`. */
export function isPlainJson(field: DMMF.Field, provider: string | undefined) {
  return provider === 'postgresql' && field.type === 'Json' && field.nativeType?.[0] === 'Json'
}

/** Whether a field is a MySQL `Boolean @db.Bit(1)`, which a driver hands over as a byte and not a number. */
export function isBitBoolean(field: DMMF.Field, provider: string | undefined) {
  return provider === 'mysql' && field.type === 'Boolean' && field.nativeType?.[0] === 'Bit'
}
