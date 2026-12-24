import type { DMMF } from '@prisma/generator-helper'

import {
  createImports,
  generateImports,
  makeColumnHelpers,
  makeEnumDeclarations,
  makeM2MJoinTables,
  makeTable,
  makeTableRelations,
  ownModels,
  resolveExportNames,
} from '../helper/drizzle.js'
import type { ExternalTables } from '../helper/drizzle.js'
import { partialIndexWhere } from '../utils/prisma/partial-index.js'
import type { SqlProvider } from '../utils/prisma/provider.js'
import { dialectOf } from '../utils/prisma/provider.js'
import { relationMaps } from '../utils/prisma/schema-text.js'
import type { PrismaBlock } from '../utils/prisma/schema-text.js'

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
 * @param external - The tables another module declares (Void's Better Auth tables, exported by
 *   `@auth-schema`). A model mapped to one is not written, nor an enum only such models use; a
 *   foreign key and a relation to it name the table imported from that module.
 */
export function voidSchema(
  datamodel: DMMF.Datamodel,
  provider: SqlProvider,
  indexes: readonly DMMF.Index[],
  views: ReadonlySet<string> = new Set(),
  blocks: readonly PrismaBlock[] = [],
  relation = false,
  external?: ExternalTables,
) {
  const db = dialectOf(provider)
  const imports = createImports('void', external)
  resolveExportNames(imports, datamodel.models, datamodel.enums, db)
  const models = ownModels(datamodel.models, imports)
  const whereOf = partialIndexWhere(blocks, provider)
  const foreignKeyNames = relationMaps(blocks)

  const enumLines = makeEnumDeclarations(models, datamodel.enums, db, imports)
  const tableLines = [
    ...models.map((model) =>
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

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u

/**
 * What keeps `external` from being written as an import, or null: the module has to be named, and
 * each table's export has to be an identifier.
 */
export function externalProblem(external: ExternalTables) {
  if (external.module === '') return 'the module of the external tables is empty'
  const invalid = Object.entries(external.tables).find(([, name]) => !IDENTIFIER.test(name))
  return invalid === undefined
    ? null
    : `the export of the external table ${invalid[0]} is not an identifier: ${invalid[1]}`
}
