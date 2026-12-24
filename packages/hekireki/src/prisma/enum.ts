import type { DMMF } from '@prisma/generator-helper'

import { dbNameOf } from '../utils/index.js'

// The enums of a schema: their members, and which of them the models use.

/** The members of the enum `type`, each by its Prisma name and by the value the database holds; null for a type that is no enum. */
export function enumMembers(enums: readonly DMMF.DatamodelEnum[], type: string) {
  const declared = enums.find((e) => e.name === type)
  return declared === undefined
    ? null
    : declared.values.map((value) => ({ name: value.name, dbName: dbNameOf(value) }))
}

/** The value the database holds for a member of an enum: the one its `@map` gives, or its own name. */
export function storedEnumValue(declared: DMMF.DatamodelEnum | undefined, member: string) {
  return declared?.values.find((value) => value.name === member)?.dbName ?? member
}

/**
 * A field's `@default` as the column stores it: DMMF carries an enum's by the member's name in the
 * schema, and the database holds the value that member is mapped to.
 */
export function storedDefault(field: DMMF.Field, enums: readonly DMMF.DatamodelEnum[] | undefined) {
  if (field.kind !== 'enum' || typeof field.default !== 'string') return field.default
  return storedEnumValue(
    enums?.find((declared) => declared.name === field.type),
    field.default,
  )
}

/** The names of the enums the models have a field of: Prisma Migrate creates a type for no other. */
export function enumsInUse(
  models: readonly {
    readonly fields: readonly { readonly kind: string; readonly type: string }[]
  }[],
) {
  return new Set(
    models.flatMap((model) => model.fields.filter((f) => f.kind === 'enum').map((f) => f.type)),
  )
}
