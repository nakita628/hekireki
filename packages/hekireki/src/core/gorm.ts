import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitRaw } from '../emit/index.js'
import { generateGormModels } from '../generator/gorm.js'
import { gormProblems } from '../helper/gorm.js'
import { getString } from '../utils/prisma/config.js'
import { partialIndexWhere } from '../utils/prisma/partial-index.js'
import { activeProvider } from '../utils/prisma/provider.js'
import { prismaBlocks, relationMaps, viewNames } from '../utils/prisma/schema-text.js'
import { refuseProblems } from './errors.js'
import { outputFile, requireOutput } from './output.js'

export function gorm(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-GORM')
    const blocks = prismaBlocks(options.datamodel)
    const provider = activeProvider(options)
    yield* refuseProblems(
      'Hekireki-GORM cannot write this schema',
      gormProblems(
        options.dmmf.datamodel.models,
        provider,
        options.dmmf.datamodel.indexes,
        partialIndexWhere(blocks, provider),
        viewNames(blocks),
      ),
    )
    const resolved = outputFile(output, 'models.go')
    const packageName = getString(options.generator.config['package']) ?? 'model'
    const enums = options.dmmf.datamodel.enums
    const indexes = options.dmmf.datamodel.indexes
    const code = generateGormModels(
      options.dmmf.datamodel.models,
      enums,
      indexes,
      packageName,
      provider,
      relationMaps(blocks),
      viewNames(blocks),
      blocks,
    )
    return yield* emitRaw(code, resolved.dir, resolved.file)
  })
}
