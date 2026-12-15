import path from 'node:path'

import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emit } from '../emit/index.js'
import { fmt } from '../format/index.js'
import { parsePrismaProvider } from '../generator/drizzle.js'
import { externalProblem, voidSchema } from '../generator/void.js'
import type { ExternalTables } from '../helper/drizzle.js'
import { getBool, getString, getStrings } from '../prisma/config.js'
import { prismaBlocks, viewNames } from '../prisma/schema-text.js'
import { SchemaFileError } from '../schema/errors.js'
import { parseSchema, readSchemaFiles, schemaText } from '../schema/index.js'
import type { SchemaFile } from '../schema/index.js'
import { GeneratorConfigError } from './errors.js'
import { outputFile, requireOutput } from './output.js'

const PROVIDERS = 'sqlite (D1), postgresql, cockroachdb, and mysql'

/** The provider Hekireki-Void writes for; SQLite, Void's default database, when none is named. */
function voidProvider(provider: string | null) {
  return Effect.gen(function* () {
    const named = provider ?? 'sqlite'
    const result = parsePrismaProvider(named === 'postgres' ? 'postgresql' : named)
    if (!result.ok) {
      return yield* new GeneratorConfigError({
        message: `Unsupported provider for Hekireki-Void: ${named}. Supported providers are ${PROVIDERS}.`,
      })
    }
    return result.value
  })
}

/** `external`, when it can be written as an import. */
function checkedExternal(external: ExternalTables | undefined) {
  return Effect.gen(function* () {
    const problem = external === undefined ? null : externalProblem(external)
    if (problem !== null) {
      return yield* new GeneratorConfigError({ message: `Hekireki-Void: ${problem}.` })
    }
    return external
  })
}

/**
 * The tables another module declares, as the generator block names them: `externalModule` is the
 * module, and each entry of `external` a table and its export, `"user:userTable"`.
 */
function blockExternal(module: string | undefined, entries: readonly string[]) {
  return Effect.gen(function* () {
    if (module === undefined && entries.length === 0) return undefined
    if (module === undefined) {
      return yield* new GeneratorConfigError({
        message:
          'Hekireki-Void: `external` needs `externalModule`, the module that exports the tables (externalModule = "@auth-schema").',
      })
    }
    const pairs = entries.map((entry) => {
      const colon = entry.lastIndexOf(':')
      return { entry, table: entry.slice(0, Math.max(colon, 0)), name: entry.slice(colon + 1) }
    })
    const malformed = pairs.find((pair) => pair.table === '' || pair.name === '')
    if (malformed !== undefined) {
      return yield* new GeneratorConfigError({
        message: `Hekireki-Void: an \`external\` entry is a table and its export, "user:userTable": ${malformed.entry}`,
      })
    }
    return yield* checkedExternal({
      module,
      tables: Object.fromEntries(pairs.map((pair) => [pair.table, pair.name])),
    })
  })
}

/** The schema of a Void project (https://void.cloud), which reads it from `db/schema.ts`. */
export function voidCloud(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-Void')
    const provider = yield* voidProvider(options.datasources[0]?.activeProvider ?? null)
    const config = options.generator.config
    const external = yield* blockExternal(
      getString(config['externalModule']),
      getStrings(config['external']) ?? [],
    )
    const resolved = outputFile(output, 'schema.ts')
    const blocks = prismaBlocks(options.datamodel)
    const code = voidSchema(
      options.dmmf.datamodel,
      provider,
      options.dmmf.datamodel.indexes,
      viewNames(blocks),
      blocks,
      getBool(config['relation']),
      external,
    )
    return yield* emit(code, resolved.dir, resolved.file)
  })
}

/** What `voidSchema` of `hekireki/void` takes. */
export type VoidSchemaOptions = {
  /**
   * The Prisma schema: the path of its file or of a directory of `.prisma` files, from the working
   * directory, or the schema's text.
   */
  readonly schema: string
  /** Whether to write each table's `relations`, which import drizzle-orm itself. */
  readonly relation?: boolean
  /** The tables another module declares, which the schema imports where it would declare them. */
  readonly external?: ExternalTables
}

// A schema's text has a block, and a line break; a path has neither. What a path fails with is
// said without the command line's hint, which names a flag the caller has none of.
function schemaFiles(schema: string) {
  return /[{\n]/u.test(schema)
    ? Effect.succeed<readonly SchemaFile[]>([{ path: 'schema.prisma', content: schema }])
    : readSchemaFiles(path.resolve(schema)).pipe(
        Effect.mapError(
          (error) => new SchemaFileError({ message: error.message.split('\n')[0] ?? '' }),
        ),
      )
}

/**
 * The `db/schema.ts` `hekireki-void` writes for a Prisma schema, formatted, for a caller that is
 * not `prisma generate`.
 */
export function voidSchemaCode(options: VoidSchemaOptions) {
  return Effect.gen(function* () {
    const external = yield* checkedExternal(options.external)
    const files = yield* schemaFiles(options.schema)
    const parsed = yield* parseSchema(files)
    const provider = yield* voidProvider(parsed.provider)
    const blocks = prismaBlocks(schemaText(files))
    return yield* fmt(
      voidSchema(
        parsed.dmmf.datamodel,
        provider,
        parsed.dmmf.datamodel.indexes,
        viewNames(blocks),
        blocks,
        options.relation ?? false,
        external,
      ),
    )
  })
}
