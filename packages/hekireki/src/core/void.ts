import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emit } from '../emit/index.js'
import { parsePrismaProvider } from '../generator/drizzle.js'
import { voidSchema } from '../generator/void.js'
import { getBool } from '../prisma/config.js'
import { prismaBlocks, viewNames } from '../prisma/schema-text.js'
import { GeneratorConfigError } from './errors.js'
import { outputFile, requireOutput } from './output.js'

/** The schema of a Void project (https://void.cloud), which reads it from `db/schema.ts`. */
export function voidCloud(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-Void')
    const provider = options.datasources[0]?.activeProvider ?? 'sqlite'
    const providerResult = parsePrismaProvider(provider)
    if (!providerResult.ok) {
      return yield* new GeneratorConfigError({
        message: `Unsupported provider for Hekireki-Void: ${provider}. Supported providers are sqlite (D1), postgresql, cockroachdb, and mysql.`,
      })
    }
    const resolved = outputFile(output, 'schema.ts')
    const blocks = prismaBlocks(options.datamodel)
    const code = voidSchema(
      options.dmmf.datamodel,
      providerResult.value,
      options.dmmf.datamodel.indexes,
      viewNames(blocks),
      blocks,
      getBool(options.generator.config['relation']),
    )
    return yield* emit(code, resolved.dir, resolved.file)
  })
}
