import { layer as nodeFileSystemLayer } from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'

import { schemaDocsFiles } from './core/docs.js'
import type { DocsFile, SchemaDocsOptions } from './core/docs.js'

export type { DocsFile, SchemaDocsOptions } from './core/docs.js'
export type { ExternalTables } from './helper/drizzle.js'

/**
 * The docs of a Prisma schema: the files `hekireki-docs` writes into its directory on
 * `prisma generate` (`README.md`, `er.svg`, `tables/<Model>.svg`), each with its path from that
 * directory, returned and not written.
 *
 * @example
 * ```ts
 * const files = await schemaDocs({
 *   schema: 'prisma/schema.prisma',
 *   client: 'void',
 *   relation: true,
 *   external: { module: '@auth-schema', tables: { user: 'userTable' } },
 * })
 * ```
 */
export function schemaDocs(options: SchemaDocsOptions): Promise<readonly DocsFile[]> {
  return Effect.runPromise(
    schemaDocsFiles(options).pipe(
      Effect.mapError((error) => new Error(error.message)),
      Effect.provide(nodeFileSystemLayer),
    ),
  )
}
