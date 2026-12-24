import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitRaw } from '../emit/index.js'
import { generateSingleFile } from '../generator/sqlalchemy.js'
import { partialIndexWhere } from '../utils/prisma/partial-index.js'
import { activeProvider } from '../utils/prisma/provider.js'
import { prismaBlocks, relationMaps, viewNames } from '../utils/prisma/schema-text.js'
import { outputFile, requireOutput } from './output.js'

export function sqlalchemy(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-SQLAlchemy')
    const resolved = outputFile(output, 'models.py')
    const enums = options.dmmf.datamodel.enums
    const indexes = options.dmmf.datamodel.indexes
    const blocks = prismaBlocks(options.datamodel)
    const provider = activeProvider(options)
    const code = generateSingleFile(
      options.dmmf.datamodel.models,
      enums,
      indexes,
      provider,
      viewNames(blocks),
      partialIndexWhere(blocks, provider),
      relationMaps(blocks),
    )
    return yield* emitRaw(code, resolved.dir, resolved.file)
  })
}
