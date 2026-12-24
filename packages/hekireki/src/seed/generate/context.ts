import type { Faker } from '@faker-js/faker'
import type { DMMF } from '@prisma/generator-helper'

import { isRecord } from '../../utils/guard/index.js'
import { isForeignKeyField } from '../../utils/prisma/relation.js'
import type { SeedRow, SeedValue } from '../config.js'
import type { ResolvedSeedConfig } from '../options.js'
import type { ForeignKey, ModelTable, SeedTable } from '../plan.js'

export const MAX_ATTEMPTS = 20

/** A stable text form of a value, so unique constraints can be checked through a Set. */
// The return type is spelled out: the function calls itself for lists.

/** A stable text form of a value, so unique constraints can be checked through a Set. */
// The return type is spelled out: the function calls itself for lists.
export function keyOf(value: SeedValue): string {
  if (value === null) return 'null'
  if (typeof value === 'bigint') return `${value.toString()}n`
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex')
  if (Array.isArray(value)) return JSON.stringify(value.map((item: SeedValue) => keyOf(item)))
  if (typeof value === 'object') {
    return JSON.stringify(Object.entries(value).map(([k, v]) => [k, keyOf(v)]))
  }
  return JSON.stringify(value)
}

export function uniqueKey(row: SeedRow, fields: readonly string[]) {
  return fields.map((field) => keyOf(row[field] ?? null)).join(' ')
}

/** Whether a value is an object of fields: a JSON object, or the key of another model's row. */
export function isKeyObject(value: SeedValue | undefined): value is SeedRow {
  return isRecord(value) && !(value instanceof Date) && !(value instanceof Uint8Array)
}

export function modelTable(tables: readonly SeedTable[], name: string) {
  return tables.find((t): t is ModelTable => t.kind === 'model' && t.name === name)
}

/** The field of the child model that owns the key back to this relation field's model. */
export function inverseOwner(tables: readonly SeedTable[], table: ModelTable, field: DMMF.Field) {
  return modelTable(tables, field.type)?.model.fields.find(
    (f) => isForeignKeyField(f) && f.relationName === field.relationName && f.type === table.name,
  )
}

/** Whether the field is the other side of a key another model owns: a one-to-many or one-to-one parent side. */
export function isParentSide(tables: readonly SeedTable[], table: ModelTable, name: string) {
  const field = table.model.fields.find((f) => f.name === name)
  return (
    field?.kind === 'object' &&
    !isForeignKeyField(field) &&
    inverseOwner(tables, table, field) !== undefined
  )
}

export function isLinkField(tables: readonly SeedTable[], model: string, field: string) {
  return tables.some(
    (t) => t.kind === 'join' && t.sides.some((s) => s.model === model && s.field === field),
  )
}

export type Context = {
  readonly faker: Faker
  readonly config: ResolvedSeedConfig
  /** The length a `String` with no `@db.*` type holds in the database; null where it has none. */
  readonly stringLength: number | null
  readonly tables: readonly SeedTable[]
  readonly rowsByModel: ReadonlyMap<string, readonly SeedRow[]>
  /** Real rows nested under a parent, per child model, their key to the parent already filled. */
  readonly pending: Map<string, SeedRow[]>
  /** The real rows each model's rows were made from, by index, for the join tables to read their links. */
  readonly givenByModel: Map<string, readonly SeedRow[]>
  /** Per foreign key (`Post.author`), how many rows already point at each parent, by the parent's key. */
  readonly linkCounts: Map<string, Map<string, number>>
}

export type RowInput = {
  readonly context: Context
  readonly table: ModelTable
  readonly index: number
  readonly own: readonly SeedRow[]
  /** The given row to complete, when this index is one of `rows`. */
  readonly given: SeedRow | null
  /** Per one-to-one key, the parents not claimed by a given row, in the order they are handed out. */
  readonly pools: ReadonlyMap<string, readonly SeedRow[]>
  /** Per one-to-one key, which parent of the pool this row takes. */
  readonly slots: ReadonlyMap<string, number>
}

export function specifies(given: SeedRow | null, fk: ForeignKey) {
  return given !== null && fk.fromFields.every((field) => field in given)
}

/** The parent the given key values name; fails when no such row exists. */
