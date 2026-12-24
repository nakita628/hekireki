import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emit } from '../emit/index.js'
import { drizzleSchema } from '../generator/drizzle.js'
import { activeProvider, isSqlProvider } from '../utils/prisma/provider.js'
import { prismaBlocks, viewNames } from '../utils/prisma/schema-text.js'
import { GeneratorConfigError } from './errors.js'
import { outputFile, requireOutput } from './output.js'

export function drizzle(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-Drizzle')
    const provider = activeProvider(options) ?? 'postgresql'
    if (!isSqlProvider(provider)) {
      return yield* new GeneratorConfigError({
        message: `Unsupported provider for Hekireki-Drizzle: ${provider}. Supported providers are postgresql, cockroachdb, mysql, and sqlite.`,
      })
    }
    const resolved = outputFile(output, 'schema.ts')
    const blocks = prismaBlocks(options.datamodel)
    const code = drizzleSchema(
      options.dmmf.datamodel,
      provider,
      options.dmmf.datamodel.indexes,
      viewNames(blocks),
      blocks,
    )
    return yield* emit(code, resolved.dir, resolved.file)
  })
}
