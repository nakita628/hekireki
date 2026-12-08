import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { ConfigProvider, Effect, Layer } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { connectDatabase, disconnectedDatabase } from './driver.js'
import { DatabaseError } from './errors.js'

const dirs: string[] = []
const opened: { readonly close: Effect.Effect<void> }[] = []

async function cleanup() {
  await Effect.runPromise(Effect.all(opened.splice(0).map((db) => db.close)))
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
}

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-studio-connect-'))
  dirs.push(dir)
  return dir
}

async function connect(
  options: {
    readonly explicitUrl?: string | null
    readonly configUrl?: string | null
    readonly configError?: string | null
    readonly schemaProvider?: string | null
    readonly schemaText?: string | null
    readonly cwd?: string
    readonly schemaDir?: string
    readonly env?: Readonly<Record<string, string | undefined>>
  } = {},
) {
  const cwd = options.cwd ?? tmp()
  const db = await Effect.runPromise(
    Effect.provide(
      connectDatabase({
        explicitUrl: options.explicitUrl ?? null,
        configUrl: options.configUrl ?? null,
        configError: options.configError ?? null,
        schemaProvider: options.schemaProvider ?? null,
        schemaText: options.schemaText ?? null,
        cwd,
        schemaDir: options.schemaDir ?? cwd,
      }),
      // The environment is the one the test names, never the machine's it runs on.
      Layer.mergeAll(
        NodeFileSystem.layer,
        ConfigProvider.layer(ConfigProvider.fromEnvRecord({ ...options.env })),
      ),
    ),
  )
  opened.push(db)
  return db
}

describe('disconnectedDatabase', () => {
  it('says a database has to be connected before anything asks for the driver', async () => {
    const db = disconnectedDatabase()
    expect(db.status).toStrictEqual({
      connected: false,
      dialect: null,
      url: null,
      source: null,
      error: null,
    })
    const failure = await Effect.runPromise(Effect.flip(db.driver))
    expect(failure.reason).toBe('No database connected.')
  })

  it('carries the reason it was given into both the status and the driver failure', async () => {
    const db = disconnectedDatabase({ reason: 'SQLite file is unreadable.' })
    expect(db.status.error).toBe('SQLite file is unreadable.')
    const failure = await Effect.runPromise(Effect.flip(db.driver))
    expect(failure.reason).toBe('SQLite file is unreadable.')
  })
})

// Every failure here has to come back as a *disconnected* database rather than a crash: Studio
// still serves the schema, the editor and the diagram without a database behind them.
describe('connectDatabase', () => {
  afterEach(cleanup)

  it('says where to put a URL when there is none anywhere', async () => {
    const db = await connect()
    expect(db.status.connected).toBe(false)
    expect(db.status.error).toBe(
      'No database URL found.\n   Set `url` in hekireki.config.ts, name the variable in prisma.config.ts (`datasource: { url: env("DATABASE_URL") }`) and set it in .env or the environment, or pass --url <connection string>.',
    )
  })

  it('refuses a URL whose scheme names no database it can drive', async () => {
    const db = await connect({ explicitUrl: 'redis://localhost:6379' })
    expect(db.status.connected).toBe(false)
    expect(db.status.error).toBe(
      'Cannot tell which database "redis://localhost:6379" points at.\n   Use a postgresql://, mysql:// or file: URL.',
    )
  })

  it('opens a sqlite file named by --url and reports the flag as its source', async () => {
    const dir = tmp()
    const db = await connect({ explicitUrl: 'file:./dev.db', cwd: dir, schemaDir: dir })
    expect(db.status).toStrictEqual({
      connected: true,
      dialect: 'sqlite',
      url: 'file:./dev.db',
      source: 'flag',
      error: null,
    })
  })

  it('keeps the URL as it was found, with its dialect, for a client that dials on its own', async () => {
    const dir = tmp()
    const db = await connect({
      explicitUrl: 'file:./dev.db?connection_limit=1',
      cwd: dir,
      schemaDir: dir,
    })
    expect(db.target).toStrictEqual({
      url: 'file:./dev.db?connection_limit=1',
      dialect: 'sqlite',
    })
    expect(disconnectedDatabase({ reason: 'none' }).target).toBeNull()
    const refused = await connect({ explicitUrl: 'redis://localhost' })
    expect(refused.target).toBeNull()
  })

  it('reads DATABASE_URL out of .env when no flag was given', async () => {
    const dir = tmp()
    writeFileSync(path.join(dir, '.env'), 'DATABASE_URL="file:./dev.db"\n')
    const db = await connect({ cwd: dir, schemaDir: dir })
    expect(db.status.source).toBe('env')
    expect(db.status.connected).toBe(true)
  })

  it('lets the environment win over .env, and --url win over both', async () => {
    const dir = tmp()
    writeFileSync(path.join(dir, '.env'), 'DATABASE_URL="file:./dotenv.db"\n')
    const fromEnv = await connect({
      cwd: dir,
      schemaDir: dir,
      env: { DATABASE_URL: 'file:./environment.db' },
    })
    expect(fromEnv.status.url).toBe('file:./environment.db')
    const fromFlag = await connect({
      explicitUrl: 'file:./flag.db',
      cwd: dir,
      schemaDir: dir,
      env: { DATABASE_URL: 'file:./environment.db' },
    })
    expect(fromFlag.status.url).toBe('file:./flag.db')
  })

  it('takes the url of hekireki.config.ts over DATABASE_URL, and --url over that', async () => {
    const dir = tmp()
    const fromConfig = await connect({
      configUrl: 'file:./config.db',
      cwd: dir,
      schemaDir: dir,
      env: { DATABASE_URL: 'file:./environment.db' },
    })
    expect(fromConfig.status).toStrictEqual({
      connected: true,
      dialect: 'sqlite',
      url: 'file:./config.db',
      source: 'hekireki',
      error: null,
    })
    const fromFlag = await connect({
      explicitUrl: 'file:./flag.db',
      configUrl: 'file:./config.db',
      cwd: dir,
      schemaDir: dir,
    })
    expect(fromFlag.status).toStrictEqual({
      connected: true,
      dialect: 'sqlite',
      url: 'file:./flag.db',
      source: 'flag',
      error: null,
    })
  })

  it('reads .env beside the schema too, the working directory winning when both name the variable', async () => {
    const cwd = tmp()
    const schemaDir = path.join(cwd, 'prisma')
    mkdirSync(schemaDir)
    writeFileSync(path.join(schemaDir, '.env'), 'DATABASE_URL="file:./schema.db"\n')
    const fromSchema = await connect({ cwd, schemaDir })
    expect(fromSchema.status).toStrictEqual({
      connected: true,
      dialect: 'sqlite',
      url: 'file:./schema.db',
      source: 'env',
      error: null,
    })
    writeFileSync(path.join(cwd, '.env'), 'DATABASE_URL="file:./root.db"\n')
    const fromRoot = await connect({ cwd, schemaDir })
    expect(fromRoot.status.url).toBe('file:./root.db')
  })

  it('says when hekireki.config.ts could not be read and nothing else names a database', async () => {
    const dir = tmp()
    const db = await connect({ configError: 'Invalid config: seed: expected number', cwd: dir })
    expect(db.status.connected).toBe(false)
    expect(db.status.error).toBe(
      'hekireki.config.ts could not be read for its `url`: Invalid config: seed: expected number',
    )
    const fallback = await connect({
      configError: 'broken',
      explicitUrl: 'file:./flag.db',
      cwd: dir,
    })
    expect(fallback.status.connected).toBe(true)
  })

  it('reads the URL out of prisma.config.ts when nothing else supplies one', async () => {
    const dir = tmp()
    writeFileSync(
      path.join(dir, 'prisma.config.ts'),
      "export default defineConfig({ datasource: { url: 'file:./dev.db' } })\n",
    )
    const db = await connect({ cwd: dir, schemaDir: dir })
    expect(db.status.source).toBe('prisma')
    expect(db.status.connected).toBe(true)
  })

  it('reads the variable Prisma names, not DATABASE_URL, when prisma.config.ts names one', async () => {
    const dir = tmp()
    writeFileSync(
      path.join(dir, 'prisma.config.ts'),
      "export default defineConfig({ datasource: { url: env('SHOP_DATABASE_URL') } })\n",
    )
    writeFileSync(path.join(dir, '.env'), 'SHOP_DATABASE_URL="file:./shop.db"\n')
    const db = await connect({
      cwd: dir,
      schemaDir: dir,
      env: { DATABASE_URL: 'file:./other.db' },
    })
    expect(db.status).toStrictEqual({
      connected: true,
      dialect: 'sqlite',
      url: 'file:./shop.db',
      source: 'prisma',
      error: null,
    })
  })

  it('reads the datasource url of a Prisma 6 schema, and finds prisma.config.ts beside the schema', async () => {
    const cwd = tmp()
    const schemaDir = path.join(cwd, 'prisma')
    mkdirSync(schemaDir)
    const fromSchema = await connect({
      cwd,
      schemaDir,
      schemaText: 'datasource db {\n  provider = "sqlite"\n  url      = env("APP_DB")\n}\n',
      env: { APP_DB: 'file:./app.db' },
    })
    expect(fromSchema.status).toStrictEqual({
      connected: true,
      dialect: 'sqlite',
      url: 'file:./app.db',
      source: 'prisma',
      error: null,
    })
    writeFileSync(
      path.join(schemaDir, 'prisma.config.ts'),
      "export default defineConfig({ datasource: { url: 'file:./beside.db' } })\n",
    )
    const beside = await connect({ cwd, schemaDir })
    expect(beside.status).toStrictEqual({
      connected: true,
      dialect: 'sqlite',
      url: 'file:./beside.db',
      source: 'prisma',
      error: null,
    })
  })

  it('names the variable prisma.config.ts reads when that variable is unset', async () => {
    const dir = tmp()
    writeFileSync(
      path.join(dir, 'prisma.config.ts'),
      "export default defineConfig({ datasource: { url: env('SHOP_DATABASE_URL') } })\n",
    )
    const db = await connect({ cwd: dir, schemaDir: dir })
    expect(db.status.connected).toBe(false)
    expect(db.status.error).toBe(
      'prisma.config.ts reads the database URL from env("SHOP_DATABASE_URL"), but SHOP_DATABASE_URL is not set.\n   Set it in .env or the environment, or pass --url <connection string>.',
    )
  })

  // The URL is shown in the sidebar and echoed by /api/db, so the password must never leave the
  // process. `.invalid` is the reserved TLD that never resolves, which keeps this off the network.
  it.each([
    ['postgresql', 'pg'],
    ['mysql', 'mysql2/promise'],
  ])('reports an unreachable %s server without leaking the password', async (scheme, driver) => {
    const dir = tmp()
    const db = await connect({
      explicitUrl: `${scheme}://admin:hunter2@db.invalid:5432/shop`,
      cwd: dir,
    })
    expect(db.status).toStrictEqual({
      connected: false,
      dialect: null,
      url: null,
      source: null,
      error: `Cannot load "${driver}" from ${dir}: Cannot find module '${driver}'\nRequire stack:\n- ${path.join(dir, 'package.json')}\n   Install it in your project (npm install ${driver}) so Hekireki can connect to the database.`,
    })
  })

  it('falls back to the schema provider when the URL scheme says nothing', async () => {
    const dir = tmp()
    const db = await connect({
      explicitUrl: './relative.db',
      schemaProvider: 'sqlite',
      cwd: dir,
      schemaDir: dir,
    })
    expect(db.status.dialect).toBe('sqlite')
  })

  it('resolves a relative sqlite file against the schema directory, not the working directory', async () => {
    const cwd = tmp()
    const schemaDir = tmp()
    const db = await connect({ explicitUrl: 'file:./dev.db', cwd, schemaDir })
    expect(db.status.connected).toBe(true)
    const driver = await Effect.runPromise(db.driver)
    await Effect.runPromise(driver.query({ sql: 'CREATE TABLE marker (id INTEGER)', params: [] }))
    expect(existsSync(path.join(schemaDir, 'dev.db'))).toBe(true)
    expect(existsSync(path.join(cwd, 'dev.db'))).toBe(false)
  })
})

// What the driver hands back, and what it says when it cannot: the message of the database
// itself, with what to do when the table is not there.
describe('the sqlite driver', () => {
  afterEach(cleanup)

  async function driverOf(dir: string) {
    const db = await connect({ explicitUrl: 'file:./dev.db', cwd: dir, schemaDir: dir })
    return Effect.runPromise(db.driver)
  }

  it('reads rows with their columns, and counts the rows a write changes', async () => {
    const driver = await driverOf(tmp())
    const run = (sql: string, params: readonly unknown[] = []) =>
      Effect.runPromise(driver.query({ sql, params }))
    await run('CREATE TABLE "User" ("id" INTEGER PRIMARY KEY, "name" TEXT)')
    expect(
      await run('INSERT INTO "User" VALUES (?, ?), (?, ?)', [1, 'Ann', 2, 'Bo']),
    ).toStrictEqual({ columns: [], rows: [], rowCount: 2 })
    const read = await run('SELECT "id", "name" FROM "User" WHERE "id" = ?', [2])
    expect({ ...read, rows: read.rows.map((row) => structuredClone(row)) }).toStrictEqual({
      columns: ['id', 'name'],
      rows: [{ id: 2, name: 'Bo' }],
      rowCount: 1,
    })
  })

  // What to do about it is the database use case's to say (handlers/db.test.ts reads it).
  it("passes the database's own message on", async () => {
    const driver = await driverOf(tmp())
    const missing = await Effect.runPromise(
      Effect.flip(driver.query({ sql: 'SELECT * FROM "missing"', params: [] })),
    )
    expect(missing).toBeInstanceOf(DatabaseError)
    expect(missing.cause).toBe('no such table: missing')
    const syntax = await Effect.runPromise(
      Effect.flip(driver.query({ sql: 'SELECT FROM "User"', params: [] })),
    )
    expect(syntax.cause).toBe('near "FROM": syntax error')
  })

  it('says why a file it cannot open is not connected, in the words of node:sqlite', async () => {
    const dir = tmp()
    const db = await connect({
      explicitUrl: 'file:./no/such/dir/dev.db',
      cwd: dir,
      schemaDir: dir,
    })
    expect(db.status.connected).toBe(false)
    expect(db.status.error).toBe('unable to open database file')
    const failure = await Effect.runPromise(Effect.flip(db.driver))
    expect(failure.reason).toBe('unable to open database file')
  })
})

// Studio ships no drivers: it loads `pg` and `mysql2` from the project it is pointed at. A run
// from a bare temp directory resolves them only if the test runner is patching resolution, which
// it does not always do, so this names the directory that really holds them — this package.
const PROJECT = path.resolve(import.meta.dirname, '..', '..', '..', '..')

describe('the drivers of the project', () => {
  afterEach(cleanup)

  it("says why a server cannot be reached, in the driver's words", async () => {
    const postgres = await connect({
      explicitUrl: 'postgresql://u:p@127.0.0.1:1/app',
      cwd: PROJECT,
    })
    expect(postgres.status).toStrictEqual({
      connected: false,
      dialect: null,
      url: null,
      source: null,
      error: 'connect ECONNREFUSED 127.0.0.1:1',
    })
    const mysql = await connect({ explicitUrl: 'mysql://u:p@127.0.0.1:1/app', cwd: PROJECT })
    expect(mysql.status.error).toBe('connect ECONNREFUSED 127.0.0.1:1')
    const failure = await Effect.runPromise(Effect.flip(mysql.driver))
    expect(failure.reason).toBe('connect ECONNREFUSED 127.0.0.1:1')
  })

  it('says why a libSQL server cannot be reached, with the token kept out of the status', async () => {
    const libsql = await connect({
      explicitUrl: 'http://127.0.0.1:1?authToken=secret',
      schemaProvider: 'sqlite',
      cwd: PROJECT,
    })
    expect(libsql.status).toStrictEqual({
      connected: false,
      dialect: null,
      url: null,
      source: null,
      error: 'fetch failed',
    })
  })
})

// A libSQL server to run against: Turso, or `sqld` started with
// `docker run -p 8080:8080 ghcr.io/tursodatabase/libsql-server` (HEKIREKI_LIBSQL_URL=http://127.0.0.1:8080).
const LIBSQL_URL = process.env['HEKIREKI_LIBSQL_URL']
const LIBSQL_TARGET = LIBSQL_URL === undefined ? {} : { explicitUrl: LIBSQL_URL }

describe.skipIf(LIBSQL_URL === undefined)('the libSQL driver', () => {
  afterEach(cleanup)

  it('reads, writes and runs a script on the server, and refuses the copies a file allows', async () => {
    const db = await connect({ ...LIBSQL_TARGET, schemaProvider: 'sqlite', cwd: PROJECT })
    expect(db.status.connected).toBe(true)
    expect(db.status.dialect).toBe('sqlite')
    const driver = await Effect.runPromise(db.driver)
    expect(driver.remote).toBe(true)
    const table = `hekireki_probe_${Date.now()}`
    await Effect.runPromise(
      driver.executeScript(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT NOT NULL)`),
    )
    try {
      const written = await Effect.runPromise(
        driver.executeRaw({
          sql: `INSERT INTO ${table} (label) VALUES (?), (?)`,
          params: ['a', 'b'],
        }),
      )
      expect(written).toBe(2)
      const read = await Effect.runPromise(
        driver.query({ sql: `SELECT id, label FROM ${table} ORDER BY id`, params: [] }),
      )
      expect(read).toStrictEqual({
        columns: ['id', 'label'],
        rows: [
          { id: 1, label: 'a' },
          { id: 2, label: 'b' },
        ],
        rowCount: 2,
      })
      const raw = await Effect.runPromise(
        driver.queryRaw({ sql: `SELECT label, length(label) AS n FROM ${table}`, params: [] }),
      )
      expect(raw.columns).toStrictEqual([
        { name: 'label', nativeType: 'TEXT' },
        { name: 'n', nativeType: null },
      ])
      const failed = await Effect.runPromise(
        Effect.flip(driver.query({ sql: 'SELECT * FROM nope', params: [] })),
      )
      expect(failed).toBeInstanceOf(DatabaseError)
    } finally {
      await Effect.runPromise(driver.executeScript(`DROP TABLE ${table}`))
    }
  })
})
