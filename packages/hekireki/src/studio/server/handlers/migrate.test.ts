import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createStudioApp } from '../app.js'
import { connectDatabase, createStudioState } from '../services/index.js'
import type { disconnectedDatabase } from '../services/index.js'
import { loadSnapshot } from '../usecases/index.js'

const dirs: string[] = []
const states: ReturnType<typeof disconnectedDatabase>[] = []

async function cleanup() {
  vi.useRealTimers()
  await Effect.runPromise(Effect.all(states.splice(0).map((db) => db.close)))
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The schema the project is going to: `name` is the field the database does not have yet. */
const SCHEMA = `datasource db {
  provider = "sqlite"
}

model User {
  id    Int     @id @default(autoincrement())
  email String  @unique
  name  String?
}
`

/** The migration the project has already run: the table without `name`. */
const INIT_SQL = `-- CreateTable
CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "email" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
`

async function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-studio-migrate-'))
  dirs.push(dir)
  const schemaPath = path.join(dir, 'schema.prisma')
  writeFileSync(schemaPath, SCHEMA)
  mkdirSync(path.join(dir, 'migrations', '20260101000000_init'), { recursive: true })
  writeFileSync(path.join(dir, 'migrations', '20260101000000_init', 'migration.sql'), INIT_SQL)
  writeFileSync(path.join(dir, 'migrations', 'migration_lock.toml'), 'provider = "sqlite"\n')
  const state = createStudioState({ schemaPath })
  const snapshot = await Effect.runPromise(
    Effect.provide(loadSnapshot({ state }), NodeFileSystem.layer),
  )
  const db = await Effect.runPromise(
    Effect.provide(
      connectDatabase({
        explicitUrl: `file:${path.join(dir, 'dev.db')}`,
        configUrl: null,
        configError: null,
        schemaProvider: snapshot.schema?.provider ?? null,
        schemaText: null,
        cwd: dir,
        schemaDir: dir,
      }),
      NodeFileSystem.layer,
    ),
  )
  states.push(db)
  const app = createStudioApp({ state, staticDir: dir, db })
  const call = async (url: string, method: string, body?: unknown) => {
    const response = await app.request(
      url,
      body === undefined
        ? { method }
        : { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } },
    )
    const json: unknown = await response.json()
    return { status: response.status, json }
  }
  return { call, dir }
}

describe('migrate routes over sqlite', () => {
  afterEach(cleanup)

  it('reports the init migration as pending on a database that has never been migrated', async () => {
    const { call, dir } = await setup()
    const { status, json } = await call('/api/migrate', 'GET')
    expect(status).toBe(200)
    expect(json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: false,
      applied: [],
      pending: ['20260101000000_init'],
      failed: [],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })
  })

  it('deploys the pending migration, and then only the new field is left to migrate', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    const deployed = await call('/api/migrate/deploy', 'POST')
    expect(deployed.status).toBe(200)
    expect(deployed.json).toStrictEqual({ applied: ['20260101000000_init'] })

    const after = await call('/api/migrate', 'GET')
    expect(after.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 1,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
      ],
      pending: [],
      failed: [],
      edited: [],
      divergence: null,
      // The schema has `name`; the migration that has run does not.
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })

    const diff = await call('/api/migrate/diff', 'GET')
    expect(diff.status).toBe(200)
    expect(diff.json).toStrictEqual({
      sql: '-- AlterTable\nALTER TABLE "User" ADD COLUMN "name" TEXT;\n',
      drift: true,
    })
  })

  it('plans the migration as steps, runs them one at a time and records it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    await call('/api/migrate/deploy', 'POST')

    const planned = await call('/api/migrate/plan', 'POST', { name: 'profile' })
    expect(planned.status).toBe(200)
    expect(planned.json).toStrictEqual({
      name: '20260304050607_profile',
      steps: [
        {
          title: 'AlterTable',
          kind: 'migration',
          statements: ['ALTER TABLE "User" ADD COLUMN "name" TEXT'],
          changes: [{ kind: 'add-column', table: 'User', columns: ['name'], target: null }],
          destructive: false,
          rows: null,
          subject: null,
          fixKind: null,
        },
      ],
      checks: [
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.id',
          what: 'NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'id',
          choices: ['value', 'sql'],
          facts: { model: 'User', field: 'id', subject: 'User.id', what: 'NOT NULL', type: 'Int' },
          lost: null,
          suggestion: { choice: 'value', value: '0', reason: 'zero' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.email',
          what: 'NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'email',
          choices: ['value', 'sql'],
          facts: {
            model: 'User',
            field: 'email',
            subject: 'User.email',
            what: 'NOT NULL',
            type: 'String',
          },
          lost: null,
          suggestion: { choice: 'sql', value: `'email-' || "id"`, reason: 'from-key' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
        {
          kind: 'unique',
          modelName: 'User',
          subject: 'User.id',
          what: 'unique',
          hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
          field: 'id',
          choices: ['keep-first-delete', 'keep-last-delete', 'keep-first-null', 'keep-last-null'],
          facts: { model: 'User', field: 'id', subject: 'User.id', what: 'unique', fields: 'id' },
          lost: null,
          suggestion: { choice: 'keep-first-delete', value: null, reason: 'first-by-key' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
        {
          kind: 'unique',
          modelName: 'User',
          subject: 'User.email',
          what: 'unique',
          hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
          field: 'email',
          choices: ['keep-first-delete', 'keep-last-delete', 'keep-first-null', 'keep-last-null'],
          facts: {
            model: 'User',
            field: 'email',
            subject: 'User.email',
            what: 'unique',
            fields: 'email',
          },
          lost: null,
          suggestion: { choice: 'keep-first-delete', value: null, reason: 'first-by-key' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
      ],
      unfit: [],
      previews: [],
      notes: [
        'Each step is run on its own, and its statements in order. None of the three databases undoes a DDL statement already done, so a step that fails leaves what ran before it done.',
      ],
      errors: [],
    })
    const plan = planned.json as { steps: { statements: string[] }[] }

    const created = await call('/api/migrate/migrations', 'POST', {
      name: 'profile',
      sql: plan.steps
        .flatMap((step) => step.statements)
        .map((sql) => `${sql};`)
        .join('\n'),
    })
    expect(created).toStrictEqual({
      status: 200,
      json: {
        name: '20260304050607_profile',
        file: path.join(dir, 'migrations', '20260304050607_profile', 'migration.sql'),
      },
    })

    const applied = await call('/api/migrate/apply', 'POST', {
      statements: plan.steps.flatMap((step) => step.statements),
    })
    expect(applied.status).toBe(200)
    expect(applied.json).toStrictEqual({
      results: [{ sql: 'ALTER TABLE "User" ADD COLUMN "name" TEXT', affected: 1, error: null }],
      failedAt: null,
      ok: true,
    })

    const recorded = await call('/api/migrate/migrations/applied', 'POST', {
      name: '20260304050607_profile',
    })
    expect(recorded.status).toBe(200)
    expect(recorded.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 1,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
        {
          name: '20260304050607_profile',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 0,
          checksum: '84f1c12f987ffa0488dcfeaaea67f99479606eb32015a5d27cbacfe85fc918bf',
        },
      ],
      pending: [],
      failed: [],
      edited: [],
      divergence: null,
      // Every step ran, so nothing is left between the database and the schema.
      drift: false,
      baselineNeeded: false,
      missingFiles: [],
    })
    // The file is still shared: another process reads and writes it with Studio still running.
    const other = new DatabaseSync(path.join(dir, 'dev.db'), { timeout: 0 })
    try {
      expect(() => {
        other.exec('BEGIN IMMEDIATE; ROLLBACK')
      }).not.toThrow()
    } finally {
      other.close()
    }
  })

  it('stops a staged apply at the statement the database refuses', async () => {
    const { call } = await setup()
    await call('/api/migrate/deploy', 'POST')
    const applied = await call('/api/migrate/apply', 'POST', {
      statements: [
        'ALTER TABLE "User" ADD COLUMN "name" TEXT',
        'ALTER TABLE "Nope" ADD COLUMN "x" TEXT',
        'ALTER TABLE "User" ADD COLUMN "never" TEXT',
      ],
    })
    expect(applied.status).toBe(200)
    expect(applied.json).toStrictEqual({
      results: [
        { sql: 'ALTER TABLE "User" ADD COLUMN "name" TEXT', affected: 1, error: null },
        {
          sql: 'ALTER TABLE "Nope" ADD COLUMN "x" TEXT',
          affected: null,
          error: 'no such table: Nope',
        },
      ],
      failedAt: 1,
      ok: false,
    })
  })
})

describe('resolving a migration that failed', () => {
  afterEach(cleanup)

  it('records it as rolled back, and the history stops calling it failed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    await call('/api/migrate/deploy', 'POST')

    // A migration the database refuses half way: the table is made, then a statement it cannot run.
    const broken = '20260201000000_broken'
    mkdirSync(path.join(dir, 'migrations', broken), { recursive: true })
    writeFileSync(
      path.join(dir, 'migrations', broken, 'migration.sql'),
      'CREATE TABLE "Half" ("id" INTEGER NOT NULL PRIMARY KEY);\nALTER TABLE "Nope" ADD COLUMN "x" TEXT;\n',
    )

    const deployed = await call('/api/migrate/deploy', 'POST')
    expect(deployed).toStrictEqual({
      status: 503,
      json: {
        type: '/problems/service-unavailable',
        title: 'Service Unavailable',
        status: 503,
        detail: 'The underlying table for model `Nope` does not exist.',
        instance: '/api/migrate/deploy',
      },
    })

    const failed = await call('/api/migrate', 'GET')
    expect(failed.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 1,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
        {
          name: '20260201000000_broken',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: null,
          rolledBackAt: null,
          appliedStepsCount: 0,
          checksum: 'bccbd8a2161d05b2512a28cdcd189dff1df0723ee0ceea1586891cd9dd9b9211',
        },
      ],
      pending: [],
      failed: ['20260201000000_broken'],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })

    const resolved = await call('/api/migrate/migrations/rolled-back', 'POST', { name: broken })
    expect(resolved.status).toBe(200)
    // It stays in the history as what happened, with the moment it was rolled back on it.
    expect(resolved.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 1,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
        {
          name: '20260201000000_broken',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: null,
          rolledBackAt: '2026-03-04T05:06:07.089+00:00',
          appliedStepsCount: 0,
          checksum: 'bccbd8a2161d05b2512a28cdcd189dff1df0723ee0ceea1586891cd9dd9b9211',
        },
      ],
      pending: [],
      failed: [],
      edited: [],
      divergence: 'databaseIsBehind',
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })
  })
})

describe('what the fixes make of the rows', () => {
  afterEach(cleanup)

  it('carries a preview for every model a fix changes, and none without a decision', async () => {
    const { call } = await setup()
    await call('/api/migrate/deploy', 'POST')
    const planned = await call('/api/migrate/plan', 'POST', { name: 'profile' })
    expect(planned.status).toBe(200)
    // Nothing has been decided, so nothing is fixed and nothing is previewed; the
    // field is there either way, which is what the page reads.
    expect((planned.json as { previews: unknown[] }).previews).toStrictEqual([])
  })
})

describe('deciding on the page', () => {
  afterEach(cleanup)

  it('counts the check against the decision, and turns it into a step', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    await call('/api/migrate/deploy', 'POST')
    // The column is there and holds nothing, which is the shape a `not-null` check is about.
    await call('/api/db/sql', 'POST', { sql: 'ALTER TABLE "User" ADD COLUMN "name" TEXT' })
    await call('/api/db/sql', 'POST', {
      sql: `INSERT INTO "User" ("email") VALUES ('a@example.com'), ('b@example.com')`,
    })
    // `name` becomes required, and no row has one: without a decision the check blocks and the plan says so.
    writeFileSync(path.join(dir, 'schema.prisma'), SCHEMA.replace('name  String?', 'name  String '))
    await call('/api/schema/reload', 'POST', {})

    const blocked = await call('/api/migrate/plan', 'POST', { name: 'required' })
    expect(blocked.status).toBe(200)
    expect(blocked.json).toStrictEqual({
      name: '20260304050607_required',
      steps: [
        {
          title: 'RedefineTables',
          kind: 'migration',
          statements: [
            'PRAGMA defer_foreign_keys=ON',
            'PRAGMA foreign_keys=OFF',
            'CREATE TABLE "new_User" (\n    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,\n    "email" TEXT NOT NULL,\n    "name" TEXT NOT NULL\n)',
            'INSERT INTO "new_User" ("email", "id", "name") SELECT "email", "id", "name" FROM "User"',
            'DROP TABLE "User"',
            'ALTER TABLE "new_User" RENAME TO "User"',
            'CREATE UNIQUE INDEX "User_email_key" ON "User"("email")',
            'PRAGMA foreign_keys=ON',
            'PRAGMA defer_foreign_keys=OFF',
          ],
          changes: [
            { kind: 'rebuild-table', table: 'User', columns: [], target: null },
            { kind: 'unique', table: 'User', columns: ['email'], target: null },
          ],
          destructive: false,
          rows: null,
          subject: null,
          fixKind: null,
        },
      ],
      checks: [
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.id',
          what: 'NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'id',
          choices: ['value', 'sql'],
          facts: { model: 'User', field: 'id', subject: 'User.id', what: 'NOT NULL', type: 'Int' },
          lost: null,
          suggestion: { choice: 'value', value: '0', reason: 'zero' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.email',
          what: 'NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'email',
          choices: ['value', 'sql'],
          facts: {
            model: 'User',
            field: 'email',
            subject: 'User.email',
            what: 'NOT NULL',
            type: 'String',
          },
          lost: null,
          suggestion: { choice: 'sql', value: `'email-' || "id"`, reason: 'from-key' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.name',
          what: 'column becomes NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'name',
          choices: ['value', 'sql'],
          facts: {
            model: 'User',
            field: 'name',
            subject: 'User.name',
            what: 'column becomes NOT NULL',
            type: 'String',
          },
          lost: null,
          suggestion: { choice: 'value', value: '', reason: 'empty-string' },
          candidates: [],
          destinations: [],
          status: 'blocking',
          count: 2,
          error: null,
        },
        {
          kind: 'unique',
          modelName: 'User',
          subject: 'User.id',
          what: 'unique',
          hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
          field: 'id',
          choices: ['keep-first-delete', 'keep-last-delete', 'keep-first-null', 'keep-last-null'],
          facts: { model: 'User', field: 'id', subject: 'User.id', what: 'unique', fields: 'id' },
          lost: null,
          suggestion: { choice: 'keep-first-delete', value: null, reason: 'first-by-key' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
        {
          kind: 'unique',
          modelName: 'User',
          subject: 'User.email',
          what: 'unique',
          hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
          field: 'email',
          choices: ['keep-first-delete', 'keep-last-delete', 'keep-first-null', 'keep-last-null'],
          facts: {
            model: 'User',
            field: 'email',
            subject: 'User.email',
            what: 'unique',
            fields: 'email',
          },
          lost: null,
          suggestion: { choice: 'keep-first-delete', value: null, reason: 'first-by-key' },
          candidates: [],
          destinations: [],
          status: 'guaranteed',
          count: 0,
          error: null,
        },
      ],
      unfit: [],
      previews: [],
      notes: [
        'Each step is run on its own, and its statements in order. None of the three databases undoes a DDL statement already done, so a step that fails leaves what ran before it done.',
      ],
      errors: [
        'User.name: column becomes NOT NULL — 2 rows block the migration. Decide what becomes of them in the checks above.',
      ],
    })

    const decided = await call('/api/migrate/plan', 'POST', {
      name: 'required',
      decisions: [
        { kind: 'not-null', modelName: 'User', field: 'name', choice: 'value', value: 'unknown' },
      ],
    })
    expect(decided.status).toBe(200)
    // Nothing blocks any more, and the decision is a step with the rows it will change on it.
    expect(decided.json).toStrictEqual({
      name: '20260304050607_required',
      steps: [
        {
          title: 'User.name: NULLs set to "unknown"',
          kind: 'fix',
          statements: [`UPDATE "User" SET "name" = 'unknown' WHERE "name" IS NULL`],
          changes: [],
          destructive: false,
          rows: 2,
          subject: 'User.name',
          fixKind: 'nulls',
        },
        {
          title: 'RedefineTables',
          kind: 'migration',
          statements: [
            'PRAGMA defer_foreign_keys=ON',
            'PRAGMA foreign_keys=OFF',
            'CREATE TABLE "new_User" (\n    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,\n    "email" TEXT NOT NULL,\n    "name" TEXT NOT NULL\n)',
            'INSERT INTO "new_User" ("email", "id", "name") SELECT "email", "id", "name" FROM "User"',
            'DROP TABLE "User"',
            'ALTER TABLE "new_User" RENAME TO "User"',
            'CREATE UNIQUE INDEX "User_email_key" ON "User"("email")',
            'PRAGMA foreign_keys=ON',
            'PRAGMA defer_foreign_keys=OFF',
          ],
          changes: [
            { kind: 'rebuild-table', table: 'User', columns: [], target: null },
            { kind: 'unique', table: 'User', columns: ['email'], target: null },
          ],
          destructive: false,
          rows: null,
          subject: null,
          fixKind: null,
        },
      ],
      checks: [
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.id',
          what: 'NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'id',
          choices: ['value', 'sql'],
          facts: { model: 'User', field: 'id', subject: 'User.id', what: 'NOT NULL', type: 'Int' },
          lost: null,
          suggestion: { choice: 'value', value: '0', reason: 'zero' },
          candidates: [],
          destinations: [],
          status: 'passed',
          count: 0,
          error: null,
        },
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.email',
          what: 'NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'email',
          choices: ['value', 'sql'],
          facts: {
            model: 'User',
            field: 'email',
            subject: 'User.email',
            what: 'NOT NULL',
            type: 'String',
          },
          lost: null,
          suggestion: { choice: 'sql', value: `'email-' || "id"`, reason: 'from-key' },
          candidates: [],
          destinations: [],
          status: 'passed',
          count: 0,
          error: null,
        },
        {
          kind: 'not-null',
          modelName: 'User',
          subject: 'User.name',
          what: 'column becomes NOT NULL',
          hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          field: 'name',
          choices: ['value', 'sql'],
          facts: {
            model: 'User',
            field: 'name',
            subject: 'User.name',
            what: 'column becomes NOT NULL',
            type: 'String',
          },
          lost: null,
          suggestion: { choice: 'value', value: '', reason: 'empty-string' },
          candidates: [],
          destinations: [],
          status: 'passed',
          count: 0,
          error: null,
        },
        {
          kind: 'unique',
          modelName: 'User',
          subject: 'User.id',
          what: 'unique',
          hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
          field: 'id',
          choices: ['keep-first-delete', 'keep-last-delete', 'keep-first-null', 'keep-last-null'],
          facts: { model: 'User', field: 'id', subject: 'User.id', what: 'unique', fields: 'id' },
          lost: null,
          suggestion: { choice: 'keep-first-delete', value: null, reason: 'first-by-key' },
          candidates: [],
          destinations: [],
          status: 'passed',
          count: 0,
          error: null,
        },
        {
          kind: 'unique',
          modelName: 'User',
          subject: 'User.email',
          what: 'unique',
          hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
          field: 'email',
          choices: ['keep-first-delete', 'keep-last-delete', 'keep-first-null', 'keep-last-null'],
          facts: {
            model: 'User',
            field: 'email',
            subject: 'User.email',
            what: 'unique',
            fields: 'email',
          },
          lost: null,
          suggestion: { choice: 'keep-first-delete', value: null, reason: 'first-by-key' },
          candidates: [],
          destinations: [],
          status: 'passed',
          count: 0,
          error: null,
        },
      ],
      unfit: [],
      previews: [
        {
          modelName: 'User',
          sql: `WITH "hk_fix_0" AS (SELECT "id", "email", COALESCE("name", 'unknown') AS "name" FROM "User") SELECT * FROM "hk_fix_0" ORDER BY "id"`,
        },
      ],
      notes: [
        'Each step is run on its own, and its statements in order. None of the three databases undoes a DDL statement already done, so a step that fails leaves what ran before it done.',
        '1 of the steps change rows before the schema changes, as the decisions say to.',
      ],
      errors: [],
    })
  })
})

describe('keeping what was decided', () => {
  afterEach(cleanup)

  it('is read on the next plan, with nothing in the request', async () => {
    const { call, dir } = await setup()
    await call('/api/migrate/deploy', 'POST')
    await call('/api/db/sql', 'POST', { sql: 'ALTER TABLE "User" ADD COLUMN "name" TEXT' })
    await call('/api/db/sql', 'POST', {
      sql: `INSERT INTO "User" ("email") VALUES ('a@example.com'), ('b@example.com')`,
    })
    writeFileSync(path.join(dir, 'schema.prisma'), SCHEMA.replace('name  String?', 'name  String '))
    await call('/api/schema/reload', 'POST', {})

    // Nothing kept yet, and the page is told where they will be kept.
    expect(await call('/api/migrate/decisions', 'GET')).toStrictEqual({
      status: 200,
      json: { file: path.join(dir, '.hekireki', 'migrate.json'), decisions: [] },
    })

    const kept = await call('/api/migrate/decisions', 'PUT', {
      decisions: [
        { kind: 'not-null', modelName: 'User', field: 'name', choice: 'value', value: 'unknown' },
      ],
    })
    expect(kept).toStrictEqual({
      status: 200,
      json: {
        file: path.join(dir, '.hekireki', 'migrate.json'),
        decisions: [
          { kind: 'not-null', modelName: 'User', field: 'name', choice: 'value', value: 'unknown' },
        ],
      },
    })

    // The plan is made with them without being told: they are the setting now.
    const planned = await call('/api/migrate/plan', 'POST', { name: 'required' })
    expect(planned.status).toBe(200)
    const plan = planned.json as { errors: string[]; steps: unknown[] }
    expect(plan.errors).toStrictEqual([])
    expect(plan.steps).toStrictEqual([
      {
        title: 'User.name: NULLs set to "unknown"',
        kind: 'fix',
        statements: [`UPDATE "User" SET "name" = 'unknown' WHERE "name" IS NULL`],
        changes: [],
        destructive: false,
        rows: 2,
        subject: 'User.name',
        fixKind: 'nulls',
      },
      {
        title: 'RedefineTables',
        kind: 'migration',
        statements: [
          'PRAGMA defer_foreign_keys=ON',
          'PRAGMA foreign_keys=OFF',
          'CREATE TABLE "new_User" (\n    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,\n    "email" TEXT NOT NULL,\n    "name" TEXT NOT NULL\n)',
          'INSERT INTO "new_User" ("email", "id", "name") SELECT "email", "id", "name" FROM "User"',
          'DROP TABLE "User"',
          'ALTER TABLE "new_User" RENAME TO "User"',
          'CREATE UNIQUE INDEX "User_email_key" ON "User"("email")',
          'PRAGMA foreign_keys=ON',
          'PRAGMA defer_foreign_keys=OFF',
        ],
        changes: [
          { kind: 'rebuild-table', table: 'User', columns: [], target: null },
          { kind: 'unique', table: 'User', columns: ['email'], target: null },
        ],
        destructive: false,
        rows: null,
        subject: null,
        fixKind: null,
      },
    ])

    // Decisions in the request are tried in place of the kept ones: with none, the check blocks.
    const without = await call('/api/migrate/plan', 'POST', { name: 'required', decisions: [] })
    expect((without.json as { errors: string[] }).errors).toStrictEqual([
      'User.name: column becomes NOT NULL — 2 rows block the migration. Decide what becomes of them in the checks above.',
    ])

    // And they are still there to be read back, which is what the page opens on.
    expect(await call('/api/migrate/decisions', 'GET')).toStrictEqual({
      status: 200,
      json: {
        file: path.join(dir, '.hekireki', 'migrate.json'),
        decisions: [
          { kind: 'not-null', modelName: 'User', field: 'name', choice: 'value', value: 'unknown' },
        ],
      },
    })
  })

  it('keeps a decision whose choice needs no value, and reads it back', async () => {
    const { call, dir } = await setup()
    const kept = await call('/api/migrate/decisions', 'PUT', {
      decisions: [
        { kind: 'unique', modelName: 'User', field: 'email', choice: 'keep-first-delete' },
      ],
    })
    expect(kept.status).toBe(200)
    expect(await call('/api/migrate/decisions', 'GET')).toStrictEqual({
      status: 200,
      json: {
        file: path.join(dir, '.hekireki', 'migrate.json'),
        decisions: [
          { kind: 'unique', modelName: 'User', field: 'email', choice: 'keep-first-delete' },
        ],
      },
    })
  })

  it('forgets a decision that is left out of what is kept', async () => {
    const { call, dir } = await setup()
    await call('/api/migrate/decisions', 'PUT', {
      decisions: [
        { kind: 'not-null', modelName: 'User', field: 'name', choice: 'value', value: 'unknown' },
      ],
    })
    expect(await call('/api/migrate/decisions', 'PUT', { decisions: [] })).toStrictEqual({
      status: 200,
      json: { file: path.join(dir, '.hekireki', 'migrate.json'), decisions: [] },
    })
    expect(await call('/api/migrate/decisions', 'GET')).toStrictEqual({
      status: 200,
      json: { file: path.join(dir, '.hekireki', 'migrate.json'), decisions: [] },
    })
  })
})

describe('baselining a database that has tables and no history', () => {
  afterEach(cleanup)

  it('finds the migration the database matches, refuses the deploy Prisma refuses, and records it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    // The tables the init migration makes, made some other way: `db push`, or by hand.
    const made = await call('/api/db/sql', 'POST', { sql: INIT_SQL.replaceAll(/^--.*$/gmu, '') })
    expect(made.status).toBe(200)
    await call('/api/db/sql', 'POST', {
      sql: 'CREATE UNIQUE INDEX "User_email_key" ON "User"("email")',
    })

    const before = await call('/api/migrate', 'GET')
    expect(before.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: false,
      applied: [],
      pending: ['20260101000000_init'],
      failed: [],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: true,
      missingFiles: [],
    })
    // What `prisma migrate deploy` says of it, reaching the page in its own words.
    expect(await call('/api/migrate/deploy', 'POST')).toStrictEqual({
      status: 503,
      json: {
        type: '/problems/service-unavailable',
        title: 'Service Unavailable',
        status: 503,
        detail:
          'The database schema is not empty. Read more about how to baseline an existing production database: https://pris.ly/d/migrate-baseline',
        instance: '/api/migrate/deploy',
      },
    })

    const candidates = await call('/api/migrate/baseline', 'GET')
    expect(candidates.status).toBe(200)
    expect(candidates.json).toStrictEqual({
      candidates: [{ name: '20260101000000_init', matches: true, difference: '' }],
    })

    const baselined = await call('/api/migrate/baseline', 'POST', { name: '20260101000000_init' })
    expect(baselined.status).toBe(200)
    expect(baselined.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 0,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
      ],
      pending: [],
      failed: [],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })
  })

  it('checks a migrations directory with no lock file, as one made by hand has', async () => {
    const { call, dir } = await setup()
    rmSync(path.join(dir, 'migrations', 'migration_lock.toml'))
    await call('/api/db/sql', 'POST', { sql: INIT_SQL.replaceAll(/^--.*$/gmu, '') })
    const candidates = await call('/api/migrate/baseline', 'GET')
    expect(candidates.status).toBe(200)
    expect(candidates.json).toStrictEqual({
      candidates: [{ name: '20260101000000_init', matches: true, difference: '' }],
    })
  })

  it('refuses to record migrations the database does not match, and says what differs', async () => {
    const { call, dir } = await setup()
    await call('/api/db/sql', 'POST', {
      sql: 'CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "email" TEXT NOT NULL, "nickname" TEXT)',
    })

    const candidates = await call('/api/migrate/baseline', 'GET')
    expect(candidates.json).toStrictEqual({
      candidates: [
        {
          name: '20260101000000_init',
          matches: false,
          difference:
            '-- DropIndex\nDROP INDEX "User_email_key";\n\n-- AlterTable\nALTER TABLE "User" ADD COLUMN "nickname" TEXT;\n',
        },
      ],
    })

    expect(
      await call('/api/migrate/baseline', 'POST', { name: '20260101000000_init' }),
    ).toStrictEqual({
      status: 422,
      json: {
        type: '/problems/validation-failed',
        title: 'Validation Failed',
        status: 422,
        detail: 'The database could not be baselined.',
        instance: '/api/migrate/baseline',
        errors: [
          {
            field: 'name',
            message:
              'The database is not what the migrations up to 20260101000000_init make: recorded as applied, the migrations after it would fail. What the database has that they do not:\n-- DropIndex\nDROP INDEX "User_email_key";\n\n-- AlterTable\nALTER TABLE "User" ADD COLUMN "nickname" TEXT;\n',
          },
        ],
      },
    })
    const after = await call('/api/migrate', 'GET')
    expect(after.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: false,
      applied: [],
      pending: ['20260101000000_init'],
      failed: [],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: true,
      missingFiles: [],
    })
  })
})

describe('recording a migration run a step at a time', () => {
  afterEach(cleanup)

  it('records it on a database that has never been migrated, making _prisma_migrations as Prisma would', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    // The steps of the init migration, run on a database with no history at all.
    const applied = await call('/api/migrate/apply', 'POST', {
      statements: [
        'CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "email" TEXT NOT NULL)',
        'CREATE UNIQUE INDEX "User_email_key" ON "User"("email")',
      ],
    })
    expect(applied.json).toStrictEqual({
      results: [
        {
          sql: 'CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "email" TEXT NOT NULL)',
          affected: 0,
          error: null,
        },
        {
          sql: 'CREATE UNIQUE INDEX "User_email_key" ON "User"("email")',
          affected: 0,
          error: null,
        },
      ],
      failedAt: null,
      ok: true,
    })

    const recorded = await call('/api/migrate/migrations/applied', 'POST', {
      name: '20260101000000_init',
    })
    expect(recorded.status).toBe(200)
    expect(recorded.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 0,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
      ],
      pending: [],
      failed: [],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })
  })
})

describe('a kept decision the schema no longer has a field for', () => {
  afterEach(cleanup)

  it('is set aside with why, and the plan is made without it', async () => {
    const { call } = await setup()
    await call('/api/migrate/deploy', 'POST')
    await call('/api/migrate/decisions', 'PUT', {
      decisions: [
        { kind: 'column-added', modelName: 'User', field: 'hekireki', choice: 'value', value: '' },
      ],
    })
    const planned = await call('/api/migrate/plan', 'POST', { name: 'stale' })
    expect(planned.status).toBe(200)
    const plan = planned.json as { unfit: unknown[]; errors: string[] }
    expect(plan.unfit).toStrictEqual([
      {
        kind: 'column-added',
        modelName: 'User',
        field: 'hekireki',
        choice: 'value',
        value: '',
        reasons: ['User.hekireki: User has no field hekireki.'],
      },
    ])
    // Nothing else stands in the way: the plan is the migration to the new field.
    expect(plan.errors).toStrictEqual([])
  })
})

describe('the migrations directory prisma.config.ts names', () => {
  afterEach(cleanup)

  it('is the one the history is read from and a migration is written to', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    writeFileSync(
      path.join(dir, 'prisma.config.ts'),
      "export default { schema: 'schema.prisma', migrations: { path: 'db/migrations' } }\n",
    )
    const status = await call('/api/migrate', 'GET')
    expect(status.json).toStrictEqual({
      migrationsDir: path.join(dir, 'db', 'migrations'),
      hasMigrationsTable: false,
      applied: [],
      pending: [],
      failed: [],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })
    const written = await call('/api/migrate/migrations', 'POST', {
      name: 'moved',
      sql: 'CREATE TABLE "Note" ("id" INTEGER NOT NULL PRIMARY KEY);\n',
    })
    expect(written.json).toStrictEqual({
      name: '20260304050607_moved',
      file: path.join(dir, 'db', 'migrations', '20260304050607_moved', 'migration.sql'),
    })
  })
})

describe('the migrations of the directory', () => {
  afterEach(cleanup)

  it('reads the migration.sql of one, and says so when the directory holds no migration of that name', async () => {
    const { call, dir } = await setup()
    const read = await call('/api/migrate/migrations/20260101000000_init', 'GET')
    expect(read.status).toBe(200)
    expect(read.json).toStrictEqual({
      name: '20260101000000_init',
      file: path.join(dir, 'migrations', '20260101000000_init', 'migration.sql'),
      sql: INIT_SQL,
    })
    expect(await call('/api/migrate/migrations/20260101000000_nope', 'GET')).toStrictEqual({
      status: 404,
      json: {
        type: '/problems/not-found',
        title: 'Not Found',
        status: 404,
        detail: `There is no migration 20260101000000_nope in ${path.join(dir, 'migrations')}.`,
        instance: '/api/migrate/migrations/20260101000000_nope',
      },
    })
  })

  it('lists a migration the database recorded whose directory is gone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    await call('/api/migrate/deploy', 'POST')
    rmSync(path.join(dir, 'migrations', '20260101000000_init'), { recursive: true })
    const status = await call('/api/migrate', 'GET')
    expect(status.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 1,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
      ],
      pending: [],
      failed: [],
      edited: [],
      divergence: 'migrationsDirectoryIsBehind',
      drift: true,
      baselineNeeded: false,
      missingFiles: ['20260101000000_init'],
    })
  })
})

describe('rehearsing a migration', () => {
  afterEach(cleanup)

  it('runs the steps on a copy and leaves the database as it was', async () => {
    const { call } = await setup()
    await call('/api/migrate/deploy', 'POST')
    await call('/api/db/sql', 'POST', {
      sql: `INSERT INTO "User" ("email") VALUES ('a@example.com'), ('b@example.com')`,
    })
    const rehearsed = await call('/api/migrate/rehearse', 'POST', {
      steps: [['ALTER TABLE "User" ADD COLUMN "name" TEXT'], [`UPDATE "User" SET "name" = 'x'`]],
    })
    expect(rehearsed.status).toBe(200)
    expect(rehearsed.json).toStrictEqual({
      ok: true,
      steps: [
        { ran: true, ok: true, affected: 0, error: null, statement: null },
        { ran: true, ok: true, affected: 2, error: null, statement: null },
      ],
      tables: [{ table: 'User', before: 2, after: 2 }],
      schemaMatches: true,
      difference: '',
      limitations: [],
    })
    // The rehearsal ran on a copy: the database still has no `name`.
    const diff = await call('/api/migrate/diff', 'GET')
    expect(diff.json).toStrictEqual({
      sql: '-- AlterTable\nALTER TABLE "User" ADD COLUMN "name" TEXT;\n',
      drift: true,
    })
    expect(await call('/api/migrate/tables', 'GET')).toStrictEqual({
      status: 200,
      json: { tables: [{ table: 'User', before: null, after: 2 }] },
    })
  })

  it('reports the statement a step fails at, and does not run the steps after it', async () => {
    const { call } = await setup()
    await call('/api/migrate/deploy', 'POST')
    const rehearsed = await call('/api/migrate/rehearse', 'POST', {
      steps: [
        ['ALTER TABLE "Nope" ADD COLUMN "x" TEXT'],
        ['ALTER TABLE "User" ADD COLUMN "name" TEXT'],
      ],
    })
    expect(rehearsed.status).toBe(200)
    expect(rehearsed.json).toStrictEqual({
      ok: false,
      steps: [
        {
          ran: true,
          ok: false,
          affected: 0,
          error: 'no such table: Nope',
          statement: 'ALTER TABLE "Nope" ADD COLUMN "x" TEXT',
        },
        { ran: false, ok: false, affected: null, error: null, statement: null },
      ],
      tables: [{ table: 'User', before: 0, after: 0 }],
      schemaMatches: false,
      difference: '-- AlterTable\nALTER TABLE "User" ADD COLUMN "name" TEXT;\n',
      limitations: [],
    })
  })
})

describe('backing up before a migration', () => {
  afterEach(cleanup)

  it('takes a backup, lists it, and restores the rows and history a run lost', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-04T05:06:07.089Z'))
    const { call, dir } = await setup()
    await call('/api/migrate/deploy', 'POST')
    await call('/api/db/sql', 'POST', {
      sql: `INSERT INTO "User" ("email") VALUES ('a@example.com')`,
    })
    expect(await call('/api/migrate/backups', 'GET')).toStrictEqual({
      status: 200,
      json: { backups: [] },
    })
    expect(await call('/api/migrate/backups', 'POST')).toStrictEqual({
      status: 200,
      json: {
        name: 'backup_20260304050607089',
        location: path.join(dir, '.hekireki', 'backups', 'backup_20260304050607089.db'),
        size: 24_576,
        restorable: true,
      },
    })
    expect(await call('/api/migrate/backups', 'GET')).toStrictEqual({
      status: 200,
      json: {
        backups: [
          {
            name: 'backup_20260304050607089',
            location: path.join(dir, '.hekireki', 'backups', 'backup_20260304050607089.db'),
            size: 24_576,
            restorable: true,
          },
        ],
      },
    })

    // A run that loses the rows, and the migration it wrote.
    const created = await call('/api/migrate/migrations', 'POST', {
      name: 'wipe',
      sql: 'DELETE FROM "User";\n',
    })
    expect(created.json).toStrictEqual({
      name: '20260304050607_wipe',
      file: path.join(dir, 'migrations', '20260304050607_wipe', 'migration.sql'),
    })
    await call('/api/migrate/apply', 'POST', { statements: ['DELETE FROM "User"'] })
    await call('/api/migrate/migrations/applied', 'POST', { name: '20260304050607_wipe' })

    const restored = await call('/api/migrate/backups/restore', 'POST', {
      name: 'backup_20260304050607089',
      migration: '20260304050607_wipe',
    })
    expect(restored.status).toBe(200)
    expect(restored.json).toStrictEqual({
      migrationsDir: path.join(dir, 'migrations'),
      hasMigrationsTable: true,
      applied: [
        {
          name: '20260101000000_init',
          startedAt: '2026-03-04T05:06:07.089+00:00',
          finishedAt: '2026-03-04T05:06:07.089+00:00',
          rolledBackAt: null,
          appliedStepsCount: 1,
          checksum: '933424abf3eda819de85875bcab73066b660ac0206ed22459331aaf6cb76f537',
        },
      ],
      pending: [],
      failed: [],
      edited: [],
      divergence: null,
      drift: true,
      baselineNeeded: false,
      missingFiles: [],
    })
    expect(await call('/api/migrate/tables', 'GET')).toStrictEqual({
      status: 200,
      json: { tables: [{ table: 'User', before: null, after: 1 }] },
    })
  })

  it('refuses a backup that is not there', async () => {
    const { call } = await setup()
    expect(
      await call('/api/migrate/backups/restore', 'POST', { name: 'backup_20260101000000000' }),
    ).toStrictEqual({
      status: 422,
      json: {
        type: '/problems/validation-failed',
        title: 'Validation Failed',
        status: 422,
        detail: 'The backup could not be restored.',
        instance: '/api/migrate/backups/restore',
        errors: [{ field: 'name', message: 'There is no backup backup_20260101000000000.' }],
      },
    })
  })
})
