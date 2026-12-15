import type { DMMF } from '@prisma/generator-helper'

import { tableExportNames } from '../helper/drizzle.js'
import { isDbGenerated } from '../helper/kysely.js'
import { tsString } from '../literal/typescript.js'

/** The library the docs write each model's queries in. */
export type QueryClient = 'prisma' | 'drizzle' | 'kysely'

/** Columns with a value each, in the order the query names them. */
type Columns = readonly (readonly [column: string, value: unknown])[]

/**
 * What a query does, for the library to build it from: `table` and the columns are the names the
 * library knows them by (the export and keys of `hekireki-drizzle`'s tables, the keys of
 * `hekireki-kysely`'s `DB`).
 */
export type ClientOperation =
  | { readonly kind: 'select' | 'count'; readonly table: string }
  | { readonly kind: 'with'; readonly table: string; readonly relations: readonly string[] }
  | { readonly kind: 'find' | 'delete'; readonly table: string; readonly where: Columns }
  | { readonly kind: 'insert'; readonly table: string; readonly values: Columns }
  | {
      readonly kind: 'update'
      readonly table: string
      readonly set: Columns
      readonly where: Columns
    }

/** One query of a model as the docs show it: the call, and what the library builds its SQL from. */
export type ClientQuery = {
  readonly model: string
  readonly name: string
  readonly description: string
  readonly code: string
  readonly operation: ClientOperation
}

type Sample = { readonly code: string; readonly value: unknown }

const INSTANT = '2026-01-01T00:00:00.000Z'

/** A value of each scalar type as a Drizzle column of `hekireki-drizzle` takes it. */
const DRIZZLE_SAMPLES: Readonly<Record<string, Sample>> = {
  String: { code: "'example'", value: 'example' },
  Int: { code: '1', value: 1 },
  BigInt: { code: '1n', value: 1n },
  Float: { code: '1.5', value: 1.5 },
  Decimal: { code: "'9.99'", value: '9.99' },
  Boolean: { code: 'true', value: true },
  DateTime: { code: `new Date('${INSTANT}')`, value: new Date(INSTANT) },
  Json: { code: '{}', value: {} },
  Bytes: { code: 'Uint8Array.from([1, 2, 3])', value: Uint8Array.from([1, 2, 3]) },
}

/** A value of each scalar type as a column of `hekireki-kysely`'s `DB` takes it. */
const KYSELY_SAMPLES: Readonly<Record<string, Sample>> = {
  ...DRIZZLE_SAMPLES,
  Json: { code: 'JSON.stringify({})', value: '{}' },
  Bytes: { code: 'Buffer.from([1, 2, 3])', value: Buffer.from([1, 2, 3]) },
}

// better-sqlite3 binds no boolean, and a DateTime there is the text Prisma writes.
const KYSELY_SQLITE_SAMPLES: Readonly<Record<string, Sample>> = {
  ...KYSELY_SAMPLES,
  Boolean: { code: '1', value: 1 },
  DateTime: {
    code: `'${INSTANT.replace('Z', '+00:00')}'`,
    value: INSTANT.replace('Z', '+00:00'),
  },
}

// One value of the field's type: a sample of its scalar, or the first value of its enum as the
// database stores it.
function elementSample(
  field: DMMF.Field,
  enums: readonly DMMF.DatamodelEnum[],
  samples: Readonly<Record<string, Sample>>,
): Sample | undefined {
  if (field.kind === 'scalar') return samples[field.type]
  if (field.kind !== 'enum') return undefined
  const first = enums.find((e) => e.name === field.type)?.values[0]
  const stored = first?.dbName ?? first?.name
  return stored === undefined ? undefined : { code: tsString(stored), value: stored }
}

type Named = { readonly key: string; readonly sample: Sample }

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u

// An object as TypeScript writes it, a key that is no identifier as a string.
function objectCode(entries: readonly Named[]) {
  if (entries.length === 0) return '{}'
  const written = entries.map(
    (entry) =>
      `${IDENTIFIER.test(entry.key) ? entry.key : tsString(entry.key)}: ${entry.sample.code}`,
  )
  return `{ ${written.join(', ')} }`
}

function columnsOf(entries: readonly Named[]): Columns {
  return entries.map((entry) => [entry.key, entry.sample.value] as const)
}

function isColumn(field: DMMF.Field) {
  return field.kind === 'scalar' || field.kind === 'enum'
}

// The fields one row is found by: the primary key, else the first unique field, else the first
// unique set of fields. None for a model nothing unique identifies.
function keyFields(model: DMMF.Model) {
  const byName = new Map(model.fields.map((field) => [field.name, field]))
  const single = model.fields.find((f) => f.isId) ?? model.fields.find((f) => f.isUnique)
  const names =
    model.primaryKey?.fields ??
    (single === undefined ? (model.uniqueIndexes[0]?.fields ?? []) : [single.name])
  const fields = names.flatMap((name) => {
    const field = byName.get(name)
    return field === undefined ? [] : [field]
  })
  return fields.length === names.length ? fields : []
}

// The column an update writes: one that neither finds the row nor holds another table's key.
function updatedField(model: DMMF.Model, key: readonly DMMF.Field[]) {
  const held = new Set([
    ...key.map((field) => field.name),
    ...model.fields.flatMap((field) => field.relationFromFields ?? []),
  ])
  return model.fields.find(
    (field) =>
      isColumn(field) && !field.isId && field.isUpdatedAt !== true && !held.has(field.name),
  )
}

type Library = {
  readonly samples: Readonly<Record<string, Sample>>
  /** The name the library knows a field's column by. */
  readonly column: (field: DMMF.Field) => string
  /** Whether an insert has to give the field. */
  readonly inserted: (field: DMMF.Field) => boolean
}

// What the queries of a model are written from: each set of fields with a value, or null where
// one of them has no value to write. A view is read and not written.
function partsOf(
  model: DMMF.Model,
  enums: readonly DMMF.DatamodelEnum[],
  views: ReadonlySet<string>,
  library: Library,
) {
  const named = (fields: readonly DMMF.Field[]) => {
    const entries = fields.flatMap((field): Named[] => {
      const element = elementSample(field, enums, library.samples)
      if (element === undefined) return []
      const sample = field.isList ? { code: `[${element.code}]`, value: [element.value] } : element
      return [{ key: library.column(field), sample }]
    })
    return entries.length === fields.length ? entries : null
  }
  const written = !views.has(model.name)
  const key = written ? keyFields(model) : []
  const updated = updatedField(model, key)
  return {
    where: key.length === 0 ? null : named(key),
    insert: written ? named(model.fields.filter((f) => isColumn(f) && library.inserted(f))) : null,
    set: updated === undefined ? null : named([updated]),
    relations: written ? model.fields.filter((field) => field.kind === 'object') : [],
  }
}

// drizzle fills a `$defaultFn` and an `$onUpdate` column itself.
const DRIZZLE: Library = {
  samples: DRIZZLE_SAMPLES,
  column: (field) => field.name,
  inserted: (field) =>
    field.isRequired &&
    !field.hasDefaultValue &&
    field.isUpdatedAt !== true &&
    field.isGenerated !== true,
}

/**
 * Each model's queries in Drizzle, over the tables `hekireki-drizzle` writes: every row, how
 * many, the rows with their relations and one row by what is unique to it (both through the
 * relational query API), and an insert, update and delete, with a value of each column's type. A
 * query the model cannot take is left out, as is every write of a view.
 *
 * @param datamodel - the models and enums Prisma parsed
 * @param provider - the provider of the datasource, which the table exports turn on
 * @param views - the names of the schema's `view` blocks
 * @returns the queries, model by model; each `code` reads `db`, the tables, and drizzle-orm's
 *   `eq`, `and` and `count`
 */
export function drizzleQueries(
  datamodel: DMMF.Datamodel,
  provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite',
  views: ReadonlySet<string>,
): readonly ClientQuery[] {
  const exports = tableExportNames(datamodel.models, datamodel.enums, provider)
  return datamodel.models.flatMap((model) => {
    const table = exports.get(model.name) ?? model.name
    const { where, insert, set, relations } = partsOf(model, datamodel.enums, views, DRIZZLE)
    const query = (
      name: string,
      description: string,
      code: string,
      operation: ClientOperation,
    ): ClientQuery => ({ model: model.name, name, description, code: `await ${code}`, operation })
    const conditions = (where ?? []).map(
      (entry) => `eq(${table}.${entry.key}, ${entry.sample.code})`,
    )
    const found = conditions.length === 1 ? conditions.join('') : `and(${conditions.join(', ')})`
    const included = relations.map((field) => `${field.name}: true`).join(', ')
    const keyed =
      where === null
        ? []
        : [
            query(
              'findFirst',
              'One row by what is unique to it',
              `db.query.${table}.findFirst({ where: ${objectCode(where)} })`,
              { kind: 'find', table, where: columnsOf(where) },
            ),
            ...(set === null
              ? []
              : [
                  query(
                    'update',
                    'Update a row',
                    `db.update(${table}).set(${objectCode(set)}).where(${found})`,
                    { kind: 'update', table, set: columnsOf(set), where: columnsOf(where) },
                  ),
                ]),
            query('delete', 'Delete a row', `db.delete(${table}).where(${found})`, {
              kind: 'delete',
              table,
              where: columnsOf(where),
            }),
          ]
    return [
      query('select', 'Every row', `db.select().from(${table})`, { kind: 'select', table }),
      query('count', 'How many rows there are', `db.select({ count: count() }).from(${table})`, {
        kind: 'count',
        table,
      }),
      ...(relations.length === 0
        ? []
        : [
            query(
              'findMany',
              'Every row with its relations',
              `db.query.${table}.findMany({ with: { ${included} } })`,
              { kind: 'with', table, relations: relations.map((field) => field.name) },
            ),
          ]),
      ...keyed.slice(0, 1),
      ...(insert === null
        ? []
        : [
            query('insert', 'Create a row', `db.insert(${table}).values(${objectCode(insert)})`, {
              kind: 'insert',
              table,
              values: columnsOf(insert),
            }),
          ]),
      ...keyed.slice(1),
    ]
  })
}

/**
 * Each model's queries in Kysely, over the `DB` `hekireki-kysely` writes: every row, how many,
 * one row by what is unique to it, and an insert, update and delete, with a value of each
 * column's type. Kysely reads no relations, so there is no query with them. A query the model
 * cannot take is left out, as is every write of a view.
 *
 * @param datamodel - the models and enums Prisma parsed
 * @param provider - the provider of the datasource, which the columns' types turn on
 * @param views - the names of the schema's `view` blocks
 * @returns the queries, model by model; each `code` reads `db`, a `Kysely<DB>`
 */
export function kyselyQueries(
  datamodel: DMMF.Datamodel,
  provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite',
  views: ReadonlySet<string>,
): readonly ClientQuery[] {
  const library: Library = {
    samples: provider === 'sqlite' ? KYSELY_SQLITE_SAMPLES : KYSELY_SAMPLES,
    column: (field) => field.dbName ?? field.name,
    // Kysely fills nothing: an insert gives every required column the database has no default for.
    inserted: (field) =>
      field.isRequired && field.isGenerated !== true && !isDbGenerated(field, provider),
  }
  return datamodel.models.flatMap((model) => {
    const table = model.dbName ?? model.name
    const from = tsString(table)
    const { where, insert, set } = partsOf(model, datamodel.enums, views, library)
    const query = (
      name: string,
      description: string,
      code: string,
      operation: ClientOperation,
    ): ClientQuery => ({ model: model.name, name, description, code: `await ${code}`, operation })
    const found = (where ?? [])
      .map((entry) => `.where(${tsString(entry.key)}, '=', ${entry.sample.code})`)
      .join('')
    const keyed =
      where === null
        ? []
        : [
            query(
              'selectFrom',
              'One row by what is unique to it',
              `db.selectFrom(${from}).selectAll()${found}.executeTakeFirst()`,
              { kind: 'find', table, where: columnsOf(where) },
            ),
            ...(set === null
              ? []
              : [
                  query(
                    'updateTable',
                    'Update a row',
                    `db.updateTable(${from}).set(${objectCode(set)})${found}.execute()`,
                    { kind: 'update', table, set: columnsOf(set), where: columnsOf(where) },
                  ),
                ]),
            query('deleteFrom', 'Delete a row', `db.deleteFrom(${from})${found}.execute()`, {
              kind: 'delete',
              table,
              where: columnsOf(where),
            }),
          ]
    return [
      query('selectFrom', 'Every row', `db.selectFrom(${from}).selectAll().execute()`, {
        kind: 'select',
        table,
      }),
      query(
        'count',
        'How many rows there are',
        `db.selectFrom(${from}).select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()`,
        { kind: 'count', table },
      ),
      ...keyed.slice(0, 1),
      ...(insert === null
        ? []
        : [
            query(
              'insertInto',
              'Create a row',
              `db.insertInto(${from}).values(${objectCode(insert)}).execute()`,
              { kind: 'insert', table, values: columnsOf(insert) },
            ),
          ]),
      ...keyed.slice(1),
    ]
  })
}

// What `hekireki-drizzle` writes for a default computed in the client, and what stands in for it
// while the SQL is built: the function as the schema writes it for an id, and one instant for
// `now()` and `@updatedAt`, so the docs are the same on every run.
const STILL_DEFAULTS: readonly (readonly [written: RegExp, still: string])[] = [
  [/\.\$defaultFn\(\(\) => uuidv7\(\)\)/gu, ".$defaultFn(() => '<uuid(7)>')"],
  [/\.\$defaultFn\(\(\) => crypto\.randomUUID\(\)\)/gu, ".$defaultFn(() => '<uuid(4)>')"],
  [/\.\$defaultFn\(\(\) => createId\(\)\)/gu, ".$defaultFn(() => '<cuid(2)>')"],
  [/\.\$defaultFn\(\(\) => cuid\(\)\)/gu, ".$defaultFn(() => '<cuid()>')"],
  [/\.\$defaultFn\(\(\) => nanoid\(\d*\)\)/gu, ".$defaultFn(() => '<nanoid()>')"],
  [/\.\$defaultFn\(\(\) => ulid\(\)\)/gu, ".$defaultFn(() => '<ulid()>')"],
  [/\.\$defaultFn\(utcNow\)/gu, `.$defaultFn(() => new Date('${INSTANT}'))`],
  [/\.\$onUpdate\(utcNow\)/gu, `.$onUpdate(() => new Date('${INSTANT}'))`],
  // The id generators are no longer called, so the module does not import them.
  [/^import .* from '(?:uuid|@paralleldrive\/cuid2|cuid|nanoid|ulidx)'\n/gmu, ''],
]

// The TypeScript `hekireki-drizzle` writes that is not JavaScript: the type arguments of a
// column helper, the type of `utcNow`'s variable, what a table's callback on a foreign-key cycle
// returns, and a type among the imports.
const TYPE_SYNTAX: readonly (readonly [written: RegExp, erased: string])[] = [
  [/customType<[\s\S]*?>\(\{/gu, 'customType({'],
  [/let now: Date \| undefined/gu, 'let now'],
  [/\(table\): \w+ExtraConfigValue\[\] =>/gu, '(table) =>'],
  [/(?:, type \w+|type \w+, )/gu, ''],
]

const PROXY_MODULE = {
  postgresql: 'drizzle-orm/pg-proxy',
  cockroachdb: 'drizzle-orm/pg-proxy',
  mysql: 'drizzle-orm/mysql-proxy',
  sqlite: 'drizzle-orm/sqlite-proxy',
} as const

/**
 * The module the docs import to build Drizzle's SQL: the schema `hekireki-drizzle` writes as
 * JavaScript, its computed defaults held still, with drizzle-orm's proxy driver (which builds SQL
 * and needs no database) and the operators the queries call. It is imported from memory, where
 * no package name resolves, so each drizzle-orm module is named by where it is.
 *
 * @param schema - the schema module, as `drizzleSchema` writes it
 * @param provider - the provider of the datasource, which picks the proxy driver
 * @param resolve - where a drizzle-orm module is, as a URL
 */
export function drizzleProbeModule(
  schema: string,
  provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite',
  resolve: (specifier: string) => string,
) {
  const code = [...STILL_DEFAULTS, ...TYPE_SYNTAX].reduce(
    (text, [written, value]) => text.replaceAll(written, value),
    schema,
  )
  return [
    code,
    `export { drizzle as __drizzle } from '${PROXY_MODULE[provider]}'`,
    "export { and as __and, count as __count, eq as __eq } from 'drizzle-orm'",
    '',
  ]
    .join('\n')
    .replaceAll(
      /from '(drizzle-orm(?:\/[\w-]+)?)'/gu,
      (_match, specifier: string) => `from ${JSON.stringify(resolve(specifier))}`,
    )
}
