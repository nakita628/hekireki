import type { DMMF } from '@prisma/generator-helper'

// A Prisma model and its fields, whichever database and language they are written for: the name each
// has in the database, and which fields are columns.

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
export function fieldColumn(model: DMMF.Model | undefined, fieldName: string) {
  const field = model?.fields.find((f) => f.name === fieldName)
  return field !== undefined ? dbNameOf(field) : fieldName
}

/**
 * The columns of the fields of `model` that a key, an index or a relation names, in its order. None
 * for a relation field that names none, being the end without the foreign key.
 */
export function fieldColumns(model: DMMF.Model | undefined, fieldNames?: readonly string[]) {
  return (fieldNames ?? []).map((name) => fieldColumn(model, name))
}

/** The field a model marks `@id`; undefined for one whose key is an `@@id`, or that has none. */
export function idFieldOf<F extends { readonly isId: boolean }>(
  model: { readonly fields: readonly F[] } | undefined,
) {
  return model?.fields.find((field) => field.isId)
}

/** Whether any field of the models passes a test: what a generated file has to bring along. */
export function someField(models: readonly DMMF.Model[], test: (field: DMMF.Field) => boolean) {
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
  return model.fields.filter((field) => isScalarField(field))
}

/** The relation fields of a model, the end that holds the foreign key and the other alike. */
export function relationFieldsOf<F extends { readonly kind: string }>(model: {
  readonly fields: readonly F[]
}) {
  return model.fields.filter((field) => field.kind === 'object')
}
