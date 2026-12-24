import type { DMMF } from '@prisma/generator-helper'

import {
  makeAtlasEnums,
  makeAtlasM2MJoinTables,
  makeAtlasSchemas,
  makeAtlasTable,
} from '../helper/atlas.js'
import type { SqlProvider } from '../utils/prisma/provider.js'
import { dialectOf } from '../utils/prisma/provider.js'

export function atlasSchema(
  datamodel: DMMF.Datamodel,
  provider: SqlProvider,
  config: { readonly schemaName?: string },
) {
  const dialect = dialectOf(provider)
  const defaultSchema = config.schemaName ?? (dialect === 'sqlite' ? 'main' : 'public')
  const models = datamodel.models
  const blocks = [
    ...makeAtlasEnums(datamodel.enums, dialect, defaultSchema),
    ...models.map((model) =>
      makeAtlasTable(model, models, datamodel.indexes, dialect, datamodel.enums, {
        schemaName: defaultSchema,
      }),
    ),
    ...makeAtlasM2MJoinTables(models, dialect, datamodel.enums, defaultSchema),
    ...makeAtlasSchemas(models, defaultSchema),
  ]
  return `${blocks.join('\n\n')}\n`
}
