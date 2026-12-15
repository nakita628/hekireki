import path from 'node:path'

import type { DMMF, GeneratorOptions } from '@prisma/generator-helper'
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
  voidQueries,
} from '../generator/client-queries.js'
import { erDiagramSvg, neighborhood, schemaSvg } from '../generator/dbml.js'
import type { DiagramStyle } from '../generator/dbml.js'
import { DOCS_FILES, docsMarkdown, modelDiagramPath } from '../generator/docs.js'
import { drizzleSchema, parsePrismaProvider } from '../generator/drizzle.js'
import type { PlannedStatement } from '../generator/query-examples.js'
import { queryExamples } from '../generator/query-examples.js'
import type { ExternalTables } from '../helper/drizzle.js'
import { schemaSql } from '../migrate/adapter/schema-sql.js'
import { getBool, getString, getStrings } from '../prisma/config.js'
import { prismaBlocks, viewNames } from '../prisma/schema-text.js'
import { dialectOf, parseSchema, readSchemaFiles, schemaText } from '../schema/index.js'
import type { SchemaFile } from '../schema/index.js'
import { formatSql } from '../sql/index.js'
import { makeSchema } from '../studio/server/domain/schema.js'
import type { BuiltQuery } from './client-sql.js'
import { clientSql } from './client-sql.js'
import { diagramStyle } from './diagram-style.js'
import { GeneratorConfigError } from './errors.js'
import { blockExternal, checkedExternal } from './external.js'
import { requireOutput } from './output.js'
import { compileQueries } from './query-compiler.js'
import { schemaFiles } from './schema-source.js'

const OPTIONS = new Set(['theme', 'wireStyle', 'client', 'relation', 'external', 'externalModule'])

/** The options that say what a Void project's `db/schema.ts` holds, read with `client = "void"`. */
const VOID_OPTIONS = ['relation', 'external', 'externalModule'] as const

const CLIENTS = ['prisma', 'drizzle', 'kysely', 'void'] as const

/** One file of a docs directory: its path from the directory, and what it holds. */
export type DocsFile = { readonly path: string; readonly content: string | Uint8Array }

/** The Prisma schema the docs are written for, as its reader hands it over. */
type DocsSource = {
  readonly dmmf: DMMF.Document
  /** The provider of the datasource, null without one. */
  readonly provider: string | null
  /** The schema's files, which the SQL is written from; unread for a database with no SQL. */
  readonly files: readonly SchemaFile[]
  /** The schema as text, which holds the `view` blocks and what DMMF drops. */
  readonly text: string
}

/** How the docs are written: the library of the queries, the drawings, a Void project's tables. */
type DocsSettings = {
  readonly client: QueryClient
  readonly style: DiagramStyle
  readonly relation: boolean
  readonly external: ExternalTables | undefined
}

// CockroachDB reads as PostgreSQL elsewhere, but its tables are not PostgreSQL's to write.
function sqlDialect(provider: string | null) {
  return provider === 'cockroachdb' ? null : dialectOf(provider)
}

/**
 * The files of a docs directory: README.md (each model with its fields, indexes, relations,
 * `CREATE TABLE` and queries beside the SQL they send), the ER diagram it opens with (er.svg) and
 * one diagram per model with a relation (tables/<Model>.svg: the model and the models it joins).
 * Nothing is written.
 */
function docsFiles(source: DocsSource, settings: DocsSettings) {
  return Effect.gen(function* () {
    const { client, style } = settings
    const { datamodel } = source.dmmf
    const dialect = sqlDialect(source.provider)
    const statements =
      dialect === null ? [] : yield* schemaSql({ files: source.files, dialect, cwd: process.cwd() })
    // Each query beside the SQL it sends, built by the library itself, which hekireki depends on:
    // Prisma Client's query compiler, drizzle-orm, Kysely. Nothing connects to a database.
    const built =
      client === 'prisma'
        ? yield* prismaQueries(source.dmmf, dialect, schemaText(source.files))
        : yield* clientQueries(source, client, dialect, settings)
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
    const readme = yield* fmtMarkdown(docsMarkdown({ datamodel, statements, queries, client }))
    const schema = makeSchema({ dmmf: { datamodel }, files: [], provider: null, blocks: [] })
    const related = new Set(schema.relations.flatMap((r) => [r.from.model, r.to.model]))
    const diagrams = schema.models
      .filter((model) => related.has(model.name))
      .map((model): DocsFile => ({
        path: modelDiagramPath(model.name),
        content: schemaSvg(neighborhood(schema, model.name), style),
      }))
    const files: readonly DocsFile[] = [
      { path: 'README.md', content: readme },
      { path: DOCS_FILES.diagram, content: erDiagramSvg(datamodel, style) },
      ...diagrams,
    ]
    return files
  })
}

/**
 * Writes the schema's docs into the directory `output` names: README.md (each model with its
 * fields, indexes, relations, `CREATE TABLE` and queries beside the SQL they send),
 * beside the ER diagram it opens with (er.svg) and one diagram per model with a relation
 * (tables/<Model>.svg: the model and the models it joins). The diagram of a model that is gone is
 * removed, so a directory written again holds none that is stale.
 *
 * `output` names the directory, so a path with an extension is refused rather than written into
 * as one; `theme` (`light`, `dark`), `wireStyle` (`curved`, `orthogonal`) and `client` (`prisma`,
 * `drizzle`, `kysely`, `void`: the library the queries are written in) are the options, with
 * `relation`, `external` and `externalModule` of `hekireki-void` beside `client = "void"`, and any
 * other is refused.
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
        message: `Hekireki-Docs does not read ${unread.map((name) => `"${name}"`).join(', ')}; it takes ${[...OPTIONS].join(', ')}.`,
      })
    }
    const client = yield* queryClient(getString(config['client']))
    yield* voidOnly(
      client,
      VOID_OPTIONS.filter((name) => config[name] !== undefined),
    )
    const style = yield* diagramStyle(
      { theme: getString(config['theme']), wireStyle: getString(config['wireStyle']) },
      'Hekireki-Docs',
    )
    const external = yield* blockExternal(
      getString(config['externalModule']),
      getStrings(config['external']) ?? [],
      'Hekireki-Docs',
    )
    const provider = options.datasources[0]?.activeProvider ?? null
    const source = {
      dmmf: options.dmmf,
      provider,
      files: sqlDialect(provider) === null ? [] : yield* readSchemaFiles(options.schemaPath),
      text: options.datamodel,
    }
    const files = yield* docsFiles(source, {
      client,
      style,
      relation: getBool(config['relation']),
      external,
    })
    const modelsDir = path.join(dir, DOCS_FILES.models)
    const prefix = `${DOCS_FILES.models}/`
    const kept = new Set(
      files.flatMap((file) => (file.path.startsWith(prefix) ? [path.basename(file.path)] : [])),
    )
    const present = (yield* exists(modelsDir)) ? yield* readDirectory(modelsDir) : []
    yield* Effect.forEach(
      present.filter((name) => name.endsWith('.svg') && !kept.has(name)),
      (name) => removePath(path.join(modelsDir, name)),
      { discard: true, concurrency: 1 },
    )
    return yield* Effect.forEach(
      files,
      (file) => {
        const target = path.join(dir, file.path)
        return emitRaw(file.content, path.dirname(target), target)
      },
      { discard: true, concurrency: 1 },
    )
  })
}

/** What `schemaDocs` of `hekireki/docs` takes. */
export type SchemaDocsOptions = {
  /**
   * The Prisma schema: the path of its file or of a directory of `.prisma` files, from the working
   * directory, or the schema's text.
   */
  readonly schema: string
  /** The colours of the drawings; light when left out. */
  readonly theme?: 'light' | 'dark'
  /** How the wires of the drawings run; curved when left out. */
  readonly wireStyle?: 'curved' | 'orthogonal'
  /** The library the queries are written in; Prisma Client when left out. */
  readonly client?: QueryClient
  /** With `client: 'void'`: whether `db/schema.ts` holds each table's `relations`. */
  readonly relation?: boolean
  /** With `client: 'void'`: the tables another module declares, named by their exports. */
  readonly external?: ExternalTables
}

/**
 * The files `hekireki-docs` writes into its directory for a Prisma schema, for a caller that is
 * not `prisma generate`: each with its path from the directory. Nothing is written, and no file
 * of a run before is removed: the caller decides both.
 */
export function schemaDocsFiles(options: SchemaDocsOptions) {
  return Effect.gen(function* () {
    const client = yield* queryClient(options.client)
    yield* voidOnly(
      client,
      (['relation', 'external'] as const).filter((name) => options[name] !== undefined),
    )
    const style = yield* diagramStyle(
      { theme: options.theme, wireStyle: options.wireStyle },
      'Hekireki-Docs',
    )
    const external = yield* checkedExternal(options.external, 'Hekireki-Docs')
    const files = yield* schemaFiles(options.schema)
    const parsed = yield* parseSchema(files)
    return yield* docsFiles(
      { dmmf: parsed.dmmf, provider: parsed.provider, files, text: schemaText(files) },
      { client, style, relation: options.relation ?? false, external },
    )
  })
}

function isQueryClient(setting: string): setting is QueryClient {
  return CLIENTS.some((client) => client === setting)
}

// The library the queries are written in: Prisma Client unless `client` names another.
function queryClient(setting: string | undefined) {
  if (setting === undefined) return Effect.succeed<QueryClient>('prisma')
  return isQueryClient(setting)
    ? Effect.succeed(setting)
    : Effect.fail(
        new GeneratorConfigError({
          message: `client for Hekireki-Docs is "${setting}"; it takes ${CLIENTS.join(', ')}.`,
        }),
      )
}

// What says how a Void project's `db/schema.ts` is written is read for its queries alone, and
// refused beside another client rather than ignored.
function voidOnly(client: QueryClient, given: readonly string[]) {
  return client === 'void' || given.length === 0
    ? Effect.void
    : Effect.fail(
        new GeneratorConfigError({
          message: `Hekireki-Docs reads ${given.map((name) => `"${name}"`).join(', ')} with client "void" only; client is "${client}".`,
        }),
      )
}

// Prisma Client's queries, compiled by the query compiler of the `@prisma/client` hekireki
// depends on; the calls alone for a database hekireki writes no SQL for.
function prismaQueries(
  dmmf: DMMF.Document,
  dialect: 'postgresql' | 'mysql' | 'sqlite' | null,
  datamodel: string,
) {
  return Effect.gen(function* () {
    const examples = queryExamples(dmmf)
    return dialect === null
      ? examples.map((example) => ({ example, statements: null, error: null }))
      : yield* compileQueries({ datamodel, dialect, examples })
  })
}

// Drizzle's or Kysely's queries over what `hekireki-drizzle` or `hekireki-kysely` writes for the
// schema, or a Void project's over what `hekireki-void` writes, built by hekireki's own
// drizzle-orm or kysely; the calls alone for a database hekireki writes no SQL for.
function clientQueries(
  source: DocsSource,
  client: 'drizzle' | 'kysely' | 'void',
  dialect: 'postgresql' | 'mysql' | 'sqlite' | null,
  settings: DocsSettings,
) {
  return Effect.gen(function* () {
    // Without a datasource, a Void project is on the D1 Void makes by default.
    const provider = source.provider ?? (client === 'void' ? 'sqlite' : 'postgresql')
    const parsed = parsePrismaProvider(provider)
    if (!parsed.ok) {
      return yield* new GeneratorConfigError({
        message: `client "${client}" for Hekireki-Docs does not take ${provider}. Supported providers are postgresql, cockroachdb, mysql, and sqlite.`,
      })
    }
    const { datamodel } = source.dmmf
    const blocks = prismaBlocks(source.text)
    const views = viewNames(blocks)
    const examples = {
      drizzle: () => drizzleQueries(datamodel, parsed.value, views),
      kysely: () => kyselyQueries(datamodel, parsed.value, views),
      void: () => voidQueries(datamodel, parsed.value, views, settings.relation, settings.external),
    }[client]()
    if (dialect === null) {
      return examples.map((example): BuiltQuery => ({ example, statements: null, error: null }))
    }
    // The library evaluates each query's own call, in a module imported from memory. A Void
    // project's queries are built over the tables `hekireki-drizzle` writes for the schema.
    const module =
      client === 'kysely'
        ? kyselySqlModule(dialect, examples, (specifier) => import.meta.resolve(specifier))
        : drizzleSqlModule(
            drizzleSchema(datamodel, parsed.value, datamodel.indexes, views, blocks),
            parsed.value,
            examples,
            (specifier) => import.meta.resolve(specifier),
          )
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
