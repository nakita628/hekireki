import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emit } from '../emit/index.js'
import { fmt } from '../format/index.js'
import { parsePrismaProvider } from '../generator/drizzle.js'
import { voidSchema } from '../generator/void.js'
import type { ExternalTables } from '../helper/drizzle.js'
import { getBool, getString, getStrings } from '../prisma/config.js'
import { prismaBlocks, viewNames } from '../prisma/schema-text.js'
import { parseSchema, schemaText } from '../schema/index.js'
import { GeneratorConfigError } from './errors.js'
import { blockExternal, checkedExternal } from './external.js'
import { outputFile, requireOutput } from './output.js'
import { schemaFiles } from './schema-source.js'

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

/** The schema of a Void project (https://void.cloud), which reads it from `db/schema.ts`. */
export function voidCloud(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-Void')
    const provider = yield* voidProvider(options.datasources[0]?.activeProvider ?? null)
    const config = options.generator.config
    const external = yield* blockExternal(
      getString(config['externalModule']),
      getStrings(config['external']) ?? [],
      'Hekireki-Void',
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

/**
 * The `db/schema.ts` `hekireki-void` writes for a Prisma schema, formatted, for a caller that is
 * not `prisma generate`.
 */
export function voidSchemaCode(options: VoidSchemaOptions) {
  return Effect.gen(function* () {
    const external = yield* checkedExternal(options.external, 'Hekireki-Void')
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
