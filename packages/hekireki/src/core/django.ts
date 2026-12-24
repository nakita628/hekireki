import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitRaw } from '../emit/index.js'
import { djangoCode } from '../generator/django.js'
import { djangoProblems, findNameConflicts } from '../helper/django.js'
import { activeProvider } from '../utils/prisma/provider.js'
import { refuseProblems } from './errors.js'
import { outputFile, requireOutput } from './output.js'

export function django(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-Django')
    const resolved = outputFile(output, 'models.py')
    const enums = options.dmmf.datamodel.enums
    const indexes = options.dmmf.datamodel.indexes
    const provider = activeProvider(options)
    yield* refuseProblems('Hekireki-Django cannot represent this schema', [
      ...findNameConflicts(enums),
      ...djangoProblems(options.dmmf.datamodel.models, provider),
    ])
    const code = djangoCode(
      options.dmmf.datamodel.models,
      enums,
      indexes,
      provider,
      options.datamodel,
    )
    return yield* emitRaw(code, resolved.dir, resolved.file)
  })
}
