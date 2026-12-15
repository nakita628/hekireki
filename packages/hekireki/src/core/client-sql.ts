import { Effect } from 'effect'
import * as z from 'zod'

import type { ClientQuery } from '../generator/client-queries.js'
import type { PlannedStatement } from '../generator/query-examples.js'
import { QueryCompilerError } from './errors.js'

/** A query with the statement the library builds for it, or, where it refused the query, why. */
export type BuiltQuery = {
  readonly example: ClientQuery
  readonly statements: readonly PlannedStatement[] | null
  readonly error: string | null
}

const SqlModule = z
  .object({
    default: z.array(z.custom<() => unknown>((value) => typeof value === 'function')).meta({
      description: 'One function per query, each returning the statement its call builds.',
    }),
  })
  .meta({ description: 'The module `drizzleSqlModule` or `kyselySqlModule` wrote, imported' })

const Statement = z
  .object({
    sql: z.string().meta({ description: 'The SQL.', example: 'select "id" from "users"' }),
    params: z
      .array(z.unknown())
      .optional()
      .meta({ description: "The values, as Drizzle's `toSQL` names them." }),
    parameters: z
      .array(z.unknown())
      .optional()
      .meta({ description: "The values, as Kysely's `compile` names them." }),
  })
  .meta({
    description: "A statement as the library returns it: Drizzle's `toSQL` or Kysely's `compile`",
  })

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

/**
 * The SQL each query sends, taken from the library itself: the module holds each query's own
 * call, ending in `.toSQL()` (Drizzle) or `.compile()` (Kysely) where the docs' call is awaited,
 * and hekireki's own drizzle-orm or Kysely evaluates it. The module is imported from memory and
 * its `db` has no database behind it, so nothing is written and nothing connects. A query the
 * library refuses carries its message instead.
 *
 * @param input.module - the module `drizzleSqlModule` or `kyselySqlModule` wrote for the queries
 * @param input.examples - the queries, in the order the module holds them
 * @returns each query with its statement, or why there is none
 */
export function clientSql(input: {
  readonly module: string
  readonly examples: readonly ClientQuery[]
}) {
  return Effect.gen(function* () {
    const loaded = yield* Effect.tryPromise({
      try: (): Promise<unknown> =>
        import(`data:text/javascript,${encodeURIComponent(input.module)}`),
      catch: (error) =>
        new QueryCompilerError({
          message: `the module that builds the SQL does not load: ${messageOf(error)}`,
        }),
    })
    const module = SqlModule.safeParse(loaded)
    if (!module.success || module.data.default.length !== input.examples.length) {
      return yield* new QueryCompilerError({
        message: 'the module that builds the SQL does not hold a statement for each query',
      })
    }
    return yield* Effect.forEach(
      input.examples,
      (example, index) =>
        Effect.try({
          try: () => Statement.parse(module.data.default[index]?.()),
          catch: (error) => messageOf(error),
        }).pipe(
          Effect.match({
            onSuccess: ({ sql, params, parameters }): BuiltQuery => ({
              example,
              statements: [{ sql, params: (params ?? parameters ?? []).map((v) => paramOf(v)) }],
              error: null,
            }),
            onFailure: (error): BuiltQuery => ({ example, statements: null, error }),
          }),
        ),
      { concurrency: 1 },
    )
  })
}
