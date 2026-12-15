import { Effect } from 'effect'
import * as z from 'zod'

import type { Dialect } from '../database/url.js'
import type { ClientOperation, ClientQuery } from '../generator/client-queries.js'
import type { PlannedStatement } from '../generator/query-examples.js'
import { QueryCompilerError } from './errors.js'

/** A query with the statement the library builds for it, or, where it refused the query, why. */
export type BuiltQuery = {
  readonly example: ClientQuery
  readonly statements: readonly PlannedStatement[] | null
  readonly error: string | null
}

type Built = { readonly sql: string; readonly params: readonly unknown[] }

// A value as the docs write it after the statement: JSON has no date, bigint or bytes.
function paramOf(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'bigint') return String(value)
  if (value instanceof Uint8Array) return Buffer.from(value).toString('base64')
  return Array.isArray(value) ? value.map((item) => paramOf(item)) : value
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

// Each query built, or the message of what the library threw at it.
function buildAll(
  examples: readonly ClientQuery[],
  build: (operation: ClientOperation) => Built,
): readonly BuiltQuery[] {
  return examples.map((example) => {
    try {
      const { sql, params } = build(example.operation)
      const statement = { sql, params: params.map((value) => paramOf(value)) }
      return { example, statements: [statement], error: null }
    } catch (e) {
      return { example, statements: null, error: messageOf(e) }
    }
  })
}

type Statement = { readonly toSQL: () => { readonly sql: string; readonly params: unknown[] } }

type RelationalTable = {
  readonly findMany: (options: object) => Statement
  readonly findFirst: (options: object) => Statement
}

/** What the queries call of a drizzle-orm database. */
type DrizzleDb = {
  readonly select: (fields?: object) => { readonly from: (table: unknown) => Statement }
  readonly insert: (table: unknown) => { readonly values: (values: object) => Statement }
  readonly update: (table: unknown) => {
    readonly set: (values: object) => { readonly where: (condition: unknown) => Statement }
  }
  readonly delete: (table: unknown) => { readonly where: (condition: unknown) => Statement }
  readonly query: { readonly [table: string]: RelationalTable | undefined }
}

const DrizzleProbe = z
  .object({
    __drizzle: z
      .custom<(callback: () => Promise<object>, config: object) => DrizzleDb>(
        (value) => typeof value === 'function',
      )
      .meta({ description: "The proxy driver's `drizzle`, which builds SQL and sends none." }),
    __eq: z
      .custom<(column: unknown, value: unknown) => unknown>((value) => typeof value === 'function')
      .meta({ description: "drizzle-orm's `eq`." }),
    __and: z
      .custom<(...conditions: unknown[]) => unknown>((value) => typeof value === 'function')
      .meta({ description: "drizzle-orm's `and`." }),
    __count: z
      .custom<() => unknown>((value) => typeof value === 'function')
      .meta({ description: "drizzle-orm's `count`." }),
    relations: z.unknown().meta({ description: 'What `defineRelations` returned, if any.' }),
  })
  .loose()
  .meta({ description: 'The module the docs import: the schema, the proxy driver, the operators' })

// A table is an instance of drizzle's own class, which `z.record` takes for no record.
const Columns = z
  .custom<{ readonly [column: string]: unknown }>(
    (value) => typeof value === 'object' && value !== null,
  )
  .meta({ description: "A table: its columns by their keys, beside drizzle's own members" })

/**
 * The SQL each query sends, as hekireki's own drizzle-orm builds it over the tables
 * `hekireki-drizzle` writes. The schema is imported from memory and the queries are built with
 * the proxy driver, so nothing is written and nothing connects to a database. A query drizzle-orm
 * refuses carries its message instead.
 *
 * @param input.module - the module `drizzleProbeModule` wrote
 * @param input.examples - the queries
 * @returns each query with its statement, or why there is none
 */
export function drizzleSql(input: {
  readonly module: string
  readonly examples: readonly ClientQuery[]
}) {
  return Effect.gen(function* () {
    const loaded = yield* Effect.tryPromise({
      try: (): Promise<unknown> =>
        import(`data:text/javascript,${encodeURIComponent(input.module)}`),
      catch: (error) =>
        new QueryCompilerError({
          message: `the schema hekireki-drizzle writes does not load: ${messageOf(error)}`,
        }),
    })
    const probe = DrizzleProbe.safeParse(loaded)
    if (!probe.success) {
      return yield* new QueryCompilerError({ message: 'drizzle-orm is not one hekireki can read' })
    }
    const { __and: and, __count: count, __drizzle: drizzle, __eq: eq, relations } = probe.data
    const db = yield* Effect.try({
      try: () =>
        drizzle(() => Promise.resolve({ rows: [] }), relations === undefined ? {} : { relations }),
      catch: (error) => new QueryCompilerError({ message: messageOf(error) }),
    })
    const tableOf = (name: string) => Columns.parse(probe.data[name])
    const found = (name: string, where: readonly (readonly [string, unknown])[]) => {
      const table = tableOf(name)
      const conditions = where.map(([column, value]) => eq(table[column], value))
      return conditions.length === 1 ? conditions[0] : and(...conditions)
    }
    const relational = (name: string) => {
      const table = db.query[name]
      if (table === undefined) throw new TypeError(`db.query has no ${name}`)
      return table
    }
    return buildAll(input.examples, (operation) => {
      const table = tableOf(operation.table)
      switch (operation.kind) {
        case 'select':
          return db.select().from(table).toSQL()
        case 'count':
          return db.select({ count: count() }).from(table).toSQL()
        case 'with':
          return relational(operation.table)
            .findMany({
              with: Object.fromEntries(operation.relations.map((name) => [name, true])),
            })
            .toSQL()
        case 'find':
          return relational(operation.table)
            .findFirst({ where: Object.fromEntries(operation.where) })
            .toSQL()
        case 'insert':
          return db.insert(table).values(Object.fromEntries(operation.values)).toSQL()
        case 'update':
          return db
            .update(table)
            .set(Object.fromEntries(operation.set))
            .where(found(operation.table, operation.where))
            .toSQL()
        case 'delete':
          return db.delete(table).where(found(operation.table, operation.where)).toSQL()
        default:
          return operation satisfies never
      }
    })
  })
}

type Compilable = {
  readonly compile: () => { readonly sql: string; readonly parameters: readonly unknown[] }
}

type Filtered = Compilable & {
  readonly where: (column: string, operator: string, value: unknown) => Filtered
}

type CountBuilder = {
  readonly fn: { readonly countAll: () => { readonly as: (name: string) => unknown } }
}

/** What the queries call of a Kysely database. */
type KyselyDb = {
  readonly selectFrom: (table: string) => {
    readonly selectAll: () => Filtered
    readonly select: (selection: (builder: CountBuilder) => unknown) => Compilable
  }
  readonly insertInto: (table: string) => { readonly values: (values: object) => Compilable }
  readonly updateTable: (table: string) => { readonly set: (values: object) => Filtered }
  readonly deleteFrom: (table: string) => Filtered
}

const Constructor = z
  .custom<new (...args: readonly unknown[]) => object>((value) => typeof value === 'function')
  .meta({ description: 'A class Kysely exports' })

// Kysely's own types follow a `DB` known when the query is written, and following them here
// costs the type checker more than the whole of this package: the module is read as what the
// docs' queries call of it.
const KyselyModule = z
  .object({
    Kysely: z
      .custom<new (config: object) => KyselyDb>((value) => typeof value === 'function')
      .meta({ description: 'The query builder.' }),
    DummyDriver: Constructor.meta({ description: 'The driver that runs nothing.' }),
  })
  .loose()
  .meta({ description: 'What the queries are built with of Kysely' })

/** The classes that write a database's SQL, by the prefix Kysely names them with. */
const KYSELY_PREFIX = { postgresql: 'Postgres', mysql: 'Mysql', sqlite: 'Sqlite' } as const

// Named apart from the `import()`, so that the type checker does not read Kysely's types.
const KYSELY = 'kysely'

function compiled(query: Compilable): Built {
  const { sql, parameters } = query.compile()
  return { sql, params: parameters }
}

function filtered(query: Filtered, where: readonly (readonly [string, unknown])[]) {
  return compiled(
    where.reduce((filter, [column, value]) => filter.where(column, '=', value), query),
  )
}

/**
 * The SQL each query sends, as hekireki's own Kysely compiles it for the database: the builder is
 * made with Kysely's `DummyDriver`, so nothing connects to one. A query Kysely refuses carries
 * its message instead.
 *
 * @param input.dialect - the database the SQL is written for
 * @param input.examples - the queries
 * @returns each query with its statement, or why there is none
 */
export function kyselySql(input: {
  readonly dialect: Dialect
  readonly examples: readonly ClientQuery[]
}) {
  return Effect.gen(function* () {
    const loaded = yield* Effect.tryPromise({
      try: (): Promise<unknown> => import(KYSELY),
      catch: (error) => new QueryCompilerError({ message: messageOf(error) }),
    })
    const module = KyselyModule.safeParse(loaded)
    if (!module.success) {
      return yield* new QueryCompilerError({ message: 'Kysely is not one hekireki can read' })
    }
    const { DummyDriver, Kysely } = module.data
    const prefix = KYSELY_PREFIX[input.dialect]
    const parts = z
      .tuple([Constructor, Constructor, Constructor])
      .safeParse([
        module.data[`${prefix}Adapter`],
        module.data[`${prefix}Introspector`],
        module.data[`${prefix}QueryCompiler`],
      ])
    if (!parts.success) {
      return yield* new QueryCompilerError({ message: `Kysely writes no SQL for ${prefix}` })
    }
    const [Adapter, Introspector, Compiler] = parts.data
    const db = new Kysely({
      dialect: {
        createAdapter: () => new Adapter(),
        createDriver: () => new DummyDriver(),
        createIntrospector: (instance: unknown) => new Introspector(instance),
        createQueryCompiler: () => new Compiler(),
      },
    })
    return buildAll(input.examples, (operation) => {
      switch (operation.kind) {
        case 'select':
          return compiled(db.selectFrom(operation.table).selectAll())
        case 'count':
          return compiled(
            db.selectFrom(operation.table).select((builder) => builder.fn.countAll().as('count')),
          )
        case 'find':
          return filtered(db.selectFrom(operation.table).selectAll(), operation.where)
        case 'insert':
          return compiled(
            db.insertInto(operation.table).values(Object.fromEntries(operation.values)),
          )
        case 'update':
          return filtered(
            db.updateTable(operation.table).set(Object.fromEntries(operation.set)),
            operation.where,
          )
        case 'delete':
          return filtered(db.deleteFrom(operation.table), operation.where)
        case 'with':
          throw new TypeError('Kysely reads no relations')
        default:
          return operation satisfies never
      }
    })
  })
}
