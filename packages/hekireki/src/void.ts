import { voidSchemaCode } from './core/void.js'
import type { VoidSchemaOptions } from './core/void.js'
import { runWithFiles } from './file/run.js'

export type { VoidSchemaOptions } from './core/void.js'
export type { ExternalTables } from './helper/drizzle.js'

/**
 * The `db/schema.ts` of a Void project (https://void.cloud) for a Prisma schema: what
 * `hekireki-void` writes on `prisma generate`, as text.
 *
 * @example
 * ```ts
 * const code = await voidSchema({
 *   schema: 'prisma/schema.prisma',
 *   relation: true,
 *   external: { module: '@auth-schema', tables: { user: 'userTable' } },
 * })
 * ```
 */
export function voidSchema(options: VoidSchemaOptions): Promise<string> {
  return runWithFiles(voidSchemaCode(options))
}
