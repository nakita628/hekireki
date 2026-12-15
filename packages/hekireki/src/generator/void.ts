import type { DMMF } from '@prisma/generator-helper'

import {
  createImports,
  generateImports,
  makeColumnHelpers,
  makeEnumDeclarations,
  makeM2MJoinTables,
  makeTable,
  makeTableRelations,
  resolveDbProvider,
  resolveExportNames,
} from '../helper/drizzle.js'
import { partialIndexWhere } from '../prisma/partial-index.js'
import { relationMaps } from '../prisma/schema-text.js'
import type { PrismaBlock } from '../prisma/schema-text.js'

/**
 * The `db/schema.ts` of a Void project: the datamodel's enums and tables, written with the
 * drizzle-orm 0.45 Void hands out as `void/schema-d1` (SQLite, Void's D1), `void/schema-pg` and
 * `void/schema-mysql`, and `sql` from `void/db`. A model named in `views` is a Prisma `view`,
 * written as the dialect's view marked `.existing()`.
 *
 * @param blocks - The blocks of the Prisma schema as written, which carry the `where` of each
 *   partial index and the `map:` name of each foreign key (DMMF drops both).
 * @param relation - Whether to write each table's `relations`, which `db.query` reads `with`
 *   from. They import drizzle-orm itself, which a Void project does not otherwise depend on.
 */
export function voidSchema(
  datamodel: DMMF.Datamodel,
  provider: 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite',
  indexes: readonly DMMF.Index[],
  views: ReadonlySet<string> = new Set(),
  blocks: readonly PrismaBlock[] = [],
  relation = false,
) {
  const db = resolveDbProvider(provider)
  const imports = createImports('void')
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
  const relationLines = relation ? makeTableRelations(datamodel.models, imports, views) : []
  const columnHelpers = makeColumnHelpers(imports, db)

  return [
    generateImports(imports, db),
    ...columnHelpers,
    ...enumLines,
    ...tableLines,
    ...relationLines,
  ].join('\n\n')
}
