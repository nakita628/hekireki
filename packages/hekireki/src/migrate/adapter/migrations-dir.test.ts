import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { migrationsStamp, resolveMigrationsDir } from './migrations-dir.js'

const dirs: string[] = []

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-migrations-dir-'))
  dirs.push(dir)
  return dir
}

describe('resolveMigrationsDir', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('takes migrations.path relative to prisma.config.ts, and migrations beside the schema without one', async () => {
    const project = tmp()
    const schemaDir = path.join(project, 'prisma')
    mkdirSync(schemaDir)
    const resolve = () =>
      Effect.runPromise(
        resolveMigrationsDir({ cwd: project, schemaDir }).pipe(
          Effect.provide(NodeFileSystem.layer),
        ),
      )
    expect(await resolve()).toBe(path.join(schemaDir, 'migrations'))
    writeFileSync(
      path.join(project, 'prisma.config.ts'),
      "export default { schema: 'prisma/schema.prisma', migrations: { path: 'db/migrations' } }\n",
    )
    expect(await resolve()).toBe(path.join(project, 'db', 'migrations'))
  })

  // Prisma finds its config under other names too, and resolves the path from the file's own
  // directory: `.config/prisma.ts` reads `../db/migrations` as the project's db/migrations.
  it('reads migrations.path from a config under .config, from that directory', async () => {
    const project = tmp()
    const schemaDir = path.join(project, 'prisma')
    mkdirSync(schemaDir)
    mkdirSync(path.join(project, '.config'))
    writeFileSync(
      path.join(project, '.config', 'prisma.ts'),
      "export default { migrations: { path: '../db/migrations' } }\n",
    )
    expect(
      await Effect.runPromise(
        resolveMigrationsDir({ cwd: project, schemaDir }).pipe(
          Effect.provide(NodeFileSystem.layer),
        ),
      ),
    ).toBe(path.join(project, 'db', 'migrations'))
  })
})

describe('migrationsStamp', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('changes with a migration added or edited, and reads a directory that is not there as empty', async () => {
    const base = path.join(tmp(), 'migrations')
    const stamp = () =>
      Effect.runPromise(migrationsStamp(base).pipe(Effect.provide(NodeFileSystem.layer)))
    expect(await stamp()).toBe('migration_lock.toml=')
    const file = path.join(base, '20260101000000_init', 'migration.sql')
    mkdirSync(path.join(base, '20260101000000_init'), { recursive: true })
    writeFileSync(file, 'SELECT 1;\n')
    expect(await stamp()).toBe(
      `20260101000000_init=${Math.trunc(statSync(file).mtimeMs)}:10\nmigration_lock.toml=`,
    )
    writeFileSync(file, 'SELECT 1;\nSELECT 2;\n')
    const edited = `20260101000000_init=${Math.trunc(statSync(file).mtimeMs)}:20\nmigration_lock.toml=`
    expect(await stamp()).toBe(edited)
    // A directory that is not a migration's is no part of it.
    mkdirSync(path.join(base, 'notes'))
    expect(await stamp()).toBe(edited)
  })
})
