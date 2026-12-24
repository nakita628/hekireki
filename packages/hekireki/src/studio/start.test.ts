import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect, Exit } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { startStudioServer } from './start.js'

const dirs: string[] = []

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-studio-start-'))
  dirs.push(dir)
  const schemaPath = path.join(dir, 'schema.prisma')
  writeFileSync(schemaPath, 'model User {\n  id Int @id\n}\n')
  mkdirSync(path.join(dir, 'static'))
  writeFileSync(path.join(dir, 'static/main.js'), 'export {}\n')
  return { dir, schemaPath }
}

/** The status of a GET, and a whole answer as a browser caches it. */
function statusOf(url: string) {
  return Effect.promise(async () => {
    const response = await fetch(url)
    return response.status
  })
}

function answerOf(url: string) {
  return Effect.promise(async () => {
    const response = await fetch(url)
    return {
      status: response.status,
      cacheControl: response.headers.get('cache-control'),
      body: await response.text(),
    }
  })
}

/** Why a run that has to fail failed. */
function causeOf<A, E>(exit: Exit.Exit<A, E>) {
  if (!Exit.isFailure(exit)) throw new Error('expected the second server to fail')
  return exit.cause
}

function addressPort(server: { address: () => unknown }) {
  const address = server.address()
  return typeof address === 'object' && address !== null && 'port' in address
    ? Number(address.port)
    : 0
}

describe('startStudioServer', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('serves the API on loopback until the scope closes', async () => {
    const { dir, schemaPath } = setup()
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const started = yield* startStudioServer({
            schemaPath,
            port: 0,
            staticDir: dir,
            databaseUrl: null,
          })
          const port = addressPort(started.server)
          const schema = yield* statusOf(`http://127.0.0.1:${port}/api/schema`)
          const index = yield* statusOf(`http://127.0.0.1:${port}/`)
          return { port, schema, index, models: started.snapshot.schema?.models.length }
        }),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(result.schema).toBe(200)
    expect(result.index).toBe(200)
    expect(result.models).toBe(1)
    await expect(fetch(`http://127.0.0.1:${result.port}/api/schema`)).rejects.toThrow(
      'fetch failed',
    )
  })

  it('serves the page for /docs with no database to open', async () => {
    const { dir, schemaPath } = setup()
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const started = yield* startStudioServer({
            schemaPath,
            port: 0,
            staticDir: dir,
            databaseUrl: null,
          })
          const port = addressPort(started.server)
          const docs = yield* statusOf(`http://127.0.0.1:${port}/docs`)
          return { docs, database: started.database }
        }),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(result.docs).toBe(200)
    expect(result.database.connected).toBe(false)
  })

  it('serves the built client under /static, to be asked for again on every visit', async () => {
    const { dir, schemaPath } = setup()
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const started = yield* startStudioServer({
            schemaPath,
            port: 0,
            staticDir: dir,
            databaseUrl: null,
          })
          const port = addressPort(started.server)
          const script = yield* answerOf(`http://127.0.0.1:${port}/static/main.js`)
          const missing = yield* answerOf(`http://127.0.0.1:${port}/static/nope.js`)
          return { script, missing }
        }),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(result).toStrictEqual({
      script: { status: 200, cacheControl: 'no-cache', body: 'export {}\n' },
      // Not the page: a script the build does not hold is missing, not HTML.
      missing: { status: 404, cacheControl: null, body: '404 Not Found' },
    })
  })

  it('explains how to restore missing studio assets', async () => {
    const { dir, schemaPath } = setup()
    rmSync(path.join(dir, 'static'), { recursive: true })
    const exit = await Effect.runPromise(
      Effect.scoped(
        Effect.exit(startStudioServer({ schemaPath, port: 0, staticDir: dir, databaseUrl: null })),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(String(exit)).toBe(
      `Failure(Cause([Fail(MissingAssetsError: Hekireki Studio assets were not found in ${dir}.\n   Reinstall hekireki, or run "pnpm build" when working from the repository.)]))`,
    )
  })

  it('fails with ServerListenError when the port is taken', async () => {
    const { dir, schemaPath } = setup()
    const { exit, port } = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const first = yield* startStudioServer({
            schemaPath,
            port: 0,
            staticDir: dir,
            databaseUrl: null,
          })
          const taken = addressPort(first.server)
          const second = yield* Effect.exit(
            startStudioServer({
              schemaPath,
              port: taken,
              staticDir: dir,
              databaseUrl: null,
            }),
          )
          return { exit: second, port: taken }
        }),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(String(causeOf(exit))).toBe(
      `Cause([Fail(ServerListenError: listen EADDRINUSE: address already in use 127.0.0.1:${port})])`,
    )
  })

  it('fails with SchemaLoadError for a missing schema', async () => {
    const { dir } = setup()
    const missing = path.join(dir, 'nope.prisma')
    const exit = await Effect.runPromise(
      Effect.scoped(
        Effect.exit(
          startStudioServer({
            schemaPath: missing,
            port: 0,
            staticDir: dir,
            databaseUrl: null,
          }),
        ),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(String(exit)).toBe(
      `Failure(Cause([Fail(SchemaLoadError: Schema not found: ${missing}\n   NotFound: FileSystem.stat (${missing}))]))`,
    )
  })
})
