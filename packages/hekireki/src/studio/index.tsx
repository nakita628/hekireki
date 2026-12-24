import { reactRenderer } from '@hono/react-renderer'
import { Effect } from 'effect'
import { Hono } from 'hono'

import api from './api/index.js'
import * as ClientService from './api/services/index.js'
import * as MigrateService from './api/services/index.js'
import type * as DatabaseService from './api/services/index.js'
import type * as StateService from './api/services/index.js'
import * as StudioService from './api/services/index.js'
import * as TypescriptService from './api/services/index.js'
import * as SchemaUseCase from './api/usecases/index.js'
import * as StudioUseCase from './api/usecases/index.js'

/** True in the published bundle: `pack.env` in vite.config.ts writes NODE_ENV into it. */
const BUILT = process.env['NODE_ENV'] === 'production'

/**
 * The API (under /api, see api/index.ts) and the page of the client beside it, over the given
 * instances. The client routes on the path (`/models/User`, `/docs`, ...), so every path that is
 * not an API route answers with the same page. The script and the stylesheet it links are not
 * served here: Vite serves their sources to `vp dev`, and start.ts the built ones. Without a
 * client or a type checker, the use cases get ones that say no database is connected.
 */
export function createStudioApp(input: {
  readonly state: ReturnType<typeof StateService.createStudioState>
  readonly db: ReturnType<typeof DatabaseService.disconnectedDatabase>
  readonly client?: ReturnType<typeof ClientService.createProjectClient>
  readonly typescript?: ReturnType<typeof TypescriptService.createTypeChecker>
  /** The directory Studio was started in; the process's when not given. */
  readonly cwd?: string
}) {
  const cwd = input.cwd ?? process.cwd()
  StudioService.configureStudio({
    cwd,
    migratePaths: MigrateService.createMigratePaths({ schemaPath: input.state.schemaPath, cwd }),
    state: input.state,
    db: input.db,
    client:
      input.client ??
      ClientService.createProjectClient({
        target: null,
        reason: 'No database is connected.',
        schemaDir: '.',
        cwd: '.',
      }),
    typescript:
      input.typescript ?? TypescriptService.createTypeChecker({ schemaDir: '.', cwd: '.' }),
  })
  return (
    new Hono()
      .route('/', api)
      // An API path no route answers is not a page of the client.
      .all('/api/*', (c) => c.notFound())
      .get(
        '*',
        reactRenderer(({ children }) => (
          <html lang="en">
            <head>
              <meta charSet="utf-8" />
              <meta content="width=device-width, initial-scale=1" name="viewport" />
              <title>Hekireki Studio</title>
              <link href={BUILT ? '/static/style.css' : '/styles.css'} rel="stylesheet" />
              <script src={BUILT ? '/static/main.js' : '/main.tsx'} type="module" />
            </head>
            <body>{children}</body>
          </html>
        )),
        (c) => c.render(<div id="root" />),
      )
  )
}

/**
 * Opens the schema and what Studio serves beside it (the database, the client, the type checker,
 * the watchers), all held by the surrounding scope, and the app over them.
 */
export function openStudioApp(input: {
  readonly schemaPath: string
  readonly databaseUrl: string | null
}) {
  return Effect.gen(function* () {
    // Read once, here at the edge: everything below is handed it.
    const cwd = process.cwd()
    // The config is imported while the schema is read and parsed: neither waits on the other.
    const [{ state, snapshot, schemaDir }, config] = yield* Effect.all(
      [
        SchemaUseCase.openSnapshot({ schemaPath: input.schemaPath }),
        StudioUseCase.readStudioConfig({ cwd }),
      ],
      { concurrency: 2 },
    )
    const { db, client, typescript } = yield* StudioUseCase.openStudio({
      state,
      snapshot,
      schemaDir,
      databaseUrl: input.databaseUrl,
      config,
      cwd,
    })
    const app = createStudioApp({ state, db, client, typescript, cwd })
    return { app, snapshot, database: db.status }
  })
}
