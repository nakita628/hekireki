import path from 'node:path'

import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitRaw } from '../emit/index.js'
import { exists, readDirectory, removePath } from '../file/index.js'
import { fmtMarkdown } from '../format/index.js'
import type { QueryClient } from '../generator/client-queries.js'
import {
  drizzleQueries,
  drizzleSqlModule,
  kyselyQueries,
  kyselySqlModule,
} from '../generator/client-queries.js'
import { erDiagramSvg, neighborhood, schemaSvg } from '../generator/dbml.js'
import { DOCS_FILES, docsMarkdown, modelDiagramPath } from '../generator/docs.js'
import { drizzleSchema, parsePrismaProvider } from '../generator/drizzle.js'
import type { PlannedStatement } from '../generator/query-examples.js'
import { queryExamples } from '../generator/query-examples.js'
import { schemaSql } from '../migrate/adapter/schema-sql.js'
import { getString } from '../prisma/config.js'
import { prismaBlocks, viewNames } from '../prisma/schema-text.js'
import { dialectOf, readSchemaFiles, schemaText } from '../schema/index.js'
import { formatSql } from '../sql/index.js'
import { makeSchema } from '../studio/server/domain/schema.js'
import type { BuiltQuery } from './client-sql.js'
import { clientSql } from './client-sql.js'
import { diagramStyle } from './diagram-style.js'
import { GeneratorConfigError } from './errors.js'
import { requireOutput } from './output.js'
import { compileQueries } from './query-compiler.js'

const OPTIONS = new Set(['theme', 'wireStyle', 'client'])

/**
 * Writes the schema's docs into the directory `output` names: README.md (each model with its
 * fields, indexes, relations, `CREATE TABLE` and queries beside the SQL they send),
 * beside the ER diagram it opens with (er.svg) and one diagram per model with a relation
 * (tables/<Model>.svg: the model and the models it joins). The diagram of a model that is gone is
 * removed, so a directory written again holds none that is stale.
 *
 * `output` names the directory, so a path with an extension is refused rather than written into
 * as one; `theme` (`light`, `dark`), `wireStyle` (`curved`, `orthogonal`) and `client` (`prisma`,
 * `drizzle`, `kysely`: the library the queries are written in) are the options, and any other is
 * refused.
 */
export function docs(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const dir = yield* requireOutput(options, 'Hekireki-Docs')
    if (path.extname(dir) !== '') {
      return yield* new GeneratorConfigError({
        message: `output for Hekireki-Docs names the directory the docs are written into; "${dir}" ends in "${path.extname(dir)}".`,
      })
    }
    const config = options.generator.config
    const unread = Object.keys(config).filter((name) => !OPTIONS.has(name))
    if (unread.length > 0) {
      return yield* new GeneratorConfigError({
        message: `Hekireki-Docs does not read ${unread.map((name) => `"${name}"`).join(', ')}; it takes theme, wireStyle, client.`,
      })
    }
    const client = yield* queryClient(getString(config['client']))
    const style = yield* diagramStyle(
      { theme: getString(config['theme']), wireStyle: getString(config['wireStyle']) },
      'Hekireki-Docs',
    )
    // CockroachDB reads as PostgreSQL elsewhere, but its tables are not PostgreSQL's to write.
    const provider = options.datasources[0]?.activeProvider ?? null
    const dialect = provider === 'cockroachdb' ? null : dialectOf(provider)
    const files = dialect === null ? [] : yield* readSchemaFiles(options.schemaPath)
    const statements =
      dialect === null ? [] : yield* schemaSql({ files, dialect, cwd: process.cwd() })
    // Each query beside the SQL it sends, built by the library itself, which hekireki depends on:
    // Prisma Client's query compiler, drizzle-orm, Kysely. Nothing connects to a database.
    const built =
      client === 'prisma'
        ? yield* prismaQueries(options, dialect, schemaText(files))
        : yield* clientQueries(options, client, dialect)
    const queries = yield* Effect.forEach(
      built,
      ({ example, statements: planned, error }) =>
        formatStatements(planned ?? [], dialect).pipe(
          Effect.map((formatted) => ({
            example,
            statements: planned === null ? null : formatted,
            error,
          })),
        ),
      { concurrency: 1 },
    )
    const readme = yield* fmtMarkdown(
      docsMarkdown({ datamodel: options.dmmf.datamodel, statements, queries, client }),
    )
    const schema = makeSchema({
      dmmf: { datamodel: options.dmmf.datamodel },
      files: [],
      provider: null,
      blocks: [],
    })
    const related = new Set(schema.relations.flatMap((r) => [r.from.model, r.to.model]))
    const diagrams = schema.models
      .filter((model) => related.has(model.name))
      .map((model) => ({
        name: modelDiagramPath(model.name),
        data: schemaSvg(neighborhood(schema, model.name), style),
      }))
    const modelsDir = path.join(dir, DOCS_FILES.models)
    const kept = new Set(diagrams.map(({ name }) => path.basename(name)))
    const present = (yield* exists(modelsDir)) ? yield* readDirectory(modelsDir) : []
    yield* Effect.forEach(
      present.filter((name) => name.endsWith('.svg') && !kept.has(name)),
      (name) => removePath(path.join(modelsDir, name)),
      { discard: true, concurrency: 1 },
    )
    return yield* Effect.forEach(
      [
        { name: 'README.md', data: readme },
        { name: DOCS_FILES.diagram, data: erDiagramSvg(options.dmmf.datamodel, style) },
        ...diagrams,
      ],
      ({ name, data }) => {
        const file = path.join(dir, name)
        return emitRaw(data, path.dirname(file), file)
      },
      { discard: true, concurrency: 1 },
    )
  })
}

// The library the queries are written in: Prisma Client unless `client` names another.
function queryClient(setting: string | undefined) {
  if (setting === undefined || setting === 'prisma') return Effect.succeed<QueryClient>('prisma')
  return setting === 'drizzle' || setting === 'kysely'
    ? Effect.succeed<QueryClient>(setting)
    : Effect.fail(
        new GeneratorConfigError({
          message: `client for Hekireki-Docs is "${setting}"; it takes prisma, drizzle, kysely.`,
        }),
      )
}

// Prisma Client's queries, compiled by the query compiler of the `@prisma/client` hekireki
// depends on; the calls alone for a database hekireki writes no SQL for.
function prismaQueries(
  options: GeneratorOptions,
  dialect: 'postgresql' | 'mysql' | 'sqlite' | null,
  datamodel: string,
) {
  return Effect.gen(function* () {
    const examples = queryExamples(options.dmmf)
    return dialect === null
      ? examples.map((example) => ({ example, statements: null, error: null }))
      : yield* compileQueries({ datamodel, dialect, examples })
  })
}

// Drizzle's or Kysely's queries over what `hekireki-drizzle` or `hekireki-kysely` writes for the
// schema, built by hekireki's own drizzle-orm or kysely; the calls alone for a database hekireki
// writes no SQL for.
function clientQueries(
  options: GeneratorOptions,
  client: 'drizzle' | 'kysely',
  dialect: 'postgresql' | 'mysql' | 'sqlite' | null,
) {
  return Effect.gen(function* () {
    const provider = options.datasources[0]?.activeProvider ?? 'postgresql'
    const parsed = parsePrismaProvider(provider)
    if (!parsed.ok) {
      return yield* new GeneratorConfigError({
        message: `client "${client}" for Hekireki-Docs does not take ${provider}. Supported providers are postgresql, cockroachdb, mysql, and sqlite.`,
      })
    }
    const { datamodel } = options.dmmf
    const blocks = prismaBlocks(options.datamodel)
    const views = viewNames(blocks)
    const examples =
      client === 'drizzle'
        ? drizzleQueries(datamodel, parsed.value, views)
        : kyselyQueries(datamodel, parsed.value, views)
    if (dialect === null) {
      return examples.map((example): BuiltQuery => ({ example, statements: null, error: null }))
    }
    // The library evaluates each query's own call, in a module imported from memory.
    const module =
      client === 'drizzle'
        ? drizzleSqlModule(
            drizzleSchema(datamodel, parsed.value, datamodel.indexes, views, blocks),
            parsed.value,
            examples,
            (specifier) => import.meta.resolve(specifier),
          )
        : kyselySqlModule(dialect, examples, (specifier) => import.meta.resolve(specifier))
    return yield* clientSql({ module, examples })
  })
}

function formatStatements(
  statements: readonly PlannedStatement[],
  dialect: 'postgresql' | 'mysql' | 'sqlite' | null,
) {
  return Effect.forEach(
    statements,
    ({ sql, params }) =>
      formatSql(sql, dialect).pipe(Effect.map((text) => ({ sql: text, params }))),
    { concurrency: 1 },
  )
}
