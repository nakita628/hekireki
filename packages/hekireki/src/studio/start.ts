import path from 'node:path'

import { serve } from '@hono/node-server'
import type { ServerType } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Effect } from 'effect'
import { Hono } from 'hono'

import { exists } from '../file/index.js'
import { STUDIO_HOSTNAME } from './api/constants/index.js'
import { MissingAssetsError, ServerListenError } from './api/errors/index.js'
import { openStudioApp } from './index.js'

/** Listens on loopback until the scope closes; a port already in use fails with ServerListenError. */
function listen(input: {
  readonly fetch: (request: Request) => Response | Promise<Response>
  readonly port: number
}) {
  return Effect.acquireRelease(
    Effect.callback<ServerType, ServerListenError>((resume) => {
      // Loopback only: the API serves the raw schema and runs SQL without authentication.
      const server = serve({ fetch: input.fetch, port: input.port, hostname: STUDIO_HOSTNAME })
      server.once('listening', () => {
        resume(Effect.succeed(server))
      })
      server.once('error', (error: NodeJS.ErrnoException) => {
        resume(
          Effect.fail(
            new ServerListenError({
              port: input.port,
              code: error.code ?? null,
              message: error.message,
            }),
          ),
        )
      })
    }),
    (server) =>
      Effect.sync(() => {
        server.close()
      }),
  )
}

/**
 * Listens, then opens the schema and what Studio serves beside it, with the built client under
 * /static; everything is released with the scope.
 */
export function startStudioServer(options: {
  readonly schemaPath: string
  readonly port: number
  readonly staticDir: string
  readonly databaseUrl: string | null
}) {
  return Effect.gen(function* () {
    // The port is taken before anything heavy is loaded, so a port in use is said at once rather
    // than after the schema, the language server and the database; a request that arrives in
    // between waits for the app.
    const app = Promise.withResolvers<Hono>()
    const server = yield* listen({
      fetch: (request) => app.promise.then((ready) => ready.fetch(request)),
      port: options.port,
    })
    if (!(yield* exists(path.join(options.staticDir, 'static/main.js')))) {
      return yield* new MissingAssetsError({
        message: `Hekireki Studio assets were not found in ${options.staticDir}.\n   Reinstall hekireki, or run "pnpm build" when working from the repository.`,
      })
    }
    const opened = yield* openStudioApp(options)
    app.resolve(
      new Hono()
        .get(
          '/static/*',
          serveStatic({
            root: options.staticDir,
            // The page links the script and the stylesheet by names that stay the same from one
            // version to the next, so a browser asks again rather than run the last version's.
            onFound: (_path, c) => {
              c.header('Cache-Control', 'no-cache')
            },
          }),
          (c) => c.notFound(),
        )
        .route('/', opened.app),
    )
    return { snapshot: opened.snapshot, database: opened.database, server }
  })
}
