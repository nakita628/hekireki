import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { connectDatabase, openSqliteCopy } from '../../database/driver.js'
import { makeSchemaEngineAdapter } from './engine-adapter.js'
import { openSchemaEngine } from './engine.js'
import { rehearseMigration } from './rehearse.js'

const dirs: string[] = []

/** The schema the database is migrating to: `nickname` goes, `name` becomes required. */
const SCHEMA = `datasource db {
  provider = "sqlite"
}

model User {
  id   Int    @id
  name String
}
`

/** A database as the old schema left it, with rows in it. */
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-rehearse-'))
  dirs.push(dir)
  const file = path.join(dir, 'dev.db')
  const db = new DatabaseSync(file)
  db.exec(
    `CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT, "nickname" TEXT);
     INSERT INTO "User" VALUES (1, 'Ann', 'annie'), (2, NULL, 'bob'), (3, 'Cy', NULL);`,
  )
  db.close()
  return { dir, file }
}

/** The migration Prisma writes for SCHEMA on SQLite: the table rebuilt without `nickname`. */
const REBUILD = [
  'PRAGMA defer_foreign_keys=ON',
  'PRAGMA foreign_keys=OFF',
  'CREATE TABLE "new_User" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT NOT NULL)',
  'INSERT INTO "new_User" ("id", "name") SELECT "id", "name" FROM "User"',
  'DROP TABLE "User"',
  'ALTER TABLE "new_User" RENAME TO "User"',
  'PRAGMA foreign_keys=ON',
  'PRAGMA defer_foreign_keys=OFF',
]

function rehearse(dir: string, file: string, steps: readonly (readonly string[])[]) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const db = yield* connectDatabase({
          explicitUrl: `file:${file}`,
          configUrl: null,
          configError: null,
          schemaProvider: 'sqlite',
          schemaText: null,
          cwd: dir,
          schemaDir: dir,
        })
        yield* Effect.addFinalizer(() => db.close)
        const driver = yield* db.driver
        return yield* rehearseMigration({
          driver,
          steps,
          files: [{ path: path.join(dir, 'schema.prisma'), content: SCHEMA }],
          configDir: dir,
          compareWith: (target) =>
            openSchemaEngine({
              files: [{ path: path.join(dir, 'schema.prisma'), content: SCHEMA }],
              adapter: makeSchemaEngineAdapter(target),
            }),
          openCopy: () => openSqliteCopy({ driver, cwd: dir }),
        })
      }),
    ).pipe(Effect.provide(NodeFileSystem.layer)),
  )
}

function rowsOf(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  const rows = db
    .prepare('SELECT * FROM "User" ORDER BY "id"')
    .all()
    .map((row) => structuredClone(row))
  db.close()
  return rows
}

describe('rehearseMigration', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('runs the steps on a copy and says the migration would go through, the database untouched', async () => {
    const { dir, file } = project()
    const before = rowsOf(file)
    const result = await rehearse(dir, file, [
      [`UPDATE "User" SET "name" = 'unknown' WHERE "name" IS NULL`],
      REBUILD,
    ])
    expect(result).toStrictEqual({
      ok: true,
      steps: [
        { ran: true, ok: true, affected: 1, error: null, statement: null },
        { ran: true, ok: true, affected: 18, error: null, statement: null },
      ],
      tables: [{ table: 'User', before: 3, after: 3 }],
      schemaMatches: true,
      difference: '',
      limitations: [],
    })
    // Nothing of the rehearsal reached the database itself.
    expect(rowsOf(file)).toStrictEqual(before)
  })

  it('says where the migration would fail, and does not run the steps after it', async () => {
    const { dir, file } = project()
    const result = await rehearse(dir, file, [REBUILD, ['SELECT 1']])
    expect(result).toStrictEqual({
      ok: false,
      steps: [
        {
          ran: true,
          ok: false,
          affected: 0,
          error: 'NOT NULL constraint failed: new_User.name',
          statement: 'INSERT INTO "new_User" ("id", "name") SELECT "id", "name" FROM "User"',
        },
        { ran: false, ok: false, affected: null, error: null, statement: null },
      ],
      tables: [
        { table: 'User', before: 3, after: 3 },
        { table: 'new_User', before: null, after: 0 },
      ],
      schemaMatches: false,
      difference:
        '-- DropTable\nPRAGMA foreign_keys=off;\nDROP TABLE "new_User";\nPRAGMA foreign_keys=on;\n\n-- RedefineTables\nPRAGMA defer_foreign_keys=ON;\nPRAGMA foreign_keys=OFF;\nCREATE TABLE "new_User" (\n    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,\n    "name" TEXT NOT NULL\n);\nINSERT INTO "new_User" ("id", "name") SELECT "id", "name" FROM "User";\nDROP TABLE "User";\nALTER TABLE "new_User" RENAME TO "User";\nPRAGMA foreign_keys=ON;\nPRAGMA defer_foreign_keys=OFF;\n',
      limitations: [],
    })
    expect(rowsOf(file)).toHaveLength(3)
  })
})
