import { layer as nodeFileSystemLayer } from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'
import type { FileSystem } from 'effect'

/**
 * An effect that reads or writes files, run on Node's file system as a promise, for a caller that
 * knows nothing of Effect: Prisma, or a program that imports hekireki. What it fails with comes out
 * as an `Error` of the same message.
 */
export function runWithFiles<A, E extends { readonly message: string }>(
  effect: Effect.Effect<A, E, FileSystem.FileSystem>,
) {
  return Effect.runPromise(
    effect.pipe(
      Effect.mapError((error) => new Error(error.message)),
      Effect.provide(nodeFileSystemLayer),
    ),
  )
}
