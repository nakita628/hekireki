import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { loadSnapshot } from '../usecases/index.js'
import { createStudioState } from './state.js'
import { watchMigrations, watchSchema } from './watch.js'

const dirs: string[] = []

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-studio-'))
  dirs.push(dir)
  const schemaPath = path.join(dir, 'schema.prisma')
  writeFileSync(schemaPath, 'model User {\n  id Int @id\n}\n')
  return { dir, schemaPath, state: createStudioState({ schemaPath }) }
}

function until(predicate: () => boolean, attempts = 100): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    if (predicate()) return true
    if (attempts === 0) return false
    yield* Effect.sleep('30 millis')
    return yield* until(predicate, attempts - 1)
  })
}

describe('watchSchema', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reloads after a burst of .prisma writes and stops with the scope', async () => {
    const { dir, schemaPath, state } = setup()
    const reload = () => loadSnapshot({ state })
    const changedSince = (before: string) => () => state.snapshot().updatedAt !== before
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* loadSnapshot({ state })
          const before = state.snapshot().updatedAt
          yield* watchSchema({
            onChange: reload,
            dir,
            recursive: false,
            debounceMs: 50,
          })
          yield* Effect.sleep('100 millis')
          writeFileSync(schemaPath, 'model User {\n  id Int @id\n  name String\n}\n')
          writeFileSync(path.join(dir, 'README.md'), 'ignored')
          const reloaded = yield* until(changedSince(before))
          return { reloaded, fields: state.snapshot().schema?.models[0]?.fields.length }
        }),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(result).toStrictEqual({ reloaded: true, fields: 2 })
    const after = state.snapshot().updatedAt
    writeFileSync(schemaPath, 'model User {\n  id Int @id\n}\n')
    await Effect.runPromise(Effect.sleep('200 millis'))
    expect(state.snapshot().updatedAt).toBe(after)
  })
  // A schema directory is read down through its subdirectories, so a change there is one too.
  it('reloads after a .prisma write in a subdirectory of a schema directory', async () => {
    const { dir } = setup()
    mkdirSync(path.join(dir, 'models'))
    const changes = { count: 0 }
    const count = () =>
      Effect.sync(() => {
        changes.count += 1
      })
    const changed = () => changes.count > 0
    const reloaded = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* watchSchema({
            onChange: count,
            dir,
            recursive: true,
            debounceMs: 50,
          })
          yield* Effect.sleep('100 millis')
          writeFileSync(path.join(dir, 'models', 'post.prisma'), 'model Post {\n  id Int @id\n}\n')
          return yield* until(changed)
        }),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(reloaded).toBe(true)
  })
})

describe('watchMigrations', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('notes a migration added, one edited and the directory made, and nothing while nothing changes', async () => {
    const { dir, state } = setup()
    // Not there yet: the first migration makes it.
    const migrations = path.join(dir, 'migrations')
    const movedFrom = (from: string) => () => state.migrationsUpdatedAt() !== from
    const seen = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const start = state.migrationsUpdatedAt()
          yield* watchMigrations({
            onChange: state.touchMigrations,
            dir: migrations,
            intervalMs: 30,
          })
          yield* Effect.sleep('120 millis')
          const quiet = state.migrationsUpdatedAt() === start

          mkdirSync(path.join(migrations, '20260101000000_init'), { recursive: true })
          writeFileSync(
            path.join(migrations, '20260101000000_init', 'migration.sql'),
            'CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY);\n',
          )
          const added = yield* until(movedFrom(start))
          const afterAdd = state.migrationsUpdatedAt()

          // Written again with more in it: an edit.
          yield* Effect.sleep('20 millis')
          writeFileSync(
            path.join(migrations, '20260101000000_init', 'migration.sql'),
            'CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT);\n',
          )
          const edited = yield* until(movedFrom(afterAdd))
          return { quiet, added, edited }
        }),
      ).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(seen).toStrictEqual({ quiet: true, added: true, edited: true })
  })
})
