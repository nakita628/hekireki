import type { DMMF } from '@prisma/generator-helper'

import { tableExportNames, voidTables } from '../helper/drizzle.js'
import type { ExternalTables } from '../helper/drizzle.js'
import { isDbGenerated } from '../helper/kysely.js'
import { tsString } from '../literal/typescript.js'

/** The library the docs write each model's queries in. */
export type QueryClient = 'prisma' | 'drizzle' | 'kysely' | 'void'

/**
 * One query of a model as the docs show it: the call, and `build`, the same call as the
 * expression that returns its statement (`.toSQL()` of Drizzle, `.compile()` of Kysely) in place
 * of running it. The library itself evaluates `build`, so the SQL is the call's own. `build` is
 * null for a call hekireki has no library to build the SQL of, which the docs show alone.
 */
export type ClientQuery = {
  readonly model: string
  readonly name: string
  readonly description: string
  readonly code: string
  readonly build: string | null
}

const INSTANT = '2026-01-01T00:00:00.000Z'

/** A value of each scalar type as a Drizzle column of `hekireki-drizzle` takes it, as code. */
const DRIZZLE_SAMPLES: Readonly<Record<string, string>> = {
  String: "'example'",
  Int: '1',
  BigInt: '1n',
  Float: '1.5',
  Decimal: "'9.99'",
  Boolean: 'true',
  DateTime: `new Date('${INSTANT}')`,
  Json: '{}',
  Bytes: 'Uint8Array.from([1, 2, 3])',
}

/** A value of each scalar type as a column of `hekireki-kysely`'s `DB` takes it, as code. */
const KYSELY_SAMPLES: Readonly<Record<string, string>> = {
  ...DRIZZLE_SAMPLES,
  Json: 'JSON.stringify({})',
  Bytes: 'Buffer.from([1, 2, 3])',
}

// better-sqlite3 binds no boolean, and a DateTime there is the text Prisma writes.
const KYSELY_SQLITE_SAMPLES: Readonly<Record<string, string>> = {
  ...KYSELY_SAMPLES,
  Boolean: '1',
  DateTime: `'${INSTANT.replace('Z', '+00:00')}'`,
}

// One value of the field's type, as code: a sample of its scalar, or the first value of its enum
// as the database stores it.
function elementSample(
  field: DMMF.Field,
  enums: readonly DMMF.DatamodelEnum[],
  samples: Readonly<Record<string, string>>,
) {
  if (field.kind === 'scalar') return samples[field.type]
  if (field.kind !== 'enum') return undefined
  const first = enums.find((e) => e.name === field.type)?.values[0]
  const stored = first?.dbName ?? first?.name
  return stored === undefined ? undefined : tsString(stored)
}

type Named = { readonly key: string; readonly code: string }

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u

// An object as TypeScript writes it, a key that is no identifier as a string.
function objectCode(entries: readonly Named[]) {
  if (entries.length === 0) return '{}'
  const written = entries.map(
    (entry) => `${IDENTIFIER.test(entry.key) ? entry.key : tsString(entry.key)}: ${entry.code}`,
  )
  return `{ ${written.join(', ')} }`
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
  readonly samples: Readonly<Record<string, string>>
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
      return [{ key: library.column(field), code: field.isList ? `[${element}]` : element }]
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
    const query = (name: string, description: string, call: string): ClientQuery => ({
      model: model.name,
      name,
      description,
      code: `await ${call}`,
      build: `${call}.toSQL()`,
    })
    const conditions = (where ?? []).map((entry) => `eq(${table}.${entry.key}, ${entry.code})`)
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
            ),
            ...(set === null
              ? []
              : [
                  query(
                    'update',
                    'Update a row',
                    `db.update(${table}).set(${objectCode(set)}).where(${found})`,
                  ),
                ]),
            query('delete', 'Delete a row', `db.delete(${table}).where(${found})`),
          ]
    return [
      query('select', 'Every row', `db.select().from(${table})`),
      query('count', 'How many rows there are', `db.select({ count: count() }).from(${table})`),
      ...(relations.length === 0
        ? []
        : [
            query(
              'findMany',
              'Every row with its relations',
              `db.query.${table}.findMany({ with: { ${included} } })`,
            ),
          ]),
      ...keyed.slice(0, 1),
      ...(insert === null
        ? []
        : [query('insert', 'Create a row', `db.insert(${table}).values(${objectCode(insert)})`)]),
      ...keyed.slice(1),
    ]
  })
}

/**
 * Each model's queries in a Void project (https://void.cloud), over the tables `hekireki-void`
 * writes: the queries `drizzleQueries` writes, as Void's drizzle-orm 0.45 takes them. A table
 * another module declares is named by its export there, and has no relational query, its
 * `relations` being that module's to write. The rows with their relations are read only where
 * `relation` writes the `relations`, and name the ones written.
 *
 * The SQL of a query through `db.select`, `db.insert`, `db.update` and `db.delete` is built over
 * the tables `hekireki-drizzle` writes for the same schema, which `build` names. A relational
 * query (`db.query`) has no `build`: drizzle-orm 1.0, which hekireki builds with, no longer holds
 * the relational queries of 0.45.
 *
 * @param datamodel - the models and enums Prisma parsed
 * @param provider - the provider of the datasource, which the table exports turn on
 * @param views - the names of the schema's `view` blocks
 * @param relation - whether the schema holds each table's `relations`
 * @param external - the tables another module declares
 * @returns the queries, model by model; each `code` reads `db`, the tables, and drizzle-orm's
 *   `eq`, `and` and `count`
 */
export function voidQueries(
  datamodel: DMMF.Datamodel,
  provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite',
  views: ReadonlySet<string>,
  relation: boolean,
  external?: ExternalTables,
): readonly ClientQuery[] {
  const built = tableExportNames(datamodel.models, datamodel.enums, provider)
  const tables = voidTables(datamodel.models, datamodel.enums, provider, views, external)
  return datamodel.models.flatMap((model) => {
    const entry = tables.get(model.name)
    const table = entry?.table ?? model.name
    const builtTable = built.get(model.name) ?? model.name
    const { where, insert, set } = partsOf(model, datamodel.enums, views, DRIZZLE)
    // `call` takes the table's name: the export of `db/schema.ts` in the docs, and the export of
    // `hekireki-drizzle` where the SQL is built.
    const query = (
      name: string,
      description: string,
      call: (name: string) => string,
    ): ClientQuery => ({
      model: model.name,
      name,
      description,
      code: `await ${call(table)}`,
      build: `${call(builtTable)}.toSQL()`,
    })
    const relational = (name: string, description: string, call: string): ClientQuery => ({
      model: model.name,
      name,
      description,
      code: `await ${call}`,
      build: null,
    })
    const found = (name: string) => {
      const conditions = (where ?? []).map((part) => `eq(${name}.${part.key}, ${part.code})`)
      return conditions.length === 1 ? conditions.join('') : `and(${conditions.join(', ')})`
    }
    const isExternal = entry?.isExternal ?? false
    const included = (relation ? (entry?.relations ?? []) : [])
      .map((name) => `${name}: true`)
      .join(', ')
    const keyed =
      where === null
        ? []
        : [
            ...(set === null
              ? []
              : [
                  query(
                    'update',
                    'Update a row',
                    (name) => `db.update(${name}).set(${objectCode(set)}).where(${found(name)})`,
                  ),
                ]),
            query('delete', 'Delete a row', (name) => `db.delete(${name}).where(${found(name)})`),
          ]
    return [
      query('select', 'Every row', (name) => `db.select().from(${name})`),
      query(
        'count',
        'How many rows there are',
        (name) => `db.select({ count: count() }).from(${name})`,
      ),
      ...(included === ''
        ? []
        : [
            relational(
              'findMany',
              'Every row with its relations',
              `db.query.${table}.findMany({ with: { ${included} } })`,
            ),
          ]),
      ...(where === null || isExternal
        ? []
        : [
            relational(
              'findFirst',
              'One row by what is unique to it',
              `db.query.${table}.findFirst({ where: ${found(table)} })`,
            ),
          ]),
      ...(insert === null
        ? []
        : [
            query(
              'insert',
              'Create a row',
              (name) => `db.insert(${name}).values(${objectCode(insert)})`,
            ),
          ]),
      ...keyed,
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
    const from = tsString(model.dbName ?? model.name)
    const { where, insert, set } = partsOf(model, datamodel.enums, views, library)
    // `run` is the method that sends the call, where `compile` returns its statement instead.
    const query = (
      name: string,
      description: string,
      call: string,
      run: 'execute' | 'executeTakeFirst' | 'executeTakeFirstOrThrow' = 'execute',
    ): ClientQuery => ({
      model: model.name,
      name,
      description,
      code: `await ${call}.${run}()`,
      build: `${call}.compile()`,
    })
    const found = (where ?? [])
      .map((entry) => `.where(${tsString(entry.key)}, '=', ${entry.code})`)
      .join('')
    const keyed =
      where === null
        ? []
        : [
            query(
              'selectFrom',
              'One row by what is unique to it',
              `db.selectFrom(${from}).selectAll()${found}`,
              'executeTakeFirst',
            ),
            ...(set === null
              ? []
              : [
                  query(
                    'updateTable',
                    'Update a row',
                    `db.updateTable(${from}).set(${objectCode(set)})${found}`,
                  ),
                ]),
            query('deleteFrom', 'Delete a row', `db.deleteFrom(${from})${found}`),
          ]
    return [
      query('selectFrom', 'Every row', `db.selectFrom(${from}).selectAll()`),
      query(
        'count',
        'How many rows there are',
        `db.selectFrom(${from}).select((eb) => eb.fn.countAll().as('count'))`,
        'executeTakeFirstOrThrow',
      ),
      ...keyed.slice(0, 1),
      ...(insert === null
        ? []
        : [
            query(
              'insertInto',
              'Create a row',
              `db.insertInto(${from}).values(${objectCode(insert)})`,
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

// One function per query that has a `build`, each returning the statement its call builds.
function statementLines(queries: readonly ClientQuery[]) {
  return queries.flatMap((query) => (query.build === null ? [] : [`  () => ${query.build},`]))
}

/**
 * The module that builds each Drizzle query's SQL: the schema `hekireki-drizzle` writes as
 * JavaScript, its computed defaults held still, a `db` of drizzle-orm's proxy driver (which
 * builds SQL and needs no database), and each query's `build` over them, as its default export. It
 * is imported from memory, where no package name resolves, so each drizzle-orm module is named
 * by where it is.
 *
 * `db` and the operators are parameters of the function the queries are written in, so the names
 * the docs' calls read are theirs whatever the schema exports.
 *
 * @param schema - the schema module, as `drizzleSchema` writes it
 * @param provider - the provider of the datasource, which picks the proxy driver
 * @param queries - the queries, as `drizzleQueries` writes them
 * @param resolve - where a drizzle-orm module is, as a URL
 */
export function drizzleSqlModule(
  schema: string,
  provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite',
  queries: readonly ClientQuery[],
  resolve: (specifier: string) => string,
) {
  const code = [...STILL_DEFAULTS, ...TYPE_SYNTAX].reduce(
    (text, [written, value]) => text.replaceAll(written, value),
    schema,
  )
  return [
    code,
    `import { drizzle as __drizzle } from '${PROXY_MODULE[provider]}'`,
    "import { and as __and, count as __count, eq as __eq } from 'drizzle-orm'",
    '',
    'export default ((db, and, count, eq) => [',
    ...statementLines(queries),
    '])(',
    "  __drizzle(() => Promise.resolve({ rows: [] }), typeof relations === 'undefined' ? {} : { relations }),",
    '  __and,',
    '  __count,',
    '  __eq,',
    ')',
    '',
  ]
    .join('\n')
    .replaceAll(
      /from '(drizzle-orm(?:\/[\w-]+)?)'/gu,
      (_match, specifier: string) => `from ${JSON.stringify(resolve(specifier))}`,
    )
}

/** The classes that write a database's SQL, by the prefix Kysely names them with. */
const KYSELY_PREFIX = { postgresql: 'Postgres', mysql: 'Mysql', sqlite: 'Sqlite' } as const

/**
 * The module that builds each Kysely query's SQL: a `db` that writes the database's SQL and runs
 * none (Kysely's `DummyDriver`), and each query's `build` over it, as its default export. It is
 * imported from memory, where no package name resolves, so Kysely is named by where it is.
 *
 * @param dialect - the database the SQL is written for
 * @param queries - the queries, as `kyselyQueries` writes them
 * @param resolve - where Kysely is, as a URL
 */
export function kyselySqlModule(
  dialect: 'postgresql' | 'mysql' | 'sqlite',
  queries: readonly ClientQuery[],
  resolve: (specifier: string) => string,
) {
  const prefix = KYSELY_PREFIX[dialect]
  return [
    `import { DummyDriver, Kysely, ${prefix}Adapter, ${prefix}Introspector, ${prefix}QueryCompiler } from ${JSON.stringify(resolve('kysely'))}`,
    '',
    'const db = new Kysely({',
    '  dialect: {',
    `    createAdapter: () => new ${prefix}Adapter(),`,
    '    createDriver: () => new DummyDriver(),',
    `    createIntrospector: (instance) => new ${prefix}Introspector(instance),`,
    `    createQueryCompiler: () => new ${prefix}QueryCompiler(),`,
    '  },',
    '})',
    '',
    'export default [',
    ...statementLines(queries),
    ']',
    '',
  ].join('\n')
}
