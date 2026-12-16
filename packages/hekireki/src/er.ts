import { layer as nodeFileSystemLayer } from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'

import { erDiagramContent } from './core/er.js'
import type { ErDiagramOptions } from './core/er.js'

export type { ErDiagramOptions } from './core/er.js'

/**
 * The ER diagram of a Prisma schema: what `hekireki-er` writes on `prisma generate` into a file of
 * the format, returned and not written. Mermaid in Markdown (`md`), DBML (`dbml`) and an SVG
 * (`svg`) are text, a PNG (`png`) is bytes; `theme` and `wireStyle` are a drawing's.
 *
 * @example
 * ```ts
 * const mermaid = await erDiagram({ schema: 'prisma/schema.prisma', format: 'md' })
 * const png = await erDiagram({ schema: 'prisma/schema.prisma', format: 'png', theme: 'dark' })
 * ```
 */
export function erDiagram(
  options: ErDiagramOptions & { readonly format: 'png' },
): Promise<Uint8Array>
export function erDiagram(
  options: ErDiagramOptions & { readonly format: 'md' | 'dbml' | 'svg' },
): Promise<string>
export function erDiagram(options: ErDiagramOptions): Promise<string | Uint8Array>
export function erDiagram(options: ErDiagramOptions): Promise<string | Uint8Array> {
  return Effect.runPromise(
    erDiagramContent(options).pipe(
      Effect.mapError((error) => new Error(error.message)),
      Effect.provide(nodeFileSystemLayer),
    ),
  )
}
