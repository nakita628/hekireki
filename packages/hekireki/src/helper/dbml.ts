import type { DMMF } from '@prisma/generator-helper'

import { stripAnnotations } from '../annotation/index.js'
import {
  backRelation,
  fieldColumn,
  implicitJoinTables,
  isFunctionDefault,
} from '../prisma/model.js'
import { annotatedERRelations, erKey, inferredERRelations } from '../prisma/relation.js'
import type { Cardinality } from '../types/index.js'

export function escapeNote(str: string) {
  return str.replaceAll("'", "\\'")
}

export function formatConstraints(constraints: readonly string[]) {
  return constraints.length > 0 ? ` [${constraints.join(', ')}]` : ''
}

export function makeEnum(enumDef: { readonly name: string; readonly values: readonly string[] }) {
  return [`Enum ${enumDef.name} {`, ...enumDef.values.map((v) => `  ${v}`), '}'].join('\n')
}

export function makeRefName(ref: {
  readonly name?: string
  readonly fromTable: string
  readonly fromColumn: string
  readonly toTable: string
  readonly toColumn: string
}) {
  return ref.name ?? `${ref.fromTable}_${ref.fromColumn}_${ref.toTable}_${ref.toColumn}_fk`
}

export function combineKeys(keys: readonly string[]) {
  return keys.length > 1 ? `(${keys.join(', ')})` : (keys[0] ?? '')
}

function escapeTriple(str: string) {
  return str.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
}

function noteLiteral(value: string) {
  return value.includes('\n') ? `'''${escapeTriple(value)}'''` : `'${escapeNote(value)}'`
}

function makeIndex(index: {
  readonly columns: readonly string[]
  readonly isPrimaryKey?: boolean
  readonly isUnique?: boolean
  readonly name?: string
}) {
  const columns = index.columns.length > 1 ? `(${index.columns.join(', ')})` : index.columns[0]

  const constraints = [
    ...(index.isPrimaryKey === true ? ['pk'] : []),
    ...(index.isUnique === true ? ['unique'] : []),
    ...(index.name === undefined ? [] : [`name: '${index.name}'`]),
  ]

  return `    ${columns}${formatConstraints(constraints)}`
}

function toDbmlAction(action: string) {
  if (action === 'Cascade') return 'cascade'
  if (action === 'SetNull') return 'set null'
  if (action === 'SetDefault') return 'set default'
  if (action === 'NoAction') return 'no action'
  if (action === 'Restrict') return 'restrict'
  return action
}

function makeRef(ref: {
  readonly name?: string
  readonly fromTable: string
  readonly fromColumn: string
  readonly toTable: string
  readonly toColumn: string
  readonly type?: '>' | '<' | '-'
  readonly onDelete?: string | undefined
  readonly onUpdate?: string | undefined
}) {
  const name = makeRefName(ref)
  const operator = ref.type ?? '>'

  const actions = [
    ...(ref.onDelete === undefined ? [] : [`delete: ${toDbmlAction(ref.onDelete)}`]),
    ...(ref.onUpdate === undefined ? [] : [`update: ${toDbmlAction(ref.onUpdate)}`]),
  ]

  const actionStr = actions.length > 0 ? ` [${actions.join(', ')}]` : ''

  return `Ref ${name}: ${ref.fromTable}.${ref.fromColumn} ${operator} ${ref.toTable}.${ref.toColumn}${actionStr}`
}

function makePrismaColumn(column: {
  readonly name: string
  readonly type: string
  readonly isPrimaryKey?: boolean
  readonly isUnique?: boolean
  readonly isNotNull?: boolean
  readonly isIncrement?: boolean
  readonly defaultValue?: string | undefined
  readonly note?: string | undefined
}) {
  const constraints = [
    ...(column.isPrimaryKey === true ? ['pk'] : []),
    ...(column.isIncrement === true ? ['increment'] : []),
    ...(column.defaultValue === undefined ? [] : [`default: ${column.defaultValue}`]),
    ...(column.isUnique === true ? ['unique'] : []),
    ...(column.isNotNull === true ? ['not null'] : []),
    ...(column.note === undefined ? [] : [`note: ${noteLiteral(column.note)}`]),
  ]

  return `  ${column.name} ${column.type}${formatConstraints(constraints)}`
}

/**
 * The name a model, field, enum or enum value has in the database: its `@map` / `@@map` when it
 * has one, its Prisma name otherwise. DBML describes the database, so every name it writes is this.
 */
function dbNameOf(item: { readonly name: string; readonly dbName?: string | null }) {
  return item.dbName ?? item.name
}

function toDBMLColumn(field: DMMF.Field, enums: readonly DMMF.DatamodelEnum[]) {
  const defaultName = isFunctionDefault(field.default) ? field.default.name : undefined
  // An enum column holds the enum's mapped type and its values' mapped names.
  const enumDef = field.kind === 'enum' ? enums.find((e) => e.name === field.type) : undefined

  const baseType = enumDef !== undefined ? dbNameOf(enumDef) : field.type
  const type = field.isList && field.relationName === undefined ? `${baseType}[]` : baseType

  const defaultValue = (() => {
    if (defaultName === 'autoincrement') return undefined
    if (defaultName === 'now') return '`now()`'
    if (field.hasDefaultValue && typeof field.default !== 'object') {
      if (field.kind === 'enum') {
        const value = enumDef?.values.find((v) => v.name === field.default)
        return `'${value !== undefined ? dbNameOf(value) : String(field.default)}'`
      }
      return field.type === 'String' || field.type === 'Json'
        ? `'${field.default}'`
        : String(field.default)
    }
    return undefined
  })()

  return {
    name: dbNameOf(field),
    type,
    isPrimaryKey: field.isId,
    isIncrement: defaultName === 'autoincrement',
    isUnique: field.isUnique,
    isNotNull: field.isRequired && !field.isId,
    defaultValue,
    note: stripAnnotations(field.documentation),
  }
}

/**
 * Prisma's join table for each implicit many-to-many relation: `_<relation>`, column `A` holding
 * the id of the model whose name sorts first and `B` the other's (both the same model's in a
 * self-relation). The schema has no model for it, so the relation would otherwise have no table
 * and no `Ref` in the DBML.
 */
function joinTables(models: readonly DMMF.Model[]) {
  const modelByName = new Map(models.map((m) => [m.name, m]))
  return implicitJoinTables(models).flatMap((pair) => {
    const left = modelByName.get(pair.left)
    const right = modelByName.get(pair.right)
    const leftId = left?.fields.find((f) => f.isId)
    const rightId = right?.fields.find((f) => f.isId)
    if (left === undefined || right === undefined) return []
    if (leftId === undefined || rightId === undefined) return []
    return [
      {
        name: `_${pair.relationName}`,
        a: { table: dbNameOf(left), id: leftId },
        b: { table: dbNameOf(right), id: rightId },
      },
    ]
  })
}

export function makeTables(
  models: readonly DMMF.Model[],
  enums: readonly DMMF.DatamodelEnum[] = [],
) {
  // The pair is unique (the key on PostgreSQL, a unique index elsewhere) and `B` is indexed, as
  // Prisma Migrate makes the table.
  const joins = joinTables(models).map((join) =>
    [
      `Table ${join.name} {`,
      makePrismaColumn({ name: 'A', type: join.a.id.type, isNotNull: true }),
      makePrismaColumn({ name: 'B', type: join.b.id.type, isNotNull: true }),
      '',
      '  indexes {',
      makeIndex({ columns: ['A', 'B'], isUnique: true }),
      makeIndex({ columns: ['B'] }),
      '  }',
      '}',
    ].join('\n'),
  )
  const tables = models.map((model) => {
    const modelName = dbNameOf(model)

    const columns = model.fields
      .filter((field) => field.relationName === undefined)
      .map((field) => toDBMLColumn(field, enums))
    const columnLines = columns.map((column) => makePrismaColumn(column)).join('\n')

    const columnsOf = (fields: readonly string[]) => fields.map((f) => fieldColumn(model, f))
    const indexes = [
      ...(model.primaryKey !== null && model.primaryKey.fields.length > 0
        ? [{ columns: columnsOf(model.primaryKey.fields), isPrimaryKey: true }]
        : []),
      ...model.uniqueFields
        .filter((c) => c.length > 1)
        .map((c) => ({ columns: columnsOf(c), isUnique: true })),
    ]
    const indexBlock =
      indexes.length > 0
        ? `\n\n  indexes {\n${indexes.map((index) => makeIndex(index)).join('\n')}\n  }`
        : ''

    const strippedNote = stripAnnotations(model.documentation)
    const noteBlock = strippedNote !== undefined ? `\n\n  Note: ${noteLiteral(strippedNote)}` : ''

    return `Table ${modelName} {\n${columnLines}${indexBlock}${noteBlock}\n}`
  })
  return [...tables, ...joins]
}

export function makeEnums(enums: readonly DMMF.DatamodelEnum[]) {
  return enums.map((e) =>
    makeEnum({
      name: dbNameOf(e),
      values: e.values.map(dbNameOf),
    }),
  )
}

export function makeRelations(models: readonly DMMF.Model[]) {
  // Each join column references its side's id, and Prisma cascades both delete and update.
  const joinRefs = joinTables(models).flatMap((join) =>
    (['A', 'B'] as const).map((column) => {
      const side = column === 'A' ? join.a : join.b
      return makeRef({
        name: `${join.name}_${column}_fk`,
        fromTable: join.name,
        fromColumn: column,
        toTable: side.table,
        toColumn: dbNameOf(side.id),
        onDelete: 'Cascade',
        onUpdate: 'Cascade',
      })
    }),
  )
  const modelByName = new Map(models.map((m) => [m.name, m]))
  const refs = models.flatMap((model) =>
    model.fields
      .filter(
        (field) =>
          field.relationName !== undefined &&
          (field.relationToFields?.length ?? 0) > 0 &&
          (field.relationFromFields?.length ?? 0) > 0,
      )
      .map((field) => {
        const relationTo = field.type

        const toModel = modelByName.get(relationTo)
        // The back relation is the other field of the same relation, not merely the first field
        // pointing back at this model, nor a relation of the same name to another model.
        const toField = backRelation(field, model, models)
        const operator: '>' | '<' | '-' = toField?.isList === true ? '>' : '-'

        const relationFromName = dbNameOf(model)
        const relationToName = toModel !== undefined ? dbNameOf(toModel) : relationTo

        const fromColumn = combineKeys(
          (field.relationFromFields ?? []).map((f) => fieldColumn(model, f)),
        )
        const toColumn = combineKeys(
          (field.relationToFields ?? []).map((f) => fieldColumn(toModel, f)),
        )

        return makeRef({
          name: `${relationFromName}_${fromColumn}_fk`,
          fromTable: relationFromName,
          fromColumn,
          toTable: relationToName,
          toColumn,
          type: operator,
          onDelete: field.relationOnDelete,
          onUpdate: field.relationOnUpdate,
        })
      }),
  )
  return [...refs, ...joinRefs]
}

function isMany(cardinality: Cardinality) {
  return cardinality === 'many' || cardinality === 'zero-many'
}

// DBML has four relationship operators and no notion of zero/optional, so a
// cardinality pair collapses to one of them. The line reads `child OP parent`,
// i.e. left = `to` (child), right = `from` (parent).
// https://dbml.dbdiagram.io/docs/#relationships--foreign-key-definitions
function dbmlOperator(leftMany: boolean, rightMany: boolean) {
  if (leftMany && !rightMany) return '>'
  if (!leftMany && rightMany) return '<'
  if (leftMany && rightMany) return '<>'
  return '-'
}

// Emits `Ref` lines for logical relations declared by `/// @relation` that have
// NO physical FK backing them (annotation-only). Pairs already covered by a
// physical FK are left to `makeRelations`, which carries the richer FK metadata
// (onDelete, composite keys). Logical refs drop the `_fk` suffix that
// physical FKs carry, since they are not DB-enforced constraints.
export function annotatedDbmlRefs(models: readonly DMMF.Model[]) {
  const inferredKeys = new Set(inferredERRelations(models).map((relation) => erKey(relation)))
  // The annotation names Prisma models and fields; the ref names the tables and columns they map to.
  const end = (side: { readonly model: string; readonly field: string }) => {
    const model = models.find((m) => m.name === side.model)
    return {
      table: model !== undefined ? dbNameOf(model) : side.model,
      column: fieldColumn(model, side.field),
    }
  }
  return annotatedERRelations(models)
    .filter((relation) => !inferredKeys.has(erKey(relation)))
    .map((relation) => {
      const to = end(relation.to)
      const from = end(relation.from)
      const operator = dbmlOperator(
        isMany(relation.to.cardinality),
        isMany(relation.from.cardinality),
      )
      const name = `${to.table}_${to.column}_${from.table}_${from.column}`
      return `Ref ${name}: ${to.table}.${to.column} ${operator} ${from.table}.${from.column}`
    })
}
