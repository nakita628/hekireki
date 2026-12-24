import type { DMMF } from '@prisma/generator-helper'

import { indexByName } from '../../utils/list/index.js'
import { defaultFunction } from '../../utils/prisma/default.js'
import { enumMembers } from '../../utils/prisma/enum.js'
import { uniqueSets } from '../../utils/prisma/key.js'
import { dbNameOf, fieldColumns, idFieldOf, scalarFieldsOf } from '../../utils/prisma/model.js'
import { isForeignKeyField, manyToManyRelations } from '../../utils/prisma/relation.js'

/** The `@default(...)` functions Prisma Client fills in: the column itself has no default. */
const CLIENT_DEFAULTS = new Set(['uuid', 'cuid', 'nanoid', 'ulid'])

/**
 * Whether the database fills the column when a row leaves it out: a literal, `now()`,
 * `autoincrement()`, `dbgenerated()`. Not `uuid()`, `cuid()`, `nanoid()`, `ulid()` or
 * `@updatedAt`, which Prisma Client computes, so Prisma Migrate adds such a column as NOT NULL
 * with no default.
 */
function hasDatabaseDefault(field: DMMF.Field) {
  if (!field.hasDefaultValue || field.default === undefined) return false
  const generated = defaultFunction(field)
  return generated === null || !CLIENT_DEFAULTS.has(generated.name)
}

/** The values the database holds for an enum, `@map` applied. */
function enumValues(enums: readonly DMMF.DatamodelEnum[], type: string) {
  const declared = enums.find((e) => e.name === type)
  return declared === undefined ? null : declared.values.map((value) => dbNameOf(value))
}

/** The name of an enum's type in the database, `@@map` applied. */
function enumType(enums: readonly DMMF.DatamodelEnum[], type: string) {
  const declared = enums.find((e) => e.name === type)
  return declared === undefined ? null : dbNameOf(declared)
}

function expectedColumn(field: DMMF.Field, enums: readonly DMMF.DatamodelEnum[]) {
  // Written out rather than inferred: the DMMF names these by types of `@prisma/dmmf`, which a
  // module that only reads the tables cannot name in its declarations.
  const kind: 'scalar' | 'object' | 'enum' | 'unsupported' = field.kind
  const nativeType: readonly [string, readonly string[]] | null = field.nativeType ?? null
  const isList: boolean = field.isList
  return {
    field: field.name,
    column: dbNameOf(field),
    type: field.type,
    kind,
    nativeType,
    isList,
    // Prisma Migrate creates a scalar list column without NOT NULL.
    required: field.isRequired && !field.isList,
    databaseDefault: hasDatabaseDefault(field),
    // What `@default(...)` says, for the page to suggest it for the rows already there: a literal
    // (an enum member by its Prisma name), or the name of the function (`uuid`, `now`, ...).
    defaultValue:
      typeof field.default === 'string' ||
      typeof field.default === 'number' ||
      typeof field.default === 'boolean'
        ? String(field.default)
        : null,
    defaultFunction: defaultFunction(field)?.name ?? null,
    updatedAt: field.isUpdatedAt ?? false,
    enumValues: field.kind === 'enum' ? enumValues(enums, field.type) : null,
    enumMembers: field.kind === 'enum' ? enumMembers(enums, field.type) : null,
    enumType: field.kind === 'enum' ? enumType(enums, field.type) : null,
  }
}

/** Every unique key of a model, the primary key included: the fields for the report, the columns for the query. */
function uniqueKeys(model: DMMF.Model) {
  return uniqueSets(model).map((fields) => ({
    fields,
    columns: fieldColumns(model, fields),
  }))
}

function makeModelTable(
  model: DMMF.Model,
  modelByName: ReadonlyMap<string, DMMF.Model>,
  enums: readonly DMMF.DatamodelEnum[],
) {
  // A relation field that holds the foreign key: the side `@relation(fields: [...])` is on.
  const related = model.fields.filter((f) => isForeignKeyField(f))
  const foreignKeys = related.flatMap((f) => {
    const target = modelByName.get(f.type)
    if (target === undefined) return []
    return [
      {
        field: f.name,
        fromColumns: fieldColumns(model, f.relationFromFields),
        toModel: target.name,
        toTable: dbNameOf(target),
        toSchema: target.schema ?? null,
        toColumns: fieldColumns(target, f.relationToFields),
      },
    ]
  })
  const primaryKey =
    model.primaryKey === null
      ? model.fields.filter((f) => f.isId).map((f) => dbNameOf(f))
      : fieldColumns(model, model.primaryKey.fields)
  return {
    model: model.name,
    table: dbNameOf(model),
    schema: model.schema ?? null,
    primaryKey,
    columns: scalarFieldsOf(model).map((f) => expectedColumn(f, enums)),
    uniques: uniqueKeys(model),
    foreignKeys,
  }
}

function idField(model: DMMF.Model) {
  return idFieldOf(model) ?? model.fields[0]
}

function joinColumn(model: DMMF.Model, column: 'A' | 'B', enums: readonly DMMF.DatamodelEnum[]) {
  const id = idField(model)
  return {
    field: column,
    column,
    type: id?.type ?? 'Int',
    kind: id?.kind ?? 'scalar',
    nativeType: id?.nativeType ?? null,
    isList: false,
    required: true,
    databaseDefault: false,
    defaultValue: null,
    defaultFunction: null,
    updatedAt: false,
    enumValues: id?.kind === 'enum' ? enumValues(enums, id.type) : null,
    enumMembers: id?.kind === 'enum' ? enumMembers(enums, id.type) : null,
    enumType: id?.kind === 'enum' ? enumType(enums, id.type) : null,
  }
}

function joinForeignKey(model: DMMF.Model, column: 'A' | 'B') {
  const id = idField(model)
  return {
    field: column,
    fromColumns: [column],
    toModel: model.name,
    toTable: dbNameOf(model),
    toSchema: model.schema ?? null,
    toColumns: [id?.dbName ?? id?.name ?? 'id'],
  }
}

/** The `_AToB` table Prisma keeps each implicit many-to-many relation in, once per relation. */
function makeJoinTables(models: readonly DMMF.Model[], enums: readonly DMMF.DatamodelEnum[]) {
  return manyToManyRelations(models).map(({ relationName, a, b }) => {
    const name = `_${relationName}`
    return {
      model: name,
      table: name,
      schema: a.model.schema ?? null,
      primaryKey: ['A', 'B'],
      columns: [joinColumn(a.model, 'A', enums), joinColumn(b.model, 'B', enums)],
      uniques: [{ fields: ['A', 'B'], columns: ['A', 'B'] }],
      foreignKeys: [joinForeignKey(a.model, 'A'), joinForeignKey(b.model, 'B')],
    }
  })
}

/**
 * Every table the schema expects the database to have: the models, then the implicit join
 * tables. A column's `nativeType` is `@db.VarChar(10)` as `['VarChar', ['10']]`;
 * `databaseDefault` says the database fills it for rows already there, so it can be added NOT
 * NULL to a table that has some; `enumValues` are the values an enum field may hold in the
 * database, and `enumType` the name of its type there. A foreign key is the relation field, the
 * columns it is stored in, and the table and columns it points at.
 */
export function makeExpectedTables(datamodel: DMMF.Datamodel) {
  const modelByName = indexByName(datamodel.models)
  return [
    ...datamodel.models.map((model) => makeModelTable(model, modelByName, datamodel.enums)),
    ...makeJoinTables(datamodel.models, datamodel.enums),
  ]
}
