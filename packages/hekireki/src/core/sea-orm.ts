import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitMany } from '../emit/index.js'
import { seaOrmFiles } from '../generator/sea-orm.js'
import { getString } from '../utils/prisma/config.js'
import { activeProvider } from '../utils/prisma/provider.js'
import { prismaBlocks, relationMaps, viewNames } from '../utils/prisma/schema-text.js'
import { GeneratorConfigError } from './errors.js'
import { requireOutput } from './output.js'

export function seaOrm(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-SeaORM')
    const renameAll = getString(options.generator.config['renameAll'])
    const serde = renameAll === undefined ? {} : { renameAll }
    const enums = options.dmmf.datamodel.enums
    const models = options.dmmf.datamodel.models
    // sqlx has no chrono type for TIMETZ and SeaORM no column type, so no entity could read it.
    const timetz = models.flatMap((m) =>
      m.fields.filter((f) => f.nativeType?.[0] === 'Timetz').map((f) => `${m.name}.${f.name}`),
    )
    if (timetz.length > 0) {
      return yield* new GeneratorConfigError({
        message: `@db.Timetz is not supported by Hekireki-SeaORM (sqlx cannot read TIMETZ into a Rust type): ${timetz.join(', ')}. Use @db.Time or @db.Timestamptz instead.`,
      })
    }
    const provider = activeProvider(options)
    const blocks = prismaBlocks(options.datamodel)
    const files = seaOrmFiles(
      models,
      enums,
      serde,
      provider,
      viewNames(blocks),
      relationMaps(blocks),
    )
    return yield* emitMany(files, output)
  })
}
