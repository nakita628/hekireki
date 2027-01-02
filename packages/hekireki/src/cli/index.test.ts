import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { NodeFileSystem, NodeServices } from '@effect/platform-node'
import { Effect, Exit, Stdio } from 'effect'
import { CliError } from 'effect/cli'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { version } from '../../package.json' with { type: 'json' }
import { hekireki, resolveSchemaPath, studioBanner } from './index.js'

const dirs: string[] = []
const cwd = process.cwd()

/** The sentence a failure carries, whichever of the two shapes `resolveSchemaPath` answered with. */
function userMessageOf(error: unknown): string {
  if (error instanceof CliError.ShowHelp) return userMessageOf(error.errors[0])
  // What the CLI prints of it.
  return error instanceof CliError.UserError ? error.message : String(error)
}

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-cli-'))
  dirs.push(dir)
  return dir
}

/**
 * Runs the CLI exactly as `dist/bin/hekireki.js` does — same entry, same platform services — with
 * `console` recorded. Help, errors and the banner all go through it, so this captures everything
 * a user would see; `printed` is the pair, for the messages the runner may put on either stream.
 */
async function cli(args: readonly string[]) {
  const out: string[] = []
  const err: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
    out.push(parts.map(String).join(' '))
  })
  vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
    err.push(parts.map(String).join(' '))
  })
  // The arguments go in through `Stdio`, where the binary's come from `process.argv`.
  const exit = await Effect.runPromiseExit(
    hekireki().pipe(
      Effect.provide(Stdio.layerTest({ args: Effect.succeed(args) })),
      Effect.provide(NodeServices.layer),
    ),
  )
  return {
    exit,
    out: out.join('\n'),
    err: err.join('\n'),
    printed: [...out, ...err].join('\n'),
  }
}

function portOf(server: ReturnType<typeof createServer>) {
  const address = server.address()
  return address !== null && typeof address === 'object' ? address.port : 0
}

const ROOT_HELP = `DESCRIPTION
  ⚡️ Prisma schema tools

USAGE
  hekireki <subcommand> [flags]

GLOBAL FLAGS
  --help, -h                                                          Show help information
  --version, -v                                                       Show version information
  --wizard                                                            Start wizard mode for a command
  --completions <bash|zsh|fish|powershell|sh|pwsh>                    Print shell completion script (choices: bash, zsh, fish, powershell, sh, pwsh)
  --log-level <all|trace|debug|info|warn|warning|error|fatal|none>    Sets the minimum log level (choices: all, trace, debug, info, warn, warning, error, fatal, none)

SUBCOMMANDS
  generate    Run the schema's hekireki generators in this process, without \`prisma generate\`: each block whose provider is one of hekireki's, with the options Prisma would hand it
  studio      Open Hekireki Studio: ER diagram, docs, model data and SQL for a Prisma schema
  seed        Fill the database with faker rows that follow the schema: relations, enums, unique keys and date ranges
  migrate     Data checks and fixes for a schema migration`

const GENERATE_HELP = `DESCRIPTION
  Run the schema's hekireki generators in this process, without \`prisma generate\`: each block whose provider is one of hekireki's, with the options Prisma would hand it

USAGE
  hekireki generate [flags]

FLAGS
  --schema, -s schema.prisma|dir    Path to schema.prisma or a directory of .prisma files (default: \`schema\` in prisma.config.ts, then prisma/schema.prisma, then schema.prisma)
  --generator, -g name              Run only the generator block of this name; give the flag again for another (default: every block whose provider is a hekireki generator)

GLOBAL FLAGS
  --help, -h                                                          Show help information
  --version, -v                                                       Show version information
  --wizard                                                            Start wizard mode for a command
  --completions <bash|zsh|fish|powershell|sh|pwsh>                    Print shell completion script (choices: bash, zsh, fish, powershell, sh, pwsh)
  --log-level <all|trace|debug|info|warn|warning|error|fatal|none>    Sets the minimum log level (choices: all, trace, debug, info, warn, warning, error, fatal, none)

EXAMPLES
  # Run every hekireki generator block of ./prisma/schema.prisma
  hekireki generate

  # Read a multi-file schema: every .prisma file of the directory, together
  hekireki generate --schema prisma/schema

  # Run two blocks by their names and leave the others
  hekireki generate -g Hekireki-Zod -g Hekireki-ER`

// A block of Prisma's own beside two of hekireki's, as a project's schema has them.
const GENERATE_SCHEMA = `generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

generator zod {
  provider = "hekireki-zod"
  output   = "../src/zod"
}

generator er {
  provider = "hekireki-er"
  output   = "../docs/er.md"
}

datasource db {
  provider = "postgresql"
}

model User {
  id Int @id
}
`

const STUDIO_HELP = `DESCRIPTION
  Open Hekireki Studio: ER diagram, docs, model data and SQL for a Prisma schema

USAGE
  hekireki studio [flags]

FLAGS
  --port, -p port                   Port to listen on (default: 5555)
  --schema, -s schema.prisma|dir    Path to schema.prisma or a directory of .prisma files (default: \`schema\` in prisma.config.ts, then prisma/schema.prisma, then schema.prisma)
  --url, -u connection-string       Database connection URL for browsing and editing data (default: \`url\` in hekireki.config.ts, then the variable datasource.url names in prisma.config.ts or the schema, read from the environment or .env; DATABASE_URL when it names none)

GLOBAL FLAGS
  --help, -h                                                          Show help information
  --version, -v                                                       Show version information
  --wizard                                                            Start wizard mode for a command
  --completions <bash|zsh|fish|powershell|sh|pwsh>                    Print shell completion script (choices: bash, zsh, fish, powershell, sh, pwsh)
  --log-level <all|trace|debug|info|warn|warning|error|fatal|none>    Sets the minimum log level (choices: all, trace, debug, info, warn, warning, error, fatal, none)

EXAMPLES
  # Open ./prisma/schema.prisma, with the database URL from .env
  hekireki studio

  # Read a multi-file schema: every .prisma file of the directory, together
  hekireki studio --schema prisma/schema

  # Browse a SQLite file, resolved from the schema directory as Prisma resolves it
  hekireki studio --url file:./dev.db

  # Browse a Turso database (or a libSQL server), through the project @libsql/client
  hekireki studio --url "libsql://app-org.turso.io?authToken=$TURSO_AUTH_TOKEN"

  # Listen on another port
  hekireki studio -p 3000`

const SEED_HELP = `DESCRIPTION
  Fill the database with faker rows that follow the schema: relations, enums, unique keys and date ranges

USAGE
  hekireki seed [flags]

FLAGS
  --config, -c hekireki.config.ts    Path to the config, a TypeScript file (default: hekireki.config.ts in the working directory)
  --schema, -s schema.prisma|dir     Path to schema.prisma or a directory of .prisma files (default: \`schema\` in hekireki.config.ts, then \`schema\` in prisma.config.ts, then prisma/schema.prisma, then schema.prisma)
  --url, -u connection-string        Database connection URL to insert into (default: \`url\` in hekireki.config.ts, then the variable datasource.url names in prisma.config.ts or the schema, read from the environment or .env; DATABASE_URL when it names none)
  --sql seed.sql                     Write the rows to this SQL file instead of inserting them
  --seed n                           The faker seed; the same seed always gives the same rows (left out: every run differs)
  --count, -n rows                   Rows for every faker model, over the per-model counts of the config; models given as data keep their rows (left out: the config decides, and only the configured models are seeded)
  --locale, -l ja,en                 Faker locale, or a comma-separated list tried in order (left out: faker's English)
  --reset                            Delete every row of the seeded tables before inserting

GLOBAL FLAGS
  --help, -h                                                          Show help information
  --version, -v                                                       Show version information
  --wizard                                                            Start wizard mode for a command
  --completions <bash|zsh|fish|powershell|sh|pwsh>                    Print shell completion script (choices: bash, zsh, fish, powershell, sh, pwsh)
  --log-level <all|trace|debug|info|warn|warning|error|fatal|none>    Sets the minimum log level (choices: all, trace, debug, info, warn, warning, error, fatal, none)

EXAMPLES
  # Read hekireki.config.ts and insert into the database named by DATABASE_URL
  hekireki seed

  # Write the same rows as a SQL script instead of inserting them
  hekireki seed --sql prisma/seed.sql

  # Empty the seeded tables first, then insert 100 rows per model from seed 7
  hekireki seed --reset --seed 7 --count 100

  # Japanese names, addresses and text
  hekireki seed --locale ja`

const MIGRATE_HELP = `DESCRIPTION
  Data checks and fixes for a schema migration

USAGE
  hekireki migrate <subcommand> [flags]

GLOBAL FLAGS
  --help, -h                                                          Show help information
  --version, -v                                                       Show version information
  --wizard                                                            Start wizard mode for a command
  --completions <bash|zsh|fish|powershell|sh|pwsh>                    Print shell completion script (choices: bash, zsh, fish, powershell, sh, pwsh)
  --log-level <all|trace|debug|info|warn|warning|error|fatal|none>    Sets the minimum log level (choices: all, trace, debug, info, warn, warning, error, fatal, none)

SUBCOMMANDS
  check    Check the rows of the database against the schema about to be migrated: NULLs in a column turning required, duplicates under a new unique key, orphans of a foreign key, values an enum drops, and the data a dropped table or column takes with it. Read only; fails when something blocks.
  plan     Write the fixes decided on the Migrate page of hekireki studio as SQL to run before the migration: the UPDATEs and DELETEs \`migrate check\` counted them by. With --migration, the whole migration Prisma wrote, the fixes first and the renames, conversions, fills and new enum members written into it. Reads the database, writes nothing to it; fails when something still blocks.`

const CHECK_HELP = `DESCRIPTION
  Check the rows of the database against the schema about to be migrated: NULLs in a column turning required, duplicates under a new unique key, orphans of a foreign key, values an enum drops, and the data a dropped table or column takes with it. Read only; fails when something blocks.

USAGE
  hekireki migrate check [flags]

FLAGS
  --schema, -s schema.prisma|dir    Path to the schema about to be migrated: schema.prisma or a directory of .prisma files (default: \`schema\` in prisma.config.ts, then prisma/schema.prisma, then schema.prisma)
  --url, -u connection-string       Database connection URL to check, read only (default: \`url\` in hekireki.config.ts, then the variable datasource.url names in prisma.config.ts or the schema, read from the environment or .env; DATABASE_URL when it names none)
  --decisions, -d migrate.json      Path to the decisions made on the Migrate page of \`hekireki studio\`: what becomes of the rows that stand in the way (default: .hekireki/migrate.json beside the schema)
  --timeout ms                      How long one query may run, in milliseconds, on PostgreSQL and MySQL (default: no limit)
  --json                            Print the report as JSON, every check with its count and SQL

GLOBAL FLAGS
  --help, -h                                                          Show help information
  --version, -v                                                       Show version information
  --wizard                                                            Start wizard mode for a command
  --completions <bash|zsh|fish|powershell|sh|pwsh>                    Print shell completion script (choices: bash, zsh, fish, powershell, sh, pwsh)
  --log-level <all|trace|debug|info|warn|warning|error|fatal|none>    Sets the minimum log level (choices: all, trace, debug, info, warn, warning, error, fatal, none)

EXAMPLES
  # Check the edited schema against the database named by DATABASE_URL
  hekireki migrate check

  # Check the production data before \`prisma migrate deploy\` runs on it
  hekireki migrate check --url postgresql://readonly@prod/app

  # A report for CI: every check, its count and the SQL that counted it
  hekireki migrate check --json

  # Stop any query that runs longer than 30 seconds
  hekireki migrate check --timeout 30000`

const PLAN_HELP = `DESCRIPTION
  Write the fixes decided on the Migrate page of hekireki studio as SQL to run before the migration: the UPDATEs and DELETEs \`migrate check\` counted them by. With --migration, the whole migration Prisma wrote, the fixes first and the renames, conversions, fills and new enum members written into it. Reads the database, writes nothing to it; fails when something still blocks.

USAGE
  hekireki migrate plan [flags]

FLAGS
  --schema, -s schema.prisma|dir    Path to the schema about to be migrated: schema.prisma or a directory of .prisma files (default: \`schema\` in prisma.config.ts, then prisma/schema.prisma, then schema.prisma)
  --url, -u connection-string       Database connection URL to check, read only (default: \`url\` in hekireki.config.ts, then the variable datasource.url names in prisma.config.ts or the schema, read from the environment or .env; DATABASE_URL when it names none)
  --decisions, -d migrate.json      Path to the decisions made on the Migrate page of \`hekireki studio\`: what becomes of the rows that stand in the way (default: .hekireki/migrate.json beside the schema)
  --timeout ms                      How long one query may run, in milliseconds, on PostgreSQL and MySQL (default: no limit)
  --migration, -m migration.sql     The migration.sql Prisma wrote for the schema (\`prisma migrate dev --create-only\`): the plan is then the whole migration, the fixes first and what the migration itself has to do written into Prisma's statements
  --batch rows                      Run a fix over more rows than this that many at a time, one statement after another, so none holds its locks for the whole table (default: every fix in one statement; no effect inside the one DO block of PostgreSQL)
  --output, -o fixes.sql            Write the SQL to this file and print the report (default: the SQL to stdout)

GLOBAL FLAGS
  --help, -h                                                          Show help information
  --version, -v                                                       Show version information
  --wizard                                                            Start wizard mode for a command
  --completions <bash|zsh|fish|powershell|sh|pwsh>                    Print shell completion script (choices: bash, zsh, fish, powershell, sh, pwsh)
  --log-level <all|trace|debug|info|warn|warning|error|fatal|none>    Sets the minimum log level (choices: all, trace, debug, info, warn, warning, error, fatal, none)

EXAMPLES
  # The SQL on stdout, to paste at the top of the migration Prisma writes
  hekireki migrate plan > fixes.sql

  # Write it to a file and print the report of the check
  hekireki migrate plan -o prisma/fixes.sql

  # Rewrite the migration Prisma wrote: the fixes first, renames, conversions and fills in its statements
  hekireki migrate plan -m prisma/migrations/20260915_rename/migration.sql -o prisma/migrations/20260915_rename/migration.sql

  # On a large table in use: a fix over more than 10000 rows runs 10000 at a time
  hekireki migrate plan --batch 10000 -o prisma/fixes.sql`

const NO_SCHEMA =
  'No Prisma schema found (looked for `schema` in prisma.config.ts, then prisma/schema.prisma, schema.prisma).\n   Pass --schema <path> to point at your schema.prisma or a directory of .prisma files.'

const NOT_A_URL =
  'Expected: Schema validation failed: a postgres://, postgresql://, mysql://, file: or libsql:// connection string (http(s):// or ws(s):// for a libSQL server)'

describe('hekireki', () => {
  afterEach(() => {
    process.chdir(cwd)
    vi.restoreAllMocks()
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  describe('hekireki --help', () => {
    it('lists the generate, studio, seed and migrate subcommands', async () => {
      const { exit, out, err } = await cli(['--help'])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(ROOT_HELP)
      expect(err).toBe('')
    })

    it('prints the version', async () => {
      const { out } = await cli(['--version'])
      expect(out).toBe(`hekireki v${version}`)
    })

    it('rejects an unknown subcommand, `docs` among them now that Studio serves the docs page', async () => {
      const unknown = await cli(['wat'])
      expect(Exit.isFailure(unknown.exit)).toBe(true)
      expect(unknown.out).toBe(ROOT_HELP)
      expect(unknown.err).toBe('\nERROR\n  Unknown subcommand "wat" for "hekireki"')
      const docs = await cli(['docs', 'serve'])
      expect(Exit.isFailure(docs.exit)).toBe(true)
      expect(docs.out).toBe(ROOT_HELP)
      expect(docs.err).toBe('\nERROR\n  Unknown subcommand "docs" for "hekireki"')
    })
  })

  describe('hekireki help', () => {
    // `help` is not a command of the CLI: Effect's runner renders the document and fails, where
    // the flag it stands for succeeds.
    it('prints what --help prints, and fails as no command of its own', async () => {
      const help = await cli(['help'])
      expect(Exit.isSuccess(help.exit)).toBe(false)
      expect(help.out).toBe(ROOT_HELP)
      expect(help.err).toBe('\nERROR\n  Unknown subcommand "help" for "hekireki"')
    })

    // Effect's CLI explains the command it has read so far, so `help` after one explains it.
    it('explains the command it follows, and the root command before one', async () => {
      const after = await cli(['studio', 'help'])
      expect(after.out).toBe(STUDIO_HELP)
      expect(after.err).toBe('\nERROR\n  Unexpected positional argument: "help"')
      const before = await cli(['help', 'studio'])
      expect(before.out).toBe(ROOT_HELP)
      expect(before.err).toBe('\nERROR\n  Unknown subcommand "help" for "hekireki"')
    })

    it('leaves a flag value that reads `help` alone', async () => {
      const { out, err } = await cli(['studio', '--schema', 'help'])
      expect(out).toBe('')
      expect(err).toBe('\nERROR\n  Schema not found: help\n   Check the path passed to --schema.')
    })
  })

  describe('hekireki studio', () => {
    it('documents the schema, url and port flags, and lists the examples', async () => {
      const { exit, out, err } = await cli(['studio', '--help'])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe('')
    })

    it('rejects a port that is not a number', async () => {
      const { exit, out, err } = await cli(['studio', '-p', 'abc'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe(
        '\nERROR\n  Invalid value for flag --port: "abc". Expected a string representing a finite number',
      )
    })

    it('reports a missing explicit schema', async () => {
      const { exit, out, err } = await cli(['studio', '--schema', '/nowhere/schema.prisma'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe('')
      expect(err).toBe(
        '\nERROR\n  Schema not found: /nowhere/schema.prisma\n   Check the path passed to --schema.',
      )
    })

    it('explains where it looked when no default schema exists, with the usage block', async () => {
      process.chdir(tmp())
      const { exit, out, err } = await cli(['studio'])
      expect(Exit.isFailure(exit)).toBe(true)
      // Nothing was typed out, so the usage of the command that was run is the answer.
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe(`\nERROR\n  ${NO_SCHEMA}`)
    })

    it('rejects a port outside the range a listener can bind', async () => {
      const { exit, out, err } = await cli(['studio', '-p', '70000'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe(
        '\nERROR\n  Invalid value for flag --port: "70000". Expected: Schema validation failed: Expected a value between 1 and 65535',
      )
    })

    it('takes the URL of a libSQL server (Turso, sqld)', async () => {
      const { exit, out, err } = await cli([
        'studio',
        '--url',
        'libsql://app-org.turso.io',
        '--help',
      ])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe('')
    })

    it('rejects a database URL Studio has no driver for', async () => {
      const { exit, out, err } = await cli(['studio', '--url', 'redis://localhost'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe(`\nERROR\n  Invalid value for flag --url: "redis://localhost". ${NOT_A_URL}`)
    })

    // Both values are read by a schema, so "accepted" means the command got past parsing and on to
    // the schema it could not find — not that it started a server.
    it.each([
      'file:./dev.db',
      'postgres://localhost/app',
      'postgresql://localhost/app',
      'mysql://x',
    ])('takes %s as a database URL', async (url) => {
      process.chdir(tmp())
      const { out, err } = await cli(['studio', '--url', url])
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe(`\nERROR\n  ${NO_SCHEMA}`)
    })

    it.each(['1', '65535'])('takes port %s', async (port) => {
      process.chdir(tmp())
      const { out, err } = await cli(['studio', '-p', port])
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe(`\nERROR\n  ${NO_SCHEMA}`)
    })

    it.each([
      ['0', 'Expected: Schema validation failed: Expected a value between 1 and 65535'],
      ['65536', 'Expected: Schema validation failed: Expected a value between 1 and 65535'],
      ['1.5', 'Expected an integer'],
    ])('rejects port %s', async (port, expected) => {
      const { exit, out, err } = await cli(['studio', '-p', port])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(STUDIO_HELP)
      expect(err).toBe(`\nERROR\n  Invalid value for flag --port: "${port}". ${expected}`)
    })

    it('says which port is taken, and how to pick another', async () => {
      const dir = tmp()
      process.chdir(dir)
      writeFileSync(
        path.join(dir, 'schema.prisma'),
        'datasource db {\n  provider = "sqlite"\n}\n\nmodel User {\n  id Int @id\n}\n',
      )
      const taken = createServer()
      await new Promise<void>((resolve) => {
        taken.listen(0, '127.0.0.1', resolve)
      })
      const port = portOf(taken)
      try {
        const { exit, out, err } = await cli(['studio', '-p', String(port)])
        expect(Exit.isFailure(exit)).toBe(true)
        expect(out).toBe('')
        expect(err).toBe(
          `\nERROR\n  Port ${port} is already in use. Pass -p <port> to use another port.`,
        )
      } finally {
        taken.close()
      }
    })
  })

  describe('hekireki seed', () => {
    it('documents its flags and examples', async () => {
      const { exit, out, err } = await cli(['seed', '--help'])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(SEED_HELP)
      expect(err).toBe('')
    })

    it('rejects a database URL it has no driver for and a seed that is not a number', async () => {
      const bad = await cli(['seed', '--url', 'mongodb://localhost/app'])
      expect(Exit.isFailure(bad.exit)).toBe(true)
      expect(bad.out).toBe(SEED_HELP)
      expect(bad.err).toBe(
        `\nERROR\n  Invalid value for flag --url: "mongodb://localhost/app". ${NOT_A_URL}`,
      )
      const seed = await cli(['seed', '--seed', 'many'])
      expect(Exit.isFailure(seed.exit)).toBe(true)
      expect(seed.out).toBe(SEED_HELP)
      expect(seed.err).toBe(
        '\nERROR\n  Invalid value for flag --seed: "many". Expected a string representing a finite number',
      )
    })

    it('reports a config that is not there, without starting anything', async () => {
      const dir = tmp()
      process.chdir(dir)
      const { exit, out, err } = await cli(['seed', '--config', 'missing.ts'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe('')
      expect(err).toBe(
        '\nERROR\n  Config not found: missing.ts\n   Check the path passed to --config.',
      )
    })
  })

  describe('hekireki generate', () => {
    it('documents its flags and examples', async () => {
      const { exit, out, err } = await cli(['generate', '--help'])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(GENERATE_HELP)
      expect(err).toBe('')
    })

    it.each([
      [['generate', '--generator'], 'Missing value for flag --generator. Expected: name'],
      [['generate', '--nope'], 'Unrecognized flag: --nope in command hekireki generate'],
      [['generate', 'zod'], 'Unexpected positional argument: "zod"'],
    ])('rejects %j while reading the command line: %s', async (args, message) => {
      const { exit, out, err } = await cli(args)
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(GENERATE_HELP)
      expect(err).toBe(`\nERROR\n  ${message}`)
    })

    it('runs the hekireki generators of the schema Prisma reads, and says where each wrote', async () => {
      const dir = tmp()
      mkdirSync(path.join(dir, 'prisma'))
      writeFileSync(path.join(dir, 'prisma', 'schema.prisma'), GENERATE_SCHEMA)
      process.chdir(dir)
      const { exit, out, err } = await cli(['generate'])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(
        [
          '⚡️ Ran 2 generators',
          `   Schema: ${path.join(dir, 'prisma', 'schema.prisma')}`,
          '   ✓ Hekireki-Zod to src/zod',
          '   ✓ Hekireki-ER to docs/er.md',
          '   Left to prisma generate: client (prisma-client)',
        ].join('\n'),
      )
      expect(err).toBe('')
      expect(readFileSync(path.join(dir, 'src', 'zod', 'index.ts'), 'utf8'))
        .toBe(`import * as z from 'zod'

export const UserSchema = z.object({
  id: z.number(),
})
`)
      expect(readFileSync(path.join(dir, 'docs', 'er.md'), 'utf8')).toBe(
        '```mermaid\nerDiagram\n    User {\n        int id PK\n    }\n```',
      )
      // The Prisma Client is Prisma's to write.
      expect(existsSync(path.join(dir, 'src', 'generated'))).toBe(false)
    })

    it('runs the blocks --generator names, given once or again', async () => {
      const dir = tmp()
      mkdirSync(path.join(dir, 'prisma'))
      writeFileSync(path.join(dir, 'prisma', 'schema.prisma'), GENERATE_SCHEMA)
      process.chdir(dir)
      const one = await cli(['generate', '--generator', 'er'])
      expect(Exit.isSuccess(one.exit)).toBe(true)
      expect(one.out).toBe(
        [
          '⚡️ Ran 1 generator',
          `   Schema: ${path.join(dir, 'prisma', 'schema.prisma')}`,
          '   ✓ Hekireki-ER to docs/er.md',
        ].join('\n'),
      )
      expect(existsSync(path.join(dir, 'src', 'zod'))).toBe(false)
      const two = await cli(['generate', '-g', 'er', '-g', 'zod'])
      expect(Exit.isSuccess(two.exit)).toBe(true)
      // In the order the schema declares them, whichever was named first.
      expect(two.out).toBe(
        [
          '⚡️ Ran 2 generators',
          `   Schema: ${path.join(dir, 'prisma', 'schema.prisma')}`,
          '   ✓ Hekireki-Zod to src/zod',
          '   ✓ Hekireki-ER to docs/er.md',
        ].join('\n'),
      )
    })

    it('prints the report and fails when a generator fails', async () => {
      const dir = tmp()
      const schema = path.join(dir, 'schema.prisma')
      writeFileSync(
        schema,
        'generator zod {\n  provider = "hekireki-zod"\n}\n\ngenerator er {\n  provider = "hekireki-er"\n  output   = "er.md"\n}\n\nmodel User {\n  id Int @id\n}\n',
      )
      // An output outside the working directory is shown whole.
      const { exit, out, err } = await cli(['generate', '--schema', schema])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(
        [
          '⚡️ Ran 2 generators, 1 failed',
          `   Schema: ${schema}`,
          '   ✗ Hekireki-Zod: output is required for Hekireki-Zod. Please specify output in your generator config.',
          `   ✓ Hekireki-ER to ${path.join(dir, 'er.md')}`,
        ].join('\n'),
      )
      expect(err).toBe('\nERROR\n  1 generator failed.')
      expect(existsSync(path.join(dir, 'er.md'))).toBe(true)
    })

    it('says what to add where the schema has no hekireki generator', async () => {
      const dir = tmp()
      writeFileSync(path.join(dir, 'schema.prisma'), 'model User {\n  id Int @id\n}\n')
      process.chdir(dir)
      const { exit, out, err } = await cli(['generate'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe('')
      expect(err).toBe(
        `\nERROR\n  No hekireki generator to run in ${path.join(dir, 'schema.prisma')}.\n   Add a generator block whose provider is one of hekireki's, such as "hekireki-zod": the README lists them.`,
      )
    })

    it('names the block --generator asks for that the schema does not declare', async () => {
      const dir = tmp()
      mkdirSync(path.join(dir, 'prisma'))
      writeFileSync(path.join(dir, 'prisma', 'schema.prisma'), GENERATE_SCHEMA)
      process.chdir(dir)
      const { exit, out, err } = await cli(['generate', '-g', 'Hekireki-Zod'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe('')
      expect(err).toBe(
        `\nERROR\n  No generator named "Hekireki-Zod" in ${path.join(dir, 'prisma', 'schema.prisma')}.\n   The schema declares: client, zod, er.`,
      )
      expect(existsSync(path.join(dir, 'src'))).toBe(false)
    })

    it('reports a missing explicit schema, and where it looked when none is named', async () => {
      const dir = tmp()
      process.chdir(dir)
      const named = await cli(['generate', '--schema', 'nope.prisma'])
      expect(Exit.isFailure(named.exit)).toBe(true)
      expect(named.out).toBe('')
      expect(named.err).toBe(
        '\nERROR\n  Schema not found: nope.prisma\n   Check the path passed to --schema.',
      )
      const unnamed = await cli(['generate'])
      expect(Exit.isFailure(unnamed.exit)).toBe(true)
      expect(unnamed.out).toBe(GENERATE_HELP)
      expect(unnamed.err).toBe(
        '\nERROR\n  No Prisma schema found (looked for `schema` in prisma.config.ts, then prisma/schema.prisma, schema.prisma).\n   Pass --schema <path> to point at your schema.prisma or a directory of .prisma files.',
      )
    })
  })

  describe('resolveSchemaPath', () => {
    // Both failures carry the same sentence; only one of them also asks for the usage block.
    const resolve = (explicit: string | null) =>
      Effect.runPromise(
        Effect.provide(
          Effect.match(resolveSchemaPath(explicit, ['hekireki', 'studio']), {
            onSuccess: (value) => ({ ok: true, value }) as const,
            onFailure: (error) =>
              ({
                ok: false,
                help: error instanceof CliError.ShowHelp,
                error: userMessageOf(error),
              }) as const,
          }),
          NodeFileSystem.layer,
        ),
      )

    it('uses the explicit path when it exists', async () => {
      const dir = tmp()
      const file = path.join(dir, 'db.prisma')
      writeFileSync(file, '')
      expect(await resolve(file)).toStrictEqual({ ok: true, value: file })
    })

    it('falls back to schema.prisma when there is no prisma/ directory', async () => {
      const dir = tmp()
      process.chdir(dir)
      writeFileSync(path.join(dir, 'schema.prisma'), '')
      expect(await resolve(null)).toStrictEqual({ ok: true, value: 'schema.prisma' })
    })

    it('takes a directory of .prisma files, not only a file', async () => {
      const dir = tmp()
      process.chdir(dir)
      mkdirSync(path.join(dir, 'prisma'))
      writeFileSync(path.join(dir, 'prisma', 'base.prisma'), '')
      expect(await resolve('prisma')).toStrictEqual({ ok: true, value: 'prisma' })
    })

    it('names the path that is not there, without the usage block', async () => {
      expect(await resolve('/nowhere/schema.prisma')).toStrictEqual({
        ok: false,
        help: false,
        error: 'Schema not found: /nowhere/schema.prisma\n   Check the path passed to --schema.',
      })
    })

    it('asks for the usage block when nothing was typed and nothing was found', async () => {
      process.chdir(tmp())
      expect(await resolve(null)).toStrictEqual({ ok: false, help: true, error: NO_SCHEMA })
    })

    it('prefers prisma/schema.prisma when both exist', async () => {
      const dir = tmp()
      process.chdir(dir)
      writeFileSync(path.join(dir, 'schema.prisma'), '')
      mkdirSync(path.join(dir, 'prisma'))
      writeFileSync(path.join(dir, 'prisma', 'schema.prisma'), '')
      expect(await resolve(null)).toStrictEqual({ ok: true, value: 'prisma/schema.prisma' })
    })
  })

  describe('studioBanner', () => {
    it('describes a connected database', () => {
      expect(
        studioBanner({
          port: 5555,
          schemaPath: 'prisma/schema.prisma',
          error: null,
          database: { connected: true, dialect: 'sqlite', url: 'file:./dev.db', error: null },
        }),
      ).toBe(
        `⚡️ Hekireki Studio started at http://localhost:5555\n   Schema: ${path.resolve('prisma/schema.prisma')} (watching for changes)\n   Database: sqlite file:./dev.db`,
      )
    })

    it('explains a missing database and a broken schema', () => {
      expect(
        studioBanner({
          port: 3000,
          schemaPath: '/tmp/schema.prisma',
          error: 'error: boom',
          database: { connected: false, dialect: null, url: null, error: 'No database URL found.' },
        }),
      ).toBe(
        '⚡️ Hekireki Studio started at http://localhost:3000\n   Schema: /tmp/schema.prisma (watching for changes)\n   Database: not connected (schema only)\n   No database URL found.\n   Schema has errors, fix them and Studio will reload:\nerror: boom',
      )
    })
  })

  describe('hekireki seed, the command line itself', () => {
    it.each([
      [
        ['seed', '--count', 'abc'],
        'Invalid value for flag --count: "abc". Expected a string representing a finite number',
      ],
      [['seed', '--count', '1.5'], 'Invalid value for flag --count: "1.5". Expected an integer'],
      [
        ['seed', '--count', '-1'],
        'Invalid value for flag --count: "-1". Expected: Schema validation failed: Expected a value greater than or equal to 0',
      ],
      [['seed', '--seed', '1.5'], 'Invalid value for flag --seed: "1.5". Expected an integer'],
      [['seed', '--nope'], 'Unrecognized flag: --nope in command hekireki seed'],
      [['seed', 'extra'], 'Unexpected positional argument: "extra"'],
      [['seed', '--sql'], 'Missing value for flag --sql. Expected: seed.sql'],
      [['seed', '--locale'], 'Missing value for flag --locale. Expected: ja,en'],
    ])('rejects %j while reading the command line: %s', async (args, message) => {
      const { exit, out, err } = await cli(args)
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(SEED_HELP)
      expect(err).toBe(`\nERROR\n  ${message}`)
    })

    it('refuses a negative count before anything is generated', async () => {
      const dir = tmp()
      writeFileSync(
        path.join(dir, 'schema.prisma'),
        'datasource db {\n  provider = "sqlite"\n}\n\nmodel User {\n  id Int @id @default(autoincrement())\n}\n',
      )
      process.chdir(dir)
      const { exit, out, err } = await cli(['seed', '--count', '-1', '--sql', 'out.sql'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(SEED_HELP)
      expect(err).toBe(
        '\nERROR\n  Invalid value for flag --count: "-1". Expected: Schema validation failed: Expected a value greater than or equal to 0',
      )
      expect(existsSync(path.join(dir, 'out.sql'))).toBe(false)
    })

    it('renders the same document for `seed help` and `seed --help`', async () => {
      const viaHelp = await cli(['seed', 'help'])
      expect(viaHelp.out).toBe(SEED_HELP)
      expect(viaHelp.err).toBe('\nERROR\n  Unexpected positional argument: "help"')
    })

    it('writes the SQL script through the command line with the short flags, no database needed', async () => {
      const dir = tmp()
      writeFileSync(
        path.join(dir, 'schema.prisma'),
        'datasource db {\n  provider = "postgresql"\n}\n\nmodel User {\n  id    Int    @id @default(autoincrement())\n  email String @unique\n}\n',
      )
      writeFileSync(path.join(dir, 'hekireki.config.ts'), 'export default { seed: 3, count: 4 }\n')
      process.chdir(dir)
      const { exit, out, err } = await cli([
        'seed',
        '-s',
        'schema.prisma',
        '-n',
        '2',
        '-l',
        'ja',
        '--sql',
        'out/seed.sql',
      ])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(
        [
          '⚡️ Seeded 2 rows (seed 3, locale ja)',
          `   Schema: ${path.join(dir, 'schema.prisma')}`,
          `   Config: ${path.join(dir, 'hekireki.config.ts')}`,
          `   SQL: ${path.join(dir, 'out', 'seed.sql')}`,
          '   User       2 rows',
        ].join('\n'),
      )
      expect(err).toBe('')
      const script = `-- Generated by hekireki seed (seed 3, locale ja)
-- User: 2
BEGIN;
INSERT INTO "User" ("id", "email") VALUES
  (1, 'l7nfeo.gevkep@i.softbank.jp'),
  (2, 'gqaprj_fezn5c@docomo.ne.jp');
SELECT setval(pg_get_serial_sequence('"User"', 'id'), COALESCE((SELECT MAX("id") FROM "User"), 0) + 1, false);
COMMIT;
`
      expect(readFileSync(path.join(dir, 'out', 'seed.sql'), 'utf8')).toBe(script)
      // The same command line writes the same script.
      await cli(['seed', '-s', 'schema.prisma', '-n', '2', '-l', 'ja', '--sql', 'out/again.sql'])
      expect(readFileSync(path.join(dir, 'out', 'again.sql'), 'utf8')).toBe(script)
    })
  })

  describe('hekireki migrate check', () => {
    const SCHEMA = `datasource db {
  provider = "sqlite"
}

model User {
  id    Int    @id
  email String @unique
  name  String
}
`

    function project(rows: string) {
      const dir = tmp()
      writeFileSync(path.join(dir, 'schema.prisma'), SCHEMA)
      const db = new DatabaseSync(path.join(dir, 'dev.db'))
      db.exec(
        `CREATE TABLE "User" ("id" INTEGER NOT NULL PRIMARY KEY, "email" TEXT NOT NULL, "name" TEXT); ${rows}`,
      )
      db.close()
      process.chdir(dir)
      return dir
    }

    it('documents its flags, and `migrate` lists it', async () => {
      const { exit, out, err } = await cli(['migrate', 'check', '--help'])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(CHECK_HELP)
      expect(err).toBe('')
      const migrate = await cli(['migrate', '--help'])
      expect(migrate.out).toBe(MIGRATE_HELP)
      const viaHelp = await cli(['migrate', 'check', 'help'])
      expect(viaHelp.out).toBe(CHECK_HELP)
      expect(viaHelp.err).toBe('\nERROR\n  Unexpected positional argument: "help"')
    })

    it('rejects a database URL it has no driver for', async () => {
      const { exit, out, err } = await cli(['migrate', 'check', '--url', 'mongodb://localhost/app'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(CHECK_HELP)
      expect(err).toBe(
        `\nERROR\n  Invalid value for flag --url: "mongodb://localhost/app". ${NOT_A_URL}`,
      )
    })

    it('prints the report and fails when rows block the migration', async () => {
      const dir = project(
        `INSERT INTO "User" VALUES (1, 'a@example.com', NULL), (2, 'a@example.com', 'Bo');`,
      )
      const { exit, out, err } = await cli(['migrate', 'check', '-u', 'file:./dev.db'])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe(
        [
          '⚡️ Migration check: 2 blocking problems',
          `   Schema: ${path.join(dir, 'schema.prisma')}`,
          '   Database: sqlite file:./dev.db',
          "   Checks: 0 passed, 3 already guaranteed by the database's constraints",
          '',
          '   Blocking: the migration fails on these rows, or leaves them inconsistent',
          '   ✗ User.name   column becomes NOT NULL  1 NULL row',
          '     Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
          '   ✗ User.email  unique                   1 duplicate group',
          '     Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
        ].join('\n'),
      )
      expect(err).toBe(
        '\nERROR\n  2 blocking problems in the data: fix the rows, or decide what becomes of them on the Migrate page of hekireki studio, before migrating.',
      )
    })

    it('takes the decisions Studio kept beside the schema, and plan writes them as SQL', async () => {
      const dir = project(
        `INSERT INTO "User" VALUES (1, 'a@example.com', NULL), (2, 'a@example.com', 'Bo');`,
      )
      mkdirSync(path.join(dir, '.hekireki'))
      writeFileSync(
        path.join(dir, '.hekireki', 'migrate.json'),
        JSON.stringify({
          decisions: [
            {
              kind: 'not-null',
              modelName: 'User',
              field: 'name',
              choice: 'value',
              value: 'unknown',
            },
            {
              kind: 'unique',
              modelName: 'User',
              field: 'email',
              choice: 'keep-last-delete',
              value: null,
            },
          ],
        }),
      )
      const report = [
        '⚡️ Migration check: the data is ready for this schema (5 checks)',
        `   Schema: ${path.join(dir, 'schema.prisma')}`,
        '   Database: sqlite file:./dev.db',
        "   Checks: 5 passed, 0 already guaranteed by the database's constraints",
        '',
        '   Fixes from .hekireki/migrate.json, counted in: the checks read the rows as they leave them',
        '   ✓ User.name   NULLs set to "unknown"                               1 row',
        '   ✓ User.email  duplicates: the last by id kept, the others deleted  1 row',
        '   `hekireki migrate plan` writes them as SQL to run before the migration.',
      ].join('\n')
      const advice = [
        '   Put it at the top of the migration Prisma writes for the schema (`prisma migrate dev --create-only` writes one to edit), or pass that migration with --migration.',
        '   Prisma runs a migration a statement at a time, with no transaction around it: if a statement fails, the ones before it, the fixes included, stay done.',
        '   The check counted the rows as they were when it ran. Rows written since are not in it: stop what writes to these tables while the plan runs, or run `hekireki migrate check` again right before it.',
        '   It deletes rows, drops what holds them or writes over values, and nothing here undoes a statement that has run: take a backup before it.',
      ].join('\n')
      const sql = `-- hekireki migrate plan

UPDATE "User" SET "name" = 'unknown' WHERE "name" IS NULL;

DELETE FROM "User" WHERE "id" IN (SELECT "id" FROM (SELECT "id", "email", ROW_NUMBER() OVER (PARTITION BY "email" ORDER BY "id" DESC) AS "hk_rank" FROM "User") AS "hk_ranked" WHERE "hk_rank" > 1 AND "email" IS NOT NULL);`
      const checked = await cli(['migrate', 'check', '-u', 'file:./dev.db'])
      expect(Exit.isSuccess(checked.exit)).toBe(true)
      expect(checked.out).toBe(report)
      expect(checked.err).toBe('')
      const planned = await cli(['migrate', 'plan', '-u', 'file:./dev.db'])
      expect(Exit.isSuccess(planned.exit)).toBe(true)
      // stdout is the SQL alone, to redirect into a file; what to know about it goes to stderr.
      expect(planned.out).toBe(sql)
      expect(planned.err).toBe(advice)
      const written = await cli(['migrate', 'plan', '-u', 'file:./dev.db', '-o', 'out/fixes.sql'])
      expect(Exit.isSuccess(written.exit)).toBe(true)
      expect(written.out).toBe(
        `${report}\n\n   Plan: ${path.join(dir, 'out', 'fixes.sql')}\n${advice}`,
      )
      expect(written.err).toBe('')
      expect(readFileSync(path.join(dir, 'out', 'fixes.sql'), 'utf8')).toBe(`${sql}\n`)
      // Nothing reached the database: the plan is for the migration to run.
      const db = new DatabaseSync(path.join(dir, 'dev.db'))
      expect({
        ...db.prepare('SELECT COUNT(*) AS n FROM "User" WHERE "name" IS NULL').get(),
      }).toStrictEqual({ n: 1 })
      db.close()
    })

    it('reads the decisions named by --decisions, and says what in them does not fit', async () => {
      const dir = project(`INSERT INTO "User" VALUES (1, 'a@example.com', 'Al');`)
      writeFileSync(
        path.join(dir, 'decisions.json'),
        JSON.stringify({
          decisions: [
            { kind: 'not-null', modelName: 'User', field: 'nmae', choice: 'value', value: 'x' },
          ],
        }),
      )
      const { exit, out, err } = await cli([
        'migrate',
        'check',
        '-u',
        'file:./dev.db',
        '-d',
        'decisions.json',
      ])
      expect(Exit.isFailure(exit)).toBe(true)
      expect(out).toBe('')
      expect(err).toBe(
        `\nERROR\n  The decisions in ${path.join(dir, 'decisions.json')} do not fit the schema and the database:\n   User.nmae: User has no field nmae.\n   Decide them again on the Migrate page of hekireki studio.`,
      )
      const typo = await cli(['migrate', 'check', '-u', 'file:./dev.db', '--timeout', 'soon'])
      expect(Exit.isFailure(typo.exit)).toBe(true)
      expect(typo.out).toBe(CHECK_HELP)
      expect(typo.err).toBe(
        '\nERROR\n  Invalid value for flag --timeout: "soon". Expected a string representing a finite number',
      )
      // A limit of zero or less is refused before any database is reached.
      const zero = await cli(['migrate', 'check', '-u', 'file:./dev.db', '--timeout', '0'])
      expect(Exit.isFailure(zero.exit)).toBe(true)
      expect(zero.out).toBe(CHECK_HELP)
      expect(zero.err).toBe(
        '\nERROR\n  Invalid value for flag --timeout: "0". Expected: Schema validation failed: Expected a value greater than or equal to 1',
      )
      const negative = await cli(['migrate', 'check', '-u', 'file:./dev.db', '--timeout', '-5'])
      expect(Exit.isFailure(negative.exit)).toBe(true)
      expect(negative.out).toBe(CHECK_HELP)
      expect(negative.err).toBe(
        '\nERROR\n  Invalid value for flag --timeout: "-5". Expected: Schema validation failed: Expected a value greater than or equal to 1',
      )
    })

    it('documents plan, and migrate lists both', async () => {
      const { exit, out, err } = await cli(['migrate', 'plan', '--help'])
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(out).toBe(PLAN_HELP)
      expect(err).toBe('')
      const migrate = await cli(['migrate', '--help'])
      expect(migrate.out).toBe(MIGRATE_HELP)
    })

    it('passes, with JSON on stdout, when the rows fit the schema', async () => {
      const dir = project(
        `INSERT INTO "User" VALUES (1, 'a@example.com', 'Al'), (2, 'b@example.com', 'Bo');`,
      )
      const { exit, out } = await cli(['migrate', 'check', '--url', 'file:./dev.db', '--json'])
      expect(Exit.isSuccess(exit)).toBe(true)
      const report: unknown = JSON.parse(out)
      expect(report).toStrictEqual({
        ok: true,
        summary: {
          blocking: 0,
          warning: 0,
          failed: 0,
          passed: 2,
          guaranteed: 3,
          fixes: 0,
          ok: true,
        },
        schema: path.join(dir, 'schema.prisma'),
        decisions: path.join(dir, '.hekireki', 'migrate.json'),
        database: {
          dialect: 'sqlite',
          url: 'file:./dev.db',
          mariadb: false,
          cockroach: false,
        },
        added: [],
        fixes: [],
        renames: [],
        previews: [],
        plan: '-- hekireki migrate plan\n',
        checks: [
          {
            kind: 'not-null',
            severity: 'blocking',
            model: 'User',
            subject: 'User.id',
            what: 'NOT NULL',
            unit: 'NULL row',
            hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
            guaranteed: true,
            status: 'guaranteed',
            count: 0,
            error: null,
            facts: {
              model: 'User',
              field: 'id',
              subject: 'User.id',
              what: 'NOT NULL',
              type: 'Int',
            },
            suggestion: {
              choice: 'value',
              value: '0',
              reason: 'zero',
            },
            candidates: [],
            destinations: [],
            sql: 'SELECT COUNT(*) AS "count" FROM "User" WHERE "id" IS NULL',
            params: [],
          },
          {
            kind: 'not-null',
            severity: 'blocking',
            model: 'User',
            subject: 'User.email',
            what: 'NOT NULL',
            unit: 'NULL row',
            hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
            guaranteed: true,
            status: 'guaranteed',
            count: 0,
            error: null,
            facts: {
              model: 'User',
              field: 'email',
              subject: 'User.email',
              what: 'NOT NULL',
              type: 'String',
            },
            suggestion: {
              choice: 'sql',
              value: '\'email-\' || "id"',
              reason: 'from-key',
            },
            candidates: [],
            destinations: [],
            sql: 'SELECT COUNT(*) AS "count" FROM "User" WHERE "email" IS NULL',
            params: [],
          },
          {
            kind: 'not-null',
            severity: 'blocking',
            model: 'User',
            subject: 'User.name',
            what: 'column becomes NOT NULL',
            unit: 'NULL row',
            hint: 'Fill the NULLs before the column becomes NOT NULL, or say what fills them on the Migrate page of hekireki studio; a @default does not fill rows already there.',
            guaranteed: false,
            status: 'passed',
            count: 0,
            error: null,
            facts: {
              model: 'User',
              field: 'name',
              subject: 'User.name',
              what: 'column becomes NOT NULL',
              type: 'String',
            },
            suggestion: {
              choice: 'value',
              value: '',
              reason: 'empty-string',
            },
            candidates: [],
            destinations: [],
            sql: 'SELECT COUNT(*) AS "count" FROM "User" WHERE "name" IS NULL',
            params: [],
          },
          {
            kind: 'unique',
            severity: 'blocking',
            model: 'User',
            subject: 'User.id',
            what: 'unique',
            unit: 'duplicate group',
            hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
            guaranteed: true,
            status: 'guaranteed',
            count: 0,
            error: null,
            facts: {
              model: 'User',
              field: 'id',
              subject: 'User.id',
              what: 'unique',
              fields: 'id',
            },
            suggestion: {
              choice: 'keep-first-delete',
              value: null,
              reason: 'first-by-key',
            },
            candidates: [],
            destinations: [],
            sql: 'SELECT COUNT(*) AS "count" FROM (SELECT 1 AS "one" FROM "User" WHERE "id" IS NOT NULL GROUP BY "id" HAVING COUNT(*) > 1) AS "duplicates"',
            params: [],
          },
          {
            kind: 'unique',
            severity: 'blocking',
            model: 'User',
            subject: 'User.email',
            what: 'unique',
            unit: 'duplicate group',
            hint: 'Merge or remove the duplicates before the constraint is created, or say which to keep on the Migrate page of hekireki studio.',
            guaranteed: false,
            status: 'passed',
            count: 0,
            error: null,
            facts: {
              model: 'User',
              field: 'email',
              subject: 'User.email',
              what: 'unique',
              fields: 'email',
            },
            suggestion: {
              choice: 'keep-first-delete',
              value: null,
              reason: 'first-by-key',
            },
            candidates: [],
            destinations: [],
            sql: 'SELECT COUNT(*) AS "count" FROM (SELECT 1 AS "one" FROM "User" WHERE "email" IS NOT NULL GROUP BY "email" HAVING COUNT(*) > 1) AS "duplicates"',
            params: [],
          },
        ],
      })
    })
  })
})
