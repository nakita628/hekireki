import type { DMMF } from '@prisma/generator-helper'

import {
  createImports,
  generateImports,
  makeColumnHelpers,
  makeEnumDeclarations,
  makeM2MJoinTables,
  makeRelations,
  makeTable,
  resolveDbProvider,
  resolveExportNames,
} from '../helper/drizzle.js'
import { partialIndexWhere } from '../prisma/partial-index.js'
import { relationMaps } from '../prisma/schema-text.js'
import type { PrismaBlock } from '../prisma/schema-text.js'

/**
 * The drizzle schema of a datamodel: its enums, tables and relations. A model named in `views` is
 * a Prisma `view`, written as the dialect's view marked `.existing()`.
 *
 * @param blocks - The blocks of the Prisma schema as written, which carry the `where` of each
 *   partial index and the `map:` name of each foreign key (DMMF drops both).
 */
export function drizzleSchema(
  datamodel: DMMF.Datamodel,
  provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite',
  indexes: readonly DMMF.Index[],
  views: ReadonlySet<string> = new Set(),
  blocks: readonly PrismaBlock[] = [],
) {
  const db = resolveDbProvider(provider)
  const imports = createImports()
  resolveExportNames(imports, datamodel.models, datamodel.enums, db)
  const whereOf = partialIndexWhere(blocks, provider)
  const foreignKeyNames = relationMaps(blocks)

  const enumLines = makeEnumDeclarations(datamodel.models, datamodel.enums, db, imports)
  const tableLines = [
    ...datamodel.models.map((model) =>
      makeTable(
        model,
        datamodel.models,
        db,
        imports,
        datamodel.enums,
        indexes,
        views,
        whereOf,
        foreignKeyNames,
      ),
    ),
    ...makeM2MJoinTables(datamodel.models, db, imports),
  ]
  const relationsLines = makeRelations(datamodel.models, imports)

  const enumLinesWithGap = enumLines.flatMap((line, i) =>
    i < enumLines.length - 1 ? [line, ''] : [line],
  )
  const tableLinesWithGap = tableLines.flatMap((line, i) =>
    i < tableLines.length - 1 ? [line, ''] : [line],
  )

  const columnHelpers = makeColumnHelpers(imports, db)

  return [
    generateImports(imports, db),
    '',
    ...columnHelpers.flatMap((helper) => [helper, '']),
    ...(enumLinesWithGap.length > 0 ? [...enumLinesWithGap, ''] : []),
    ...tableLinesWithGap,
    ...(relationsLines.length > 0 ? ['', ...relationsLines] : []),
  ].join('\n')
}

export function parsePrismaProvider(raw: string) {
  if (raw === 'postgresql' || raw === 'cockroachdb' || raw === 'mysql' || raw === 'sqlite') {
    return { ok: true, value: raw } as const
  }
  return { ok: false, error: `Unsupported provider: ${raw}` } as const
}
