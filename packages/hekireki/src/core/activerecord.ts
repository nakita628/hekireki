import path from 'node:path'

import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitMany, emitRaw } from '../emit/index.js'
import {
  activeRecordModelFiles,
  applicationRecordFile,
  prismaDateTimeFiles,
} from '../generator/activerecord.js'
import { activeRecordLocaleFiles, activeRecordProblems } from '../helper/activerecord.js'
import { getString } from '../utils/prisma/config.js'
import { activeProvider } from '../utils/prisma/provider.js'
import { GeneratorConfigError, refuseProblems } from './errors.js'
import { requireOutput } from './output.js'

export function activerecord(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-ActiveRecord')
    yield* refuseProblems(
      'Hekireki-ActiveRecord cannot read this schema',
      activeRecordProblems(options.dmmf.datamodel.models),
    )
    const enums = options.dmmf.datamodel.enums
    const provider = activeProvider(options)
    const files = [
      ...prismaDateTimeFiles(options.dmmf.datamodel.models, provider),
      ...activeRecordModelFiles(options.dmmf.datamodel.models, enums, provider),
    ]
    // Written into app/models itself, so the directory can be generated whole;
    // anywhere else (a subdirectory Zeitwerk reads as a namespace) it would
    // define ApplicationRecord under the wrong constant.
    const withBase =
      path.basename(output) === 'models' ? [applicationRecordFile(), ...files] : files
    // Translated `@ar.` messages and names go to config/locales as
    // models/<model>/<locale>.yml, the layout the Rails i18n guide gives for
    // keeping model names apart from the views' text: `locales` names the
    // directory, and from app/models it is the application's own. Rails
    // reads config/locales down through its subdirectories.
    const localeFiles = activeRecordLocaleFiles(options.dmmf.datamodel.models)
    if (localeFiles.length > 0) {
      const localesDir = yield* localesDirectory(
        output,
        getString(options.generator.config['locales']),
      )
      yield* Effect.forEach(
        localeFiles,
        (f) => {
          const file = path.join(localesDir, f.fileName)
          return emitRaw(f.code, path.dirname(file), file)
        },
        { discard: true, concurrency: 1 },
      )
    }
    return yield* emitMany(withBase, output)
  })
}

// Where the locale files go: the `locales` option relative to output, or config/locales when
// output is app/models.
function localesDirectory(output: string, locales: string | undefined) {
  return Effect.gen(function* () {
    if (locales !== undefined && locales !== '') return path.resolve(output, locales)
    if (path.basename(output) === 'models') {
      return path.resolve(output, '..', '..', 'config', 'locales')
    }
    return yield* new GeneratorConfigError({
      message:
        'locales is required for Hekireki-ActiveRecord when a `@ar.` message names a locale: the directory config/locales is written to, relative to output.',
    })
  })
}
