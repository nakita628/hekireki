import path from 'node:path'

import { Console, Effect, Schema } from 'effect'
import { CliError, Command, Flag } from 'effect/cli'

import { version } from '../../package.json' with { type: 'json' }
import { DIALECT_SCHEMES, LIBSQL_SCHEMES } from '../constants/index.js'
import { exists } from '../file/index.js'
import { DEFAULT_SCHEMA_PATHS, prismaSchemaPath } from '../schema/path.js'
import { DEFAULT_PORT } from '../studio/api/constants/index.js'
import { ServerListenError } from '../studio/api/errors/index.js'

const COMMAND_NAME = 'hekireki'

const STATIC_DIR = path.resolve(import.meta.dirname, '../studio')

// Checked while the command line is read, so a URL Studio has no driver for is answered by this
// sentence rather than by whatever the driver says. The schemes are the ones that name a dialect
// and those a libSQL server (Turso, sqld) answers on, as src/constants/database.ts lists them.
const URL_SCHEMES = [...Object.values(DIALECT_SCHEMES).flat(), ...LIBSQL_SCHEMES]
const DatabaseUrl = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(new RegExp(`^(?:${URL_SCHEMES.join('|')}):`, 'u'), {
      message:
        'a postgres://, postgresql://, mysql://, file: or libsql:// connection string (http(s):// or ws(s):// for a libSQL server)',
    }),
  ),
)

/**
 * The explicit schema when it exists, else the one Prisma itself reads: the `schema` of
 * prisma.config.ts, then the first default path that exists.
 *
 * A path that was typed out and is not there names itself, and the usage block would only bury
 * it. Nothing typed and nothing found is the other case — the command was run somewhere without
 * a schema — and there the usage block is the answer.
 */
export function resolveSchemaPath(explicit: string | null, commandPath: readonly string[]) {
  return Effect.gen(function* () {
    if (explicit !== null) {
      if (yield* exists(explicit)) return explicit
      return yield* new CliError.UserError({
        cause: `Schema not found: ${explicit}\n   Check the path passed to --schema.`,
      })
    }
    // What Prisma itself reads: the `schema` of prisma.config.ts, then its default paths.
    const found = yield* prismaSchemaPath('.')
    if (found !== null) return found
    return yield* new CliError.ShowHelp({
      commandPath: [...commandPath],
      errors: [
        new CliError.UserError({
          cause: `No Prisma schema found (looked for \`schema\` in prisma.config.ts, then ${DEFAULT_SCHEMA_PATHS.join(', ')}).\n   Pass --schema <path> to point at your schema.prisma or a directory of .prisma files.`,
        }),
      ],
    })
  })
}

export function studioBanner(options: {
  readonly port: number
  readonly schemaPath: string
  readonly error: string | null
  readonly database: {
    readonly connected: boolean
    readonly dialect: string | null
    readonly url: string | null
    readonly error: string | null
  }
}) {
  const lines = [
    `⚡️ Hekireki Studio started at http://localhost:${options.port}`,
    `   Schema: ${path.resolve(options.schemaPath)} (watching for changes)`,
    options.database.connected
      ? `   Database: ${options.database.dialect ?? ''} ${options.database.url ?? ''}`.trimEnd()
      : `   Database: not connected (schema only)\n   ${options.database.error ?? ''}`.trimEnd(),
    ...(options.error === null
      ? []
      : [`   Schema has errors, fix them and Studio will reload:\n${options.error}`]),
  ]
  return lines.join('\n')
}

// An integer in 1–65535, the same check `Config.Port` makes: a port no listener could bind is
// rejected while the command line is read.
const Port = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 }))

// A row count, as the `count` of hekireki.config.ts takes it: a negative one is rejected while the
// command line is read, before anything is generated.
const RowCount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

// A time limit in milliseconds: one of zero or less would reach the database as a value it refuses,
// or as no limit at all, where leaving the flag out is how to ask for none.
const Milliseconds = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

const studioFlags = {
  port: Flag.Int('port').pipe(
    Flag.withAlias('p'),
    Flag.withSchema(Port),
    Flag.withDescription(`Port to listen on (default: ${DEFAULT_PORT})`),
    Flag.withMetavar('port'),
    Flag.withDefault(DEFAULT_PORT),
  ),
  // `Flag.String`, not `Flag.Path`: the path primitive rewrites its value to an absolute one, and
  // this flag also takes a directory and reports a missing path in its own words.
  schema: Flag.String('schema').pipe(
    Flag.withAlias('s'),
    Flag.withDescription(
      `Path to schema.prisma or a directory of .prisma files (default: \`schema\` in prisma.config.ts, then ${DEFAULT_SCHEMA_PATHS.join(', then ')})`,
    ),
    Flag.withMetavar('schema.prisma|dir'),
    Flag.withDefault(null),
  ),
  url: Flag.String('url').pipe(
    Flag.withAlias('u'),
    Flag.withSchema(DatabaseUrl),
    Flag.withDescription(
      'Database connection URL for browsing and editing data (default: `url` in hekireki.config.ts, then the variable datasource.url names in prisma.config.ts or the schema, read from the environment or .env; DATABASE_URL when it names none)',
    ),
    Flag.withMetavar('connection-string'),
    Flag.withDefault(null),
  ),
}

// The server pulls in Hono, the Prisma schema engine and the database drivers, which `--help`,
// `--version` and a rejected command line must not pay for, so it is imported when it runs.
function runStudio(args: Command.Command.Config.Infer<typeof studioFlags>) {
  return Effect.gen(function* () {
    const schemaPath = yield* resolveSchemaPath(args.schema, [COMMAND_NAME, 'studio'])
    const { startStudioServer } = yield* Effect.promise(() => import('../studio/start.js'))
    const started = yield* startStudioServer({
      schemaPath,
      port: args.port,
      staticDir: STATIC_DIR,
      databaseUrl: args.url,
    }).pipe(
      Effect.mapError(
        (error) =>
          new CliError.UserError({
            cause:
              error instanceof ServerListenError && error.code === 'EADDRINUSE'
                ? `Port ${error.port} is already in use. Pass -p <port> to use another port.`
                : error.message,
          }),
      ),
    )
    yield* Console.log(
      studioBanner({
        port: args.port,
        schemaPath,
        error: started.snapshot.error,
        database: started.database,
      }),
    )
    yield* Effect.never
  }).pipe(Effect.scoped)
}

function studio() {
  return Command.make('studio', studioFlags, runStudio).pipe(
    Command.withDescription(
      'Open Hekireki Studio: ER diagram, docs, model data and SQL for a Prisma schema',
    ),
    Command.withExamples([
      {
        command: `${COMMAND_NAME} studio`,
        description: `Open ./${DEFAULT_SCHEMA_PATHS[0]}, with the database URL from .env`,
      },
      {
        command: `${COMMAND_NAME} studio --schema prisma/schema`,
        description: 'Read a multi-file schema: every .prisma file of the directory, together',
      },
      {
        command: `${COMMAND_NAME} studio --url file:./dev.db`,
        description:
          'Browse a SQLite file, resolved from the schema directory as Prisma resolves it',
      },
      {
        command: `${COMMAND_NAME} studio --url "libsql://app-org.turso.io?authToken=$TURSO_AUTH_TOKEN"`,
        description:
          'Browse a Turso database (or a libSQL server), through the project @libsql/client',
      },
      { command: `${COMMAND_NAME} studio -p 3000`, description: 'Listen on another port' },
    ]),
  )
}

const generateFlags = {
  schema: studioFlags.schema,
  generator: Flag.String('generator').pipe(
    Flag.withAlias('g'),
    Flag.withDescription(
      'Run only the generator block of this name; give the flag again for another (default: every block whose provider is a hekireki generator)',
    ),
    Flag.withMetavar('name'),
    Flag.atLeast(0),
  ),
}

// The generators pull in the Prisma schema engine and every target's templates, so they are
// imported when the command runs.
function runGenerateCommand(args: Command.Command.Config.Infer<typeof generateFlags>) {
  return Effect.gen(function* () {
    const schemaPath = yield* resolveSchemaPath(args.schema, [COMMAND_NAME, 'generate'])
    const { generateBanner, runGenerate } = yield* Effect.promise(
      () => import('../generate/index.js'),
    )
    const report = yield* runGenerate({
      schemaPath,
      cwd: process.cwd(),
      only: args.generator,
    }).pipe(Effect.mapError((error) => new CliError.UserError({ cause: error.message })))
    yield* Console.log(generateBanner(report, process.cwd()))
    const failed = report.generators.filter((generator) => generator.error !== null).length
    if (failed > 0) {
      yield* new CliError.UserError({
        cause: `${failed} generator${failed === 1 ? '' : 's'} failed.`,
      })
    }
  })
}

function generate() {
  return Command.make('generate', generateFlags, runGenerateCommand).pipe(
    Command.withDescription(
      "Run the schema's hekireki generators in this process, without `prisma generate`: each block whose provider is one of hekireki's, with the options Prisma would hand it",
    ),
    Command.withExamples([
      {
        command: `${COMMAND_NAME} generate`,
        description: `Run every hekireki generator block of ./${DEFAULT_SCHEMA_PATHS[0]}`,
      },
      {
        command: `${COMMAND_NAME} generate --schema prisma/schema`,
        description: 'Read a multi-file schema: every .prisma file of the directory, together',
      },
      {
        command: `${COMMAND_NAME} generate -g Hekireki-Zod -g Hekireki-ER`,
        description: 'Run two blocks by their names and leave the others',
      },
    ]),
  )
}

const seedFlags = {
  config: Flag.String('config').pipe(
    Flag.withAlias('c'),
    Flag.withDescription(
      'Path to the config, a TypeScript file (default: hekireki.config.ts in the working directory)',
    ),
    Flag.withMetavar('hekireki.config.ts'),
    Flag.withDefault(null),
  ),
  schema: Flag.String('schema').pipe(
    Flag.withAlias('s'),
    Flag.withDescription(
      `Path to schema.prisma or a directory of .prisma files (default: \`schema\` in hekireki.config.ts, then \`schema\` in prisma.config.ts, then ${DEFAULT_SCHEMA_PATHS.join(', then ')})`,
    ),
    Flag.withMetavar('schema.prisma|dir'),
    Flag.withDefault(null),
  ),
  url: Flag.String('url').pipe(
    Flag.withAlias('u'),
    Flag.withSchema(DatabaseUrl),
    Flag.withDescription(
      'Database connection URL to insert into (default: `url` in hekireki.config.ts, then the variable datasource.url names in prisma.config.ts or the schema, read from the environment or .env; DATABASE_URL when it names none)',
    ),
    Flag.withMetavar('connection-string'),
    Flag.withDefault(null),
  ),
  // Keyed `output`, as `runSeed` reads it.
  output: Flag.String('sql').pipe(
    Flag.withDescription('Write the rows to this SQL file instead of inserting them'),
    Flag.withMetavar('seed.sql'),
    Flag.withDefault(null),
  ),
  seed: Flag.Int('seed').pipe(
    Flag.withDescription(
      'The faker seed; the same seed always gives the same rows (left out: every run differs)',
    ),
    Flag.withMetavar('n'),
    Flag.withDefault(null),
  ),
  count: Flag.Int('count').pipe(
    Flag.withAlias('n'),
    Flag.withSchema(RowCount),
    Flag.withDescription(
      'Rows for every faker model, over the per-model counts of the config; models given as data keep their rows (left out: the config decides, and only the configured models are seeded)',
    ),
    Flag.withMetavar('rows'),
    Flag.withDefault(null),
  ),
  locale: Flag.String('locale').pipe(
    Flag.withAlias('l'),
    Flag.withDescription(
      "Faker locale, or a comma-separated list tried in order (left out: faker's English)",
    ),
    Flag.withMetavar('ja,en'),
    Flag.withDefault(null),
  ),
  reset: Flag.Boolean('reset').pipe(
    Flag.withDescription('Delete every row of the seeded tables before inserting'),
    Flag.withDefault(false),
  ),
}

// The seeder pulls in faker with every locale, the Prisma schema engine and the database drivers,
// so it is imported when it runs.
function runSeedCommand(args: Command.Command.Config.Infer<typeof seedFlags>) {
  return Effect.gen(function* () {
    const { runSeed, seedBanner } = yield* Effect.promise(() => import('../seed/run.js'))
    const report = yield* runSeed(args, process.cwd()).pipe(
      Effect.mapError((error) => new CliError.UserError({ cause: error.message })),
    )
    yield* Console.log(seedBanner(report))
  })
}

function seed() {
  return Command.make('seed', seedFlags, runSeedCommand).pipe(
    Command.withDescription(
      'Fill the database with faker rows that follow the schema: relations, enums, unique keys and date ranges',
    ),
    Command.withExamples([
      {
        command: `${COMMAND_NAME} seed`,
        description: 'Read hekireki.config.ts and insert into the database named by DATABASE_URL',
      },
      {
        command: `${COMMAND_NAME} seed --sql prisma/seed.sql`,
        description: 'Write the same rows as a SQL script instead of inserting them',
      },
      {
        command: `${COMMAND_NAME} seed --reset --seed 7 --count 100`,
        description: 'Empty the seeded tables first, then insert 100 rows per model from seed 7',
      },
      {
        command: `${COMMAND_NAME} seed --locale ja`,
        description: 'Japanese names, addresses and text',
      },
    ]),
  )
}

const migrateCheckFlags = {
  schema: Flag.String('schema').pipe(
    Flag.withAlias('s'),
    Flag.withDescription(
      `Path to the schema about to be migrated: schema.prisma or a directory of .prisma files (default: \`schema\` in prisma.config.ts, then ${DEFAULT_SCHEMA_PATHS.join(', then ')})`,
    ),
    Flag.withMetavar('schema.prisma|dir'),
    Flag.withDefault(null),
  ),
  url: Flag.String('url').pipe(
    Flag.withAlias('u'),
    Flag.withSchema(DatabaseUrl),
    Flag.withDescription(
      'Database connection URL to check, read only (default: `url` in hekireki.config.ts, then the variable datasource.url names in prisma.config.ts or the schema, read from the environment or .env; DATABASE_URL when it names none)',
    ),
    Flag.withMetavar('connection-string'),
    Flag.withDefault(null),
  ),
  decisions: Flag.String('decisions').pipe(
    Flag.withAlias('d'),
    Flag.withDescription(
      'Path to the decisions made on the Migrate page of `hekireki studio`: what becomes of the rows that stand in the way (default: .hekireki/migrate.json beside the schema)',
    ),
    Flag.withMetavar('migrate.json'),
    Flag.withDefault(null),
  ),
  timeout: Flag.Int('timeout').pipe(
    Flag.withSchema(Milliseconds),
    Flag.withDescription(
      'How long one query may run, in milliseconds, on PostgreSQL and MySQL (default: no limit)',
    ),
    Flag.withMetavar('ms'),
    Flag.withDefault(null),
  ),
  json: Flag.Boolean('json').pipe(
    Flag.withDescription('Print the report as JSON, every check with its count and SQL'),
    Flag.withDefault(false),
  ),
}

/** Why the data is not ready, as the command fails with it. */
function notReady(summary: { readonly blocking: number; readonly failed: number }) {
  return summary.blocking > 0
    ? `${summary.blocking} blocking problem${summary.blocking === 1 ? '' : 's'} in the data: fix the rows, or decide what becomes of them on the Migrate page of hekireki studio, before migrating.`
    : `${summary.failed} check${summary.failed === 1 ? '' : 's'} could not run.`
}

// The check pulls in the Prisma schema engine and the database drivers, so it is imported when it runs.
function runMigrateCheckCommand(args: Command.Command.Config.Infer<typeof migrateCheckFlags>) {
  return Effect.gen(function* () {
    const schemaPath = yield* resolveSchemaPath(args.schema, [COMMAND_NAME, 'migrate', 'check'])
    const { checkBanner, checkJson, runMigrateCheck, summarize } = yield* Effect.promise(
      () => import('../migrate/index.js'),
    )
    const report = yield* runMigrateCheck({
      ...args,
      schemaPath,
      cwd: process.cwd(),
    }).pipe(Effect.mapError((error) => new CliError.UserError({ cause: error.message })))
    yield* Console.log(args.json ? checkJson(report) : checkBanner(report))
    const summary = summarize(report)
    if (!summary.ok) yield* new CliError.UserError({ cause: notReady(summary) })
  })
}

function migrateCheck() {
  return Command.make('check', migrateCheckFlags, runMigrateCheckCommand).pipe(
    Command.withDescription(
      'Check the rows of the database against the schema about to be migrated: NULLs in a column turning required, duplicates under a new unique key, orphans of a foreign key, values an enum drops, and the data a dropped table or column takes with it. Read only; fails when something blocks.',
    ),
    Command.withExamples([
      {
        command: `${COMMAND_NAME} migrate check`,
        description: 'Check the edited schema against the database named by DATABASE_URL',
      },
      {
        command: `${COMMAND_NAME} migrate check --url postgresql://readonly@prod/app`,
        description: 'Check the production data before `prisma migrate deploy` runs on it',
      },
      {
        command: `${COMMAND_NAME} migrate check --json`,
        description: 'A report for CI: every check, its count and the SQL that counted it',
      },
      {
        command: `${COMMAND_NAME} migrate check --timeout 30000`,
        description: 'Stop any query that runs longer than 30 seconds',
      },
    ]),
  )
}

const migratePlanFlags = {
  schema: migrateCheckFlags.schema,
  url: migrateCheckFlags.url,
  decisions: migrateCheckFlags.decisions,
  timeout: migrateCheckFlags.timeout,
  migration: Flag.String('migration').pipe(
    Flag.withAlias('m'),
    Flag.withDescription(
      "The migration.sql Prisma wrote for the schema (`prisma migrate dev --create-only`): the plan is then the whole migration, the fixes first and what the migration itself has to do written into Prisma's statements",
    ),
    Flag.withMetavar('migration.sql'),
    Flag.withDefault(null),
  ),
  batch: Flag.Int('batch').pipe(
    Flag.withDescription(
      'Run a fix over more rows than this that many at a time, one statement after another, so none holds its locks for the whole table (default: every fix in one statement; no effect inside the one DO block of PostgreSQL)',
    ),
    Flag.withMetavar('rows'),
    Flag.withDefault(null),
  ),
  output: Flag.String('output').pipe(
    Flag.withAlias('o'),
    Flag.withDescription(
      'Write the SQL to this file and print the report (default: the SQL to stdout)',
    ),
    Flag.withMetavar('fixes.sql'),
    Flag.withDefault(null),
  ),
}

function runMigratePlanCommand(args: Command.Command.Config.Infer<typeof migratePlanFlags>) {
  return Effect.gen(function* () {
    const schemaPath = yield* resolveSchemaPath(args.schema, [COMMAND_NAME, 'migrate', 'plan'])
    const { checkBanner, planSql, readMigration, runMigrateCheck, summarize, writePlan } =
      yield* Effect.promise(() => import('../migrate/index.js'))
    const report = yield* runMigrateCheck({
      ...args,
      schemaPath,
      cwd: process.cwd(),
    }).pipe(Effect.mapError((error) => new CliError.UserError({ cause: error.message })))
    const migration =
      args.migration === null
        ? null
        : yield* readMigration(path.resolve(args.migration)).pipe(
            Effect.mapError((error) => new CliError.UserError({ cause: error.message })),
          )
    if (args.batch !== null && args.batch < 1) {
      yield* new CliError.UserError({ cause: '--batch takes a number of rows, 1 or more.' })
    }
    const { sql, errors, notes } = planSql(report, migration, args.batch)
    if (errors.length > 0) yield* new CliError.UserError({ cause: errors.join('\n') })
    const noted = notes.map((note) => `   ${note}`).join('\n')
    if (args.output === null) {
      // The SQL alone on stdout, to redirect into a file; what to know about it on stderr.
      yield* Console.log(sql.trimEnd())
      yield* Console.error(noted)
    } else {
      const file = path.resolve(args.output)
      yield* writePlan(sql, file).pipe(
        Effect.mapError((error) => new CliError.UserError({ cause: error.message })),
      )
      yield* Console.log(`${checkBanner(report)}\n\n   Plan: ${file}\n${noted}`)
    }
    const summary = summarize(report)
    if (!summary.ok) yield* new CliError.UserError({ cause: notReady(summary) })
  })
}

function migratePlan() {
  return Command.make('plan', migratePlanFlags, runMigratePlanCommand).pipe(
    Command.withDescription(
      'Write the fixes decided on the Migrate page of hekireki studio as SQL to run before the migration: the UPDATEs and DELETEs `migrate check` counted them by. With --migration, the whole migration Prisma wrote, the fixes first and the renames, conversions, fills and new enum members written into it. Reads the database, writes nothing to it; fails when something still blocks.',
    ),
    Command.withExamples([
      {
        command: `${COMMAND_NAME} migrate plan > fixes.sql`,
        description: 'The SQL on stdout, to paste at the top of the migration Prisma writes',
      },
      {
        command: `${COMMAND_NAME} migrate plan -o prisma/fixes.sql`,
        description: 'Write it to a file and print the report of the check',
      },
      {
        command: `${COMMAND_NAME} migrate plan -m prisma/migrations/20260915_rename/migration.sql -o prisma/migrations/20260915_rename/migration.sql`,
        description:
          'Rewrite the migration Prisma wrote: the fixes first, renames, conversions and fills in its statements',
      },
      {
        command: `${COMMAND_NAME} migrate plan --batch 10000 -o prisma/fixes.sql`,
        description:
          'On a large table in use: a fix over more than 10000 rows runs 10000 at a time',
      },
    ]),
  )
}

function migrate() {
  return Command.make('migrate').pipe(
    Command.withDescription('Data checks and fixes for a schema migration'),
    Command.withSubcommands([migrateCheck(), migratePlan()]),
  )
}

function cli() {
  return Command.make(COMMAND_NAME).pipe(
    Command.withDescription('⚡️ Prisma schema tools'),
    Command.withSubcommands([generate(), studio(), seed(), migrate()]),
  )
}

/** The `hekireki` command line, run with the arguments the `Stdio` service supplies. */
export function hekireki() {
  return Command.run(cli(), { version })
}
