import type { DMMF } from '@prisma/generator-helper'

import { dbNameOf, fieldColumns, fieldNamesOf } from '../utils/index.js'
import { prismaConstraintName } from './constraint.js'

// The indexes of a model: its keys, its unique criteria and its `@@index`es.

/** An index as DMMF gives it, or as a model's own keys say there is one. */
export type IndexInfo = {
  readonly type: DMMF.IndexType
  readonly fields: readonly DMMF.IndexField[]
  readonly dbName?: string
  readonly algorithm?: string
}

/** An index, and the `where` of a partial one, as SQL: DMMF does not say an index is partial. */
export type PartialIndex = IndexInfo & { readonly where?: string }

/** The index as the partial one its `where` makes it. */
export function partialIndex(index: IndexInfo, where: string) {
  return {
    type: index.type,
    fields: index.fields,
    ...(index.dbName === undefined ? {} : { dbName: index.dbName }),
    ...(index.algorithm === undefined ? {} : { algorithm: index.algorithm }),
    where,
  }
}

/** The indexes of a model: DMMF's, or, for a DMMF without any, those its keys and unique criteria make. */
export function modelIndexes(
  model: DMMF.Model,
  indexes: readonly DMMF.Index[],
): readonly IndexInfo[] {
  const own = indexes.filter((index) => index.model === model.name)
  if (own.length > 0) return own
  const primaryKey =
    model.primaryKey?.fields ?? model.fields.filter((f) => f.isId).map((f) => f.name)
  return [
    ...(primaryKey.length > 0
      ? [{ type: 'id' as const, fields: primaryKey.map((name) => ({ name })) }]
      : []),
    ...model.fields
      .filter((f) => f.isUnique)
      .map((f) => ({ type: 'unique' as const, fields: [{ name: f.name }] })),
    ...model.uniqueFields.map((fields) => ({
      type: 'unique' as const,
      fields: fields.map((name) => ({ name })),
    })),
  ]
}

/** Whether two lists name the same fields, in any order. */
export function isSameFieldSet(left: readonly string[], right: readonly string[]) {
  const rightNames = new Set(right)
  return left.length === right.length && left.every((name) => rightNames.has(name))
}

/**
 * The key an entity is tracked by: the primary key or, for a model Prisma identifies by a unique
 * criterion alone, the first unique criterion whose fields are all required.
 */
export function entityKey(model: DMMF.Model, indexes: readonly IndexInfo[]) {
  const required = new Set(model.fields.filter((f) => f.isRequired).map((f) => f.name))
  return (
    indexes.find((index) => index.type === 'id') ??
    indexes.find(
      (index) => index.type === 'unique' && index.fields.every((f) => required.has(f.name)),
    ) ??
    null
  )
}

/** The name of an index in the database: the one `map` gives it, or the one Prisma Migrate derives. */
export function indexName(model: DMMF.Model, index: IndexInfo) {
  if (index.dbName !== undefined && index.dbName !== '') return index.dbName
  const table = dbNameOf(model)
  if (index.type === 'id') return prismaConstraintName(table, '_pkey')
  const columns = fieldColumns(model, fieldNamesOf(index))
  return prismaConstraintName(
    [table, ...columns].join('_'),
    index.type === 'unique' ? '_key' : '_idx',
  )
}

/** PostgreSQL's name for each index method `@@index(type:)` takes; the B-tree it uses otherwise has none here. */
export const INDEX_METHODS: Readonly<Record<string, string>> = {
  Hash: 'hash',
  Gist: 'gist',
  Gin: 'gin',
  SpGist: 'spgist',
  Brin: 'brin',
}

/**
 * A PostgreSQL operator class as Prisma Migrate writes it: `JsonbPathOps` is `jsonb_path_ops`,
 * `Int4MinMaxMultiOps` is `int4_minmax_multi_ops`, and one given with `raw("...")` is used as it is.
 *
 * @param operatorClass - The operator class as DMMF carries it.
 * @param nativeType - The native type of the indexed field.
 * @returns The operator class's name in PostgreSQL.
 */
export function operatorClassName(operatorClass: string, nativeType: string | undefined) {
  if (!/^[A-Z][\dA-Za-z]*Ops$/u.test(operatorClass)) return operatorClass
  // DMMF names UuidMinMaxMultiOps "BitMinMaxOps" (Prisma's Display impl has the two swapped); Prisma
  // allows BitMinMaxOps on bit columns only, so on a uuid column it can only be the former.
  if (operatorClass === 'BitMinMaxOps' && nativeType === 'Uuid') return 'uuid_minmax_multi_ops'
  return operatorClass
    .replace('MinMax', 'Minmax')
    .replace('VarBit', 'Varbit')
    .replace('TimestampTz', 'Timestamptz')
    .replace('TimeTz', 'Timetz')
    .replaceAll(/([\da-z])([A-Z])/gu, '$1_$2')
    .toLowerCase()
}

/**
 * The part of a column an index takes: MySQL's `@@index([identifier(length: 191)])` on a TEXT. A
 * length the column does not reach is the whole of it, and MySQL keeps none: a String is
 * `varchar(191)` and a Bytes `longblob` unless its native type says otherwise.
 *
 * @example
 * ```sql
 * -- identifier String @db.Text, @@index([identifier(length: 191)])
 * CREATE INDEX `verification_identifier_idx` ON `verification`(`identifier`(191));
 * -- userId String, @@index([userId(length: 191)])
 * CREATE INDEX `account_userId_idx` ON `account`(`userId`);
 * -- data Bytes, @@index([data(length: 200)])
 * CREATE INDEX `blob_data_idx` ON `blob`(`data`(200));
 * ```
 */
export function indexPrefix(
  model: {
    readonly fields: readonly {
      readonly name: string
      readonly type: string
      readonly nativeType?: readonly [string, readonly string[]] | null
    }[]
  },
  field: { readonly name: string; readonly length?: number },
) {
  const modelField = model.fields.find((f) => f.name === field.name)
  const size = indexableLength(modelField?.type, modelField?.nativeType)
  return field.length === undefined || field.length >= size ? undefined : field.length
}

// How much of a column MySQL can index: the whole of a sized character or binary column, of a
// String with no native type (`varchar(191)`), and no end to any other (TEXT, BLOB, a Bytes with no
// native type, which is `longblob`).
function indexableLength(
  type: string | undefined,
  native: readonly [string, readonly string[]] | null | undefined,
) {
  if (native === null || native === undefined) return type === 'String' ? 191 : Infinity
  return ['VarChar', 'Char', 'VarBinary', 'Binary'].includes(native[0])
    ? Number(native[1][0] ?? 1)
    : Infinity
}
