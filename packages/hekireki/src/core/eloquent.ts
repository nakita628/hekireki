import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitMany } from '../emit/index.js'
import { eloquentModelFiles } from '../generator/eloquent.js'
import { eloquentProblems } from '../helper/eloquent.js'
import { activeProvider } from '../utils/prisma/provider.js'
import { refuseProblems } from './errors.js'
import { requireOutput } from './output.js'

export function eloquent(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-Eloquent')
    const provider = activeProvider(options)
    const enums = options.dmmf.datamodel.enums
    yield* refuseProblems(
      'Hekireki-Eloquent cannot write this schema',
      eloquentProblems(options.dmmf.datamodel.models, enums, provider),
    )
    const namespace = options.generator.config['namespace'] ?? 'App\\Models'
    const files = eloquentModelFiles(
      options.dmmf.datamodel.models,
      namespace,
      enums,
      provider === undefined ? {} : { provider },
    )
    return yield* emitMany(files, output)
  })
}
