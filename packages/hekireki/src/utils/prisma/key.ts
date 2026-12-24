import type { DMMF } from '@prisma/generator-helper'

import { indexByName, itemsNamed } from '../list/index.js'
import { idFieldOf } from './model.js'

// The keys of a model: the fields that tell one row from another.

/**
 * The fields that tell a row apart: the `@id` or `@@id`, or, for a model with neither, the first
 * `@unique` or `@@unique` whose fields are all required, as Prisma Client takes any of them to find
 * a row. Prisma refuses a model with none of these.
 */
export function primaryKeyFields(model: DMMF.Model) {
  const id = idFieldOf(model)
  if (id !== undefined) return [id.name]
  if (model.primaryKey !== null) return [...model.primaryKey.fields]
  const required = new Set(model.fields.filter((f) => f.isRequired).map((f) => f.name))
  return (
    [
      ...model.fields.filter((f) => f.isUnique).map((f) => [f.name]),
      ...model.uniqueFields.map((fields) => [...fields]),
    ].find((fields) => fields.every((name) => required.has(name))) ?? []
  )
}

/**
 * The key a row is addressed by, as its fields: the `@id` or `@@id`, or the first `@@unique`, whether
 * its fields are required or not; none for a model without any of them.
 */
export function rowKey(model: DMMF.Model): readonly DMMF.Field[] {
  const id = model.fields.filter((f) => f.isId)
  if (id.length > 0) return id
  const names = model.primaryKey?.fields ?? model.uniqueFields[0] ?? []
  return itemsNamed(names, indexByName(model.fields))
}

/** Every key of a model as the names of its fields, each once: the fields with `@id` or `@unique` first, then `@@id` and each `@@unique`. */
export function uniqueSets(model: DMMF.Model): readonly (readonly string[])[] {
  const singles = model.fields
    .filter((f) => f.kind !== 'object' && (f.isUnique || f.isId))
    .map((f) => [f.name])
  const composite = [
    ...(model.primaryKey === null ? [] : [model.primaryKey.fields]),
    ...model.uniqueFields,
  ]
  return [...new Map([...singles, ...composite].map((set) => [set.join(' '), set])).values()]
}
