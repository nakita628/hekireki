import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emit } from '../emit/index.js'
import { fmt } from '../format/index.js'
import { parsePrismaProvider } from '../generator/drizzle.js'
import { externalProblem, voidSchema } from '../generator/void.js'
import type { ExternalTables } from '../helper/drizzle.js'
import { getBool, getString } from '../prisma/config.js'
import { prismaBlocks, viewNames } from '../prisma/schema-text.js'
import { parseSchema, schemaText } from '../schema/index.js'
import { GeneratorConfigError } from './errors.js'
import { outputFile, requireOutput } from './output.js'
import { schemaFiles } from './schema-source.js'

const PROVIDERS = 'sqlite (D1), postgresql, cockroachdb, and mysql'

/** The provider Hekireki-Void writes for; SQLite, Void's default database, when none is named. */
function voidProvider(provider: string | null) {
  return Effect.gen(function* () {
    const named = provider ?? 'sqlite'
    const result = parsePrismaProvider(named === 'postgres' ? 'postgresql' : named)
    if (!result.ok) {
      return yield* new GeneratorConfigError({
        message: `Unsupported provider for Hekireki-Void: ${named}. Supported providers are ${PROVIDERS}.`,
      })
    }
    return result.value
  })
}

/** `external`, when it can be written as an import. */
function checkedExternal(external: ExternalTables | undefined) {
  return Effect.gen(function* () {
    const problem = external === undefined ? null : externalProblem(external)
    if (problem !== null) {
      return yield* new GeneratorConfigError({ message: `Hekireki-Void: ${problem}.` })
    }
    return external
  })
}

// The tables Better Auth makes, by the plugin that adds them: `getAuthTables` of better-auth
// 1.7.30 with each plugin of `better-auth/plugins` on, every option that adds a table included.
const AUTH_TABLE_NAMES = [
  // Better Auth itself, and its rate limit kept in the database.
  ['user', 'session', 'account', 'verification', 'rateLimit'],
  // organization, with its teams and dynamic access control.
  ['organization', 'member', 'invitation', 'team', 'teamMember', 'organizationRole'],
  // twoFactor, jwt, deviceAuthorization, siwe.
  ['twoFactor', 'jwks', 'deviceCode', 'walletAddress'],
].flat()

/**
 * The tables of Better Auth and of its plugins, which Void makes itself and exports from
 * `@auth-schema`, each under its name and `Table`: what Void writes into
 * `.void/better-auth-schema.ts` for an auth config that renames none of them.
 */
const AUTH_TABLES: ExternalTables = {
  module: '@auth-schema',
  tables: Object.fromEntries(AUTH_TABLE_NAMES.map((name) => [name, `${name}Table`])),
}

/**
 * The schema of a Void project (https://void.cloud), which reads it from `db/schema.ts`. A model
 * mapped to a table of Better Auth or of one of its plugins (`user`, `session`, `organization`,
 * ...) is not declared
 * but imported from `@auth-schema`, where Void exports the table it makes; `auth = false` declares
 * it like any other, for a project without Void's auth.
 */
export function voidCloud(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const output = yield* requireOutput(options, 'Hekireki-Void')
    const provider = yield* voidProvider(options.datasources[0]?.activeProvider ?? null)
    const config = options.generator.config
    // A model mapped to a table of Better Auth is Void's to declare, unless `auth = false` says
    // the project makes those tables itself.
    const external = getString(config['auth']) === 'false' ? undefined : AUTH_TABLES
    const resolved = outputFile(output, 'schema.ts')
    const blocks = prismaBlocks(options.datamodel)
    const code = voidSchema(
      options.dmmf.datamodel,
      provider,
      options.dmmf.datamodel.indexes,
      viewNames(blocks),
      blocks,
      getBool(config['relation']),
      external,
    )
    return yield* emit(code, resolved.dir, resolved.file)
  })
}

/** What `voidSchema` of `hekireki/void` takes. */
export type VoidSchemaOptions = {
  /**
   * The Prisma schema: the path of its file or of a directory of `.prisma` files, from the working
   * directory, or the schema's text.
   */
  readonly schema: string
  /** Whether to write each table's `relations`, which import drizzle-orm itself. */
  readonly relation?: boolean
  /** The tables another module declares, which the schema imports where it would declare them. */
  readonly external?: ExternalTables
}

/**
 * The `db/schema.ts` `hekireki-void` writes for a Prisma schema, formatted, for a caller that is
 * not `prisma generate`.
 */
export function voidSchemaCode(options: VoidSchemaOptions) {
  return Effect.gen(function* () {
    const external = yield* checkedExternal(options.external)
    const files = yield* schemaFiles(options.schema)
    const parsed = yield* parseSchema(files)
    const provider = yield* voidProvider(parsed.provider)
    const blocks = prismaBlocks(schemaText(files))
    return yield* fmt(
      voidSchema(
        parsed.dmmf.datamodel,
        provider,
        parsed.dmmf.datamodel.indexes,
        viewNames(blocks),
        blocks,
        options.relation ?? false,
        external,
      ),
    )
  })
}
