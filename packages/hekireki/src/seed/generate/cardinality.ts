import type { DMMF } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { describeValue } from '../../utils/error/index.js'
import { indexByName } from '../../utils/list/index.js'
import type { RelationRule, SeedRow } from '../config.js'
import { SeedGenerationError } from '../errors.js'
import type { JoinTable, ModelTable } from '../plan.js'
import type { Context } from './context.js'
import { inverseOwner, keyOf, modelTable } from './context.js'

/** `User[1] { email: "bob@example.com" }`: the row by index and by the key that says most about it. */
function labelOf(table: ModelTable, index: number, row: SeedRow) {
  const ids = new Set(table.model.fields.filter((f) => f.isId).map((f) => f.name))
  const key = [...table.uniques]
    .toSorted((a, b) => Number(a.some((f) => ids.has(f))) - Number(b.some((f) => ids.has(f))))
    .find((fields) => fields.every((field) => row[field] !== undefined && row[field] !== null))
  const shown =
    key === undefined
      ? ''
      : ` { ${key.map((field) => `${field}: ${describeValue(row[field] ?? null)}`).join(', ')} }`
  return `${table.name}[${index}]${shown}`
}

/** How many rows of the relation each row of the table has, by the table row's index. */

/** How many rows of the relation each row of the table has, by the table row's index. */
function relatedCounts(
  context: Context,
  table: ModelTable,
  field: DMMF.Field,
  rows: readonly SeedRow[],
) {
  const join = context.tables.find(
    (t): t is JoinTable =>
      t.kind === 'join' &&
      t.sides.some((side) => side.model === table.name && side.field === field.name),
  )
  if (join !== undefined) {
    const side = join.sides.find((s) => s.model === table.name && s.field === field.name)
    if (side === undefined) return rows.map(() => 0)
    // The pairs by the key they point at, counted once rather than once per row.
    const pairs = Map.groupBy(context.rowsByModel.get(join.name) ?? [], (pair) =>
      keyOf(pair[side.column] ?? null),
    )
    return rows.map((row) => pairs.get(keyOf(row[side.idField] ?? null))?.length ?? 0)
  }
  const owner = inverseOwner(context.tables, table, field)
  if (owner === undefined) return rows.map(() => 0)
  const from = owner.relationFromFields ?? []
  const to = owner.relationToFields ?? []
  // The children by the key they point at, all its columns joined.
  const children = Map.groupBy(context.rowsByModel.get(field.type) ?? [], (child) =>
    JSON.stringify(from.map((f) => keyOf(child[f] ?? null))),
  )
  return rows.map(
    (row) => children.get(JSON.stringify(to.map((t) => keyOf(row[t] ?? null))))?.length ?? 0,
  )
}

/** Every relation rule against the rows made: each row must have between `min` and `max` related rows. */

/** The rows of one model with too few or too many related rows, one line each. */
function modelProblems(
  context: Context,
  name: string,
  relations: Readonly<Record<string, RelationRule>>,
) {
  const table = modelTable(context.tables, name)
  if (table === undefined) return []
  const rows = context.rowsByModel.get(name) ?? []
  const fields = indexByName(table.model.fields)
  return Object.entries(relations).flatMap(([fieldName, bound]) => {
    const field = fields.get(fieldName)
    if (field === undefined) return []
    return relatedCounts(context, table, field, rows).flatMap((count, index) => {
      const row = rows[index]
      if (row === undefined) return []
      const where = `${labelOf(table, index, row)}.${fieldName}: ${count} row${count === 1 ? '' : 's'}`
      return boundProblem(where, count, bound, `models.${name}.relations.${fieldName}`)
    })
  })
}

/** Why a count lies outside its bound, or nothing when it lies inside. */
function boundProblem(where: string, count: number, bound: RelationRule, path: string) {
  if (bound.min !== undefined && count < bound.min) {
    return [`${where}, at least ${bound.min} expected (${path}.min)`]
  }
  if (bound.max !== undefined && count > bound.max) {
    return [`${where}, at most ${bound.max} expected (${path}.max)`]
  }
  return []
}

/** Every relation rule against the rows made: each row must have between `min` and `max` related rows. */
export function checkCardinality(context: Context) {
  return Effect.gen(function* () {
    const problems = Object.entries(context.config.models).flatMap(([name, rule]) =>
      modelProblems(context, name, rule.relations ?? {}),
    )
    if (problems.length > 0) {
      const shown = problems.slice(0, 20)
      const more = problems.length - shown.length
      yield* new SeedGenerationError({
        message: `Relations out of bounds, nothing was inserted.\n   ${shown.join('\n   ')}${more > 0 ? `\n   ... and ${more} more` : ''}`,
      })
    }
  })
}

/** How a real row claims a parent of a one-to-one key: by scalars, by unique key, or not at all. */
