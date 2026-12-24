import type { DMMF } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { indexByName } from '../utils/list/index.js'
import { defaultFunction, isAutoincrement } from '../utils/prisma/default.js'
import { enumMembers } from '../utils/prisma/enum.js'
import { uniqueSets } from '../utils/prisma/key.js'
import { dbNameOf, idFieldOf, isScalarField } from '../utils/prisma/model.js'
import { isForeignKeyField, manyToManyRelations } from '../utils/prisma/relation.js'
import type { SeedRow } from './config.js'
import { SeedGenerationError } from './errors.js'

export type EnumMember = { readonly name: string; readonly dbName: string }

/** One insertable column: the Prisma field it holds and the database column it is written to. */
export type SeedColumn = {
  readonly field: string
  readonly column: string
  readonly type: string
  readonly kind: 'scalar' | 'enum'
  readonly isList: boolean
  readonly enumValues: readonly EnumMember[] | null
}

/** A foreign key of a model: the relation field, the scalar fields it is stored in, and where it points. */
export type ForeignKey = {
  readonly field: string
  readonly fromFields: readonly string[]
  readonly toModel: string
  readonly toFields: readonly string[]
  readonly required: boolean
  /** The from-fields are a unique constraint of the model, so every parent may be used once. */
  readonly oneToOne: boolean
  readonly self: boolean
}

export type ModelTable = {
  readonly kind: 'model'
  readonly name: string
  readonly table: string
  readonly schema: string | null
  readonly model: DMMF.Model
  readonly columns: readonly SeedColumn[]
  readonly foreignKeys: readonly ForeignKey[]
  readonly uniques: readonly (readonly string[])[]
  readonly autoincrement: readonly string[]
}

export type JoinSide = {
  readonly model: string
  readonly field: string
  readonly idField: string
  readonly column: 'A' | 'B'
  readonly type: string
  readonly kind: 'scalar' | 'enum'
  readonly enumValues: readonly EnumMember[] | null
}

/** The table Prisma keeps an implicit many-to-many relation in: `_PostToTag`, columns `A` and `B`. */
export type JoinTable = {
  readonly kind: 'join'
  readonly name: string
  readonly table: string
  readonly schema: string | null
  readonly sides: readonly [JoinSide, JoinSide]
}

export type SeedTable = ModelTable | JoinTable

/** The rows made for one table of the plan. */
export type SeedTableRows = { readonly table: SeedTable; readonly rows: readonly SeedRow[] }

/** The scalar fields other models' foreign keys point at, so their values must exist. */
function referencedFields(models: readonly DMMF.Model[], target: string) {
  return new Set(
    models.flatMap((model) =>
      model.fields
        .filter((f) => isForeignKeyField(f) && f.type === target)
        .flatMap((f) => f.relationToFields ?? []),
    ),
  )
}

function makeModelTable(
  model: DMMF.Model,
  models: readonly DMMF.Model[],
  enums: readonly DMMF.DatamodelEnum[],
): ModelTable {
  const referenced = referencedFields(models, model.name)
  const uniques = uniqueSets(model)
  const columns = model.fields
    .filter((f): f is DMMF.Field & { readonly kind: 'scalar' | 'enum' } => {
      if (!isScalarField(f)) return false
      // The database fills these itself; a generated value would only shadow the expression.
      return defaultFunction(f)?.name !== 'dbgenerated' || f.isId || referenced.has(f.name)
    })
    .map((f) => ({
      field: f.name,
      column: dbNameOf(f),
      type: f.type,
      kind: f.kind,
      isList: f.isList,
      enumValues: f.kind === 'enum' ? enumMembers(enums, f.type) : null,
    }))
  const uniqueKeys = new Set(uniques.map((set) => [...set].toSorted().join(' ')))
  const foreignKeys = model.fields.filter(isForeignKeyField).map((f) => {
    const key = f.relationFromFields.toSorted().join(' ')
    return {
      field: f.name,
      fromFields: f.relationFromFields,
      toModel: f.type,
      toFields: f.relationToFields ?? [],
      required: f.isRequired,
      oneToOne: uniqueKeys.has(key),
      self: f.type === model.name,
    }
  })
  return {
    kind: 'model',
    name: model.name,
    table: dbNameOf(model),
    schema: model.schema,
    model,
    columns,
    foreignKeys,
    uniques,
    autoincrement: model.fields.filter((f) => isAutoincrement(f)).map((f) => f.name),
  }
}

function joinSide(
  model: DMMF.Model,
  field: DMMF.Field,
  column: 'A' | 'B',
  enums: readonly DMMF.DatamodelEnum[],
): JoinSide {
  const id = idFieldOf(model) ?? model.fields[0]
  return {
    model: model.name,
    field: field.name,
    idField: id?.name ?? 'id',
    column,
    type: id?.type ?? 'Int',
    kind: id?.kind === 'enum' ? 'enum' : 'scalar',
    enumValues: id?.kind === 'enum' ? enumMembers(enums, id.type) : null,
  }
}

/** Every implicit many-to-many relation once, as the join table Prisma creates for it. */
function makeJoinTables(models: readonly DMMF.Model[], enums: readonly DMMF.DatamodelEnum[]) {
  return manyToManyRelations(models).map(({ relationName, a, b }): JoinTable => {
    const name = `_${relationName}`
    return {
      kind: 'join',
      name,
      table: name,
      schema: a.model.schema,
      sides: [joinSide(a.model, a.field, 'A', enums), joinSide(b.model, b.field, 'B', enums)],
    }
  })
}

type Visit = {
  readonly order: readonly string[]
  readonly done: ReadonlySet<string>
  readonly cycle: string | null
}

/** A model on the DFS path, and whether the foreign key that led to it was optional. */
type Frame = { readonly name: string; readonly optional: boolean }

/**
 * Models in insert order: every model after the models its foreign keys point at.
 *
 * A cycle that runs through an optional foreign key is broken there: the model that owns the
 * optional key is inserted first with that key null, so the models it points at can come after
 * it. A cycle made of required keys only cannot be inserted in any order and is reported.
 */
function orderModels(tables: readonly ModelTable[]) {
  const byName = indexByName(tables)
  function visitDependencies(
    dependencies: readonly ForeignKey[],
    stack: readonly Frame[],
    state: Visit,
  ): Visit & { readonly deferred: boolean } {
    const [fk, ...rest] = dependencies
    if (fk === undefined || state.cycle !== null) return { ...state, deferred: false }
    const at = stack.findIndex((frame) => frame.name === fk.toModel)
    if (at === -1) {
      return visitDependencies(rest, stack, visit(fk.toModel, !fk.required, stack, state))
    }
    if (!fk.required) return visitDependencies(rest, stack, state)
    // A required key back into the path: fine when the path got here over an optional key,
    // which is seeded null; fatal when every key on the way is required.
    if (stack.slice(at + 1).some((frame) => frame.optional)) {
      return { ...state, deferred: true }
    }
    const names = [...stack.slice(at).map((frame) => frame.name), fk.toModel]
    return { order: state.order, done: state.done, cycle: names.join(' -> '), deferred: false }
  }
  function visit(name: string, optional: boolean, stack: readonly Frame[], state: Visit): Visit {
    if (state.cycle !== null || state.done.has(name)) return state
    const table = byName.get(name)
    if (table === undefined) return state
    const dependencies = table.foreignKeys
      .filter((fk) => !fk.self)
      .toSorted((a, b) => Number(b.required) - Number(a.required))
    const visited = visitDependencies(dependencies, [...stack, { name, optional }], state)
    if (visited.cycle !== null) return visited
    // Deferred: a model up the path must be inserted first; this one is placed by a later visit.
    if (visited.deferred) return { order: visited.order, done: visited.done, cycle: null }
    return {
      order: [...visited.order, name],
      done: new Set([...visited.done, name]),
      cycle: null,
    }
  }
  function visitAll(names: readonly string[], state: Visit): Visit {
    const [name, ...rest] = names
    return name === undefined ? state : visitAll(rest, visit(name, false, [], state))
  }
  return visitAll(
    tables.map((table) => table.name),
    { order: [], done: new Set(), cycle: null },
  )
}

/**
 * The tables to seed, in an order every foreign key can be satisfied in: models by dependency,
 * then the join tables of the implicit many-to-many relations.
 */
export function makeSeedPlan(datamodel: DMMF.Datamodel) {
  return Effect.gen(function* () {
    const tables = datamodel.models.map((model) =>
      makeModelTable(model, datamodel.models, datamodel.enums),
    )
    const visited = orderModels(tables)
    if (visited.cycle !== null) {
      return yield* new SeedGenerationError({
        message: `Required relations form a cycle: ${visited.cycle}.\n   Make one of them optional so the seeder can insert the models in order.`,
      })
    }
    const byName = Map.groupBy(tables, (table) => table.name)
    const ordered = visited.order.flatMap((name) => byName.get(name) ?? [])
    const all: readonly SeedTable[] = [
      ...ordered,
      ...makeJoinTables(datamodel.models, datamodel.enums),
    ]
    return all
  })
}
