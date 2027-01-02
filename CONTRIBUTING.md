# Contributing to Hekireki

Thank you for considering a contribution! Hekireki generates validation schemas, ORM models, and ER diagrams from Prisma schemas across multiple languages, so contributions range from one-line bug fixes to entirely new generator targets. This guide explains how we'd like you to contribute.

## Ways to contribute

- **Bug reports** — use the [Bug Report template](https://github.com/nakita628/hekireki/issues/new?template=bug-report.md). A minimal `schema.prisma` that reproduces the problem plus the actual/expected generated output is the fastest path to a fix.
- **Feature requests** — use the [Feature Request template](https://github.com/nakita628/hekireki/issues/new?template=feature-request.md). For anything that changes generated output or adds a public option, please open an issue **before** writing code so we can agree on the design.
- **Bug-fix PRs** — small, focused fixes can go straight to a PR.
- **Docs** — README examples must work as-is when copy-pasted; fixes to stale examples are always welcome.
- **New generator targets** — see [Adding a new generator](#adding-a-new-generator) below. Always start with an issue.

## Development setup

Requirements: **Node.js 22.13+** and **pnpm 11** (`corepack enable` is the easiest way). 22.13 is the first 22.x with `node:sqlite` unflagged, which the tests and Studio's SQLite use. The published package asks only for what Prisma asks for (`engines` in `packages/hekireki/package.json`), so a generator still runs on Node.js 20.19.

```bash
git clone https://github.com/nakita628/hekireki.git
cd hekireki
pnpm install
```

Lint, tests, and coverage always run **from the repo root**:

```bash
pnpm check            # `pnpm check:code`, then `pnpm lint`
pnpm check:code       # format, oxlint and type checks of every workspace — what the Test workflow runs
pnpm lint             # the seven linters below in one go — what the Lint workflow runs
pnpm lint:md          # markdownlint over the repository's Markdown
pnpm lint:text        # textlint: the spelling of product names (Prisma, PostgreSQL, Node.js, ...)
pnpm lint:spell       # cspell, British English plus .cspell/words.txt; add a real word there, fix a typo
pnpm lint:links       # every link from the Markdown to a file of the repository finds the file
pnpm lint:actions     # actionlint (syntax) and, when installed, zizmor (security) over .github/workflows
pnpm lint:typespec    # the @typespec/* packages resolve to one shared version, and typespeclint passes on main.tsp
pnpm lint:knip        # Knip: no file, export or dependency that nothing uses (knip.ts names the exceptions)
pnpm test             # unit tests (the `unit` project — vitest via vite-plus)
pnpm coverage         # unit tests with coverage; fails under the thresholds in packages/hekireki/vite.config.ts
pnpm lang             # build + language checks (the `lang` project)
```

Building the generators happens **inside the package**:

```bash
cd packages/hekireki
pnpm build            # build dist/ (tsdown)
```

Hekireki Studio runs from its sources with one command, without a build:

```bash
pnpm dev              # Studio on example/schema.prisma, at the URL it prints
```

An edit to the client shows in the open page; an edit to the API (`src/studio/api`) starts Studio again and reloads the page. `HEKIREKI_SCHEMA` opens another schema, a file or a directory given as an absolute path, and `HEKIREKI_DATABASE_URL` connects it to a database. To try the built CLI instead, run `pnpm studio`.

The test suite is split into two Vitest projects:

- **`unit`** — `packages/hekireki/src/**/*.test.ts`. Owns the byte-equality codegen contract (`toBe` / `toStrictEqual` exact matches). Needs no toolchain beyond Node. `src/core/example.test.ts` runs every generator on `example/schema.prisma` and compares against the committed `example/generated/` byte for byte, so a change to what a generator writes fails there until `pnpm example` refreshes the golden files and the diff is committed with the change. The golden files are written by `prisma generate` and the test runs `hekireki generate`, so it also holds the two to the same output.
- **`lang`** — `test/lang/*.test.ts`. Regenerates `test/harness/*` from `test/prisma/schema.prisma` and verifies the output against the **real** toolchains (currently Go, Rust, Python, Elixir, Ruby, PHP, TypeScript, C#, and Kotlin). This is what a string comparison cannot see: recursive struct embedding, bad column attributes, malformed associations.

Toolchains you don't have installed are skipped locally with a note — CI runs the full matrix, so you don't need every language installed to contribute. The C# check (`test/lang/efcore.test.ts`) also compares the generated EF Core model with the schema Prisma Migrate creates, on a PostgreSQL server you name with `HEKIREKI_EFCORE_PG` (a connection string without a database, such as `Host=localhost;Username=postgres;Password=postgres`); without it, those steps are skipped. The Kotlin check (`test/lang/exposed.test.ts`) does the same for the generated Exposed tables with Gradle and JDK 21, on the server named by `HEKIREKI_EXPOSED_PG` (a JDBC URL without a database, such as `jdbc:postgresql://localhost:5432/?user=postgres&password=postgres`). Run a single language with `pnpm exec vp test --project lang test/lang/gorm.test.ts`.

The libSQL driver (Turso) has a check of its own in `src/database/driver.test.ts`, run against the server `HEKIREKI_LIBSQL_URL` names and skipped without one: `docker run -p 8080:8080 ghcr.io/tursodatabase/libsql-server:v0.24.33`, then `HEKIREKI_LIBSQL_URL=http://127.0.0.1:8080 pnpm test`. The `Test` workflow runs it with the same image as a service.

`hekireki seed` has its own database-backed check, `test/db/seed.test.ts`, run by the `Seed DB` workflow against PostgreSQL and MySQL service containers. Locally, `docker compose -f examples/compose.yaml up -d` starts them (with the CockroachDB and MariaDB the migration tests also use), and the test reads their URLs from `HEKIREKI_SEED_PG` and `HEKIREKI_SEED_MYSQL` (`postgresql://postgres:postgres@localhost:5432/seed`, `mysql://root:root@localhost:3306/seed`); without them it skips. The projects it runs are `examples/postgresql` and `examples/mysql` (see `examples/README.md`): `schema.prisma` with the `prisma-client` and `hekireki-seed` generators, the schema module the latter writes (the client is generated by the test and not committed), and a typed `hekireki.config.ts` whose `url` names the compose database. The test regenerates both, creates the tables with `prisma db push`, seeds through the built CLI with that config (the banner must say the rows went through the generated Prisma Client, with the `@prisma/adapter-pg` / `@prisma/adapter-mariadb` devDependencies), and checks every foreign key, the one-to-one and unique constraints, the mapped enum values, the PostgreSQL sequences and the `--sql` script variant. `test/db/migrate.test.ts` runs the built `hekireki migrate check` on the same two servers, in schemas or databases named for the run: tables `prisma db push` creates for an old schema, rows that break a new one (NULLs, duplicates, a removed enum member, orphans, values out of range or too long), the count of each, a pass once the rows are fixed, and every check guaranteed by the constraints Prisma creates for the new schema. It then holds each blocking check to Prisma Migrate itself: every problem alone in tables of its own, and the migration `prisma migrate diff --script` writes for the change has to fail on it and go through without it — on PostgreSQL inside a transaction that is always rolled back, on MySQL with a change that drops nothing. With every problem at once and a decision for each in a `.hekireki/migrate.json` passed with `--decisions`, the check has to pass, the rows `migrate plan` leaves have to be the ones the check previewed, and Prisma's migration has to go through after it. It never asks Prisma to lose data, so `--accept-data-loss` is not needed. The same suite runs on MariaDB, which `mysql://` reaches too and which converts text to numbers differently (the check tells the two apart), and on CockroachDB, named by `HEKIREKI_SEED_COCKROACH` (`postgresql://root@localhost:26257/defaultdb?sslmode=disable`), where the migration runs as `prisma migrate deploy` runs it there: a statement at a time, on a session with the settings Prisma's schema engine sends (the declarative schema changer off), in a database of its own, and with each change of a column's type under the declarative schema changer, as `hekireki migrate plan --migration` writes it, since CockroachDB refuses it otherwise whatever the rows (prisma/prisma#26864). `test/db/migrate-rewrite.test.ts` runs `hekireki migrate plan --migration` on SQLite (always) and on the same servers: a column renamed, a String turned Int with a conversion, an enum value mapped to a new member and a required column added and filled, written into the migration Prisma wrote; the whole of it has to run, `prisma migrate diff --exit-code` has to find no difference from the schema, and the rows have to be the ones the decisions asked for. It also deletes the duplicate of a tree of categories, whose `ON DELETE CASCADE` and `SET NULL` the check has to follow, and maps a key other tables follow with `ON UPDATE CASCADE` and `SET NULL`, which MySQL and MariaDB refuse for a table pointing at itself: the rows the check previews have to be the ones the database leaves after the plan, and where MySQL refuses, the plan has to fail as the check said. `test/db/migrate-scenarios.test.ts` is the same flow scenario by scenario, on every database: columns renamed and converted, required columns filled, enum values mapped to a member that stays and to one the migration adds, every fix at once with a cascade behind it, `@@map`ped names, a plain change of type with no decisions at all, a composite primary key with a composite foreign key cascading behind it, two tables that point at each other, the join table of an implicit many-to-many, enum members stored under `@map`ped names, a required column filled from another table, a primary key replaced by a composite one, a column moved to a related model both ways round (down into a table the migration creates, and up from several rows that do not agree, where the one with the smallest key that has a value stays), and two migrations one after the other, the second reading what the first left. Each has to pass the check, keep every comment Prisma wrote in the plan and add none but its marker, run, leave no difference between the database and the schema, and end with the rows the scenario names. `test/db/migrate-unmanaged.test.ts` is what Prisma's schema does not describe, read from the catalogue of a real server: a CHECK constraint and a trigger made on the table by hand, a fix the constraint refuses counted as blocking (and refused by the database in fact), one it takes passed, and the trigger said either way; CockroachDB is left out of it. `test/db/migrate-batch.test.ts` runs a plan written with `--batch` for real on each: the first statement of a fix has to change exactly a batch of rows, whichever way the database names some of its rows, and the whole plan every row. `test/db/studio-migrate.test.ts` also takes a backup on PostgreSQL and asks the catalogue that no column of it is still of an enum's type, which would hold the type against the next migration's `DROP TYPE`; drops a table, a column, the enum and the rows, restores, and holds the schema engine to reading the database exactly as it read it before, with the rows, the sequence and the foreign key back; has a view it cannot make again block a restore, which must then change nothing; and runs a fix of a plan asked for three rows at a time, a batch per statement. The `Seed DB` workflow runs the five files on all four, CockroachDB started with `docker run` and MariaDB as a service of its own. `prisma migrate diff` needs a datasource in a `prisma.config.ts` to print anything, so the tests write one beside the schemas.

`test/db/studio-migrate.test.ts` runs the built `hekireki studio` against the same two servers
(the same `HEKIREKI_SEED_PG` / `HEKIREKI_SEED_MYSQL`, skipped without them) and drives the Migrate
page's API. On PostgreSQL it is a round trip: `prisma db push` creates the tables of a schema with
a column of every family the catalogue types differently, and the schema engine — reading that
catalogue through the adapter Studio writes over its own connection — has to find nothing to
migrate to that same schema, which holds every type OID the adapter maps to what Prisma wrote.
The schema then gains a field, and the migration written for it has to be exactly that one change
and has to run. On MySQL the wasm engine has no connector, so the same round trip runs through the native schema
engine on the database's URL. Each run owns a database it creates and drops again.

`test/db/studio-migrate-native.test.ts` runs the page on MySQL (and MariaDB) and on a PostgreSQL
schema other than `public` through the native schema engine `@prisma/engines` installs: the
history read through it, the database found in step with the schema, then a column made required
over rows without it, the migration written for it, a decision's fix, a rehearsal (on MySQL on a
copy, compared with the schema there), the steps run and the migration recorded. `prisma migrate
status` has to find the database up to date and `prisma migrate diff --exit-code` no difference.
With `PRISMA_SCHEMA_ENGINE_BINARY` naming a binary that is not there, the page has to say what to
install instead.

The Prisma Client page is tested at three depths. `src/studio/api/handlers/client.test.ts` drives its API against a stand-in client; `src/studio/api/handlers/client-prisma.test.ts` runs `prisma generate` into a throwaway project and checks what a real Prisma Client does through it — the statements its query events report, the writes that reach the SQLite file, the completions and type errors of the generated types, and a regenerated client being picked up — so a Prisma release that changes any of that fails there; `e2e/client.test.ts` does the same in the browser on the client `e2e/workspace.ts` generates from the fixtures; and `test/db/studio-client.test.ts` runs the built `hekireki studio` on the PostgreSQL and MySQL servers of the seed check (the same `HEKIREKI_SEED_PG` / `HEKIREKI_SEED_MYSQL`, skipped without them), through `@prisma/adapter-pg` and `@prisma/adapter-mariadb`, in a schema or database named for the run that `prisma db push` creates empty and the test drops again. The type completion needs a TypeScript with the 5.x language service API, which `typescript@7` (the native compiler the package builds with) does not have: `typescript-5` in `devDependencies` is `typescript@5` under another name, and the tests link it into their project as `typescript`, next to `@prisma/client` and `@prisma/adapter-better-sqlite3` from the root `devDependencies`.

Studio has a third suite on top of those, in Playwright:

```bash
cd packages/hekireki
pnpm test:e2e         # build dist/, then drive the built CLI in Chromium
```

`packages/hekireki/e2e/` runs the **built** Studio: `e2e/serve.ts` rebuilds a throwaway workspace (a copy of `e2e/fixtures/prisma` plus a `node:sqlite` database) and starts `dist/bin/hekireki.js studio` on it, so a run never touches a real project. Tests fail on any browser console error, page error, or 5xx from `/api`, not just on a failed assertion; a test that provokes one on purpose (a refused request is a 422 the browser logs) names it with `test.use({ expectedProblems: [/422 \(Unprocessable Entity\)/u] })`, and every other one still fails it. It needs Node 24 (`node:sqlite`, and `serve.ts` is executed as TypeScript) and the Chromium Playwright pins: `pnpm exec playwright install chromium`.

The screenshot baselines in `e2e/__screenshots__` were taken in this repository's devcontainer. Fonts differ per machine, so regenerate them where the suite runs (`pnpm test:e2e --update-snapshots`) before trusting a pixel diff — and for the same reason CI runs the suite with `--ignore-snapshots`: the `E2E` workflow verifies behavior, and the visual baselines stay a local check.

The pictures of Studio in the README are taken the same way, not by hand: `pnpm readme:shots` in
`packages/hekireki` builds Studio, drives it through `e2e/readme.shots.ts` and writes the stills and
the GIFs into `docs/img`. A GIF is the page's video, so `ffmpeg` has to be on the `PATH`. Run it
and commit the pictures when a page they show changes.

## Project layout

```text
packages/hekireki/src/
├── utils/       # index.ts alone: the functions any layer may call, the Studio client included. Each does one thing with its arguments and needs nothing else
├── annotation/  # what a `///` comment holds: the prose and the annotation lines (`@z.`, `@relation`, …)
├── naming/      # names: plurals as Rails and EF Core make them, and the identifiers a generated file allocates
├── prisma/      # what the generators read of a Prisma schema: defaults, keys, enums, native types and relations as DMMF has them, the names and indexes Prisma Migrate makes, the schema text DMMF drops
├── literal/     # values written as another language's literals: Python, YAML, and the placeholders a file resolves last
├── sql/         # What er-sql leaves to this package: laying a statement out for reading (sql-formatter) and SQLite's type affinity. The parser and analyzer, statement splitting, identifier quoting and placeholders are er-sql's
├── helper/      # composition of the modules above — the per-target codegen logic lives here, with what the validation generators share
├── generator/   # assembles helper output into files
├── core/        # Prisma generator entrypoints (options → generate → emit); index.ts lists every one by its provider
├── bin/         # CLI shims registered as prisma generator providers
├── generate/    # `hekireki generate`: the generator blocks of a schema run in this process, each handed what `prisma generate` hands it
├── emit/        # file-writing boundary (the only place with I/O side effects)
├── format/      # oxfmt formatting for TypeScript output
├── database/    # where a database URL comes from (--url, hekireki.config.ts, prisma.config.ts, .env) and the driver that opens it (PostgreSQL, MySQL, SQLite, libSQL), shared by studio, seed and migrate
│   └── domain/    # pure: the URL as text (the dialect, which place wins, how it is shown) and a driver's result as Driver answers it; no Effect, no I/O
├── schema/      # the Prisma schema as generate, studio, seed and migrate read it: the files (down through a schema directory), getDMMF, the datasource and generator blocks; path.ts finds it and the Prisma config as Prisma does, apart from the engine so `--help` stays light
├── migrate/     # `hekireki migrate check` and `plan`: DMMF and the database's catalogue → count queries (read through the CTEs of the fixes the Studio decisions make, `.hekireki/migrate.json`) → report, or the fixes as SQL, written into Prisma's migration.sql with `--migration`
│   ├── domain/    # pure: expected tables, the catalogue's rows as tables, conversions, checks, fixes (`fixes/`), advice, the rewritten migration, the plan; no Effect, no I/O
│   └── adapter/   # what reaches outside: the Prisma schema engine and the connection it is given, catalogue queries, the decisions file, the migrations directory, backups, a rehearsal
├── seed/        # `hekireki seed`: DMMF → insert plan → faker rows → Prisma Client, or a SQL script
│   └── generate/  # rows from the plan: rules, parents, defaults and uniques, nesting, many-to-many links, cardinality
├── studio/      # Hekireki Studio: index.tsx is the app (the API, and the page for every other path), start.ts serves it for the CLI, and the rest is the client, from main.tsx on (routes/, features/, hooks/, lib/)
│   └── api/       # what answers under /api: handlers → usecases → services (I/O) and domain (pure); routes/ is written from main.tsp
├── constants/   # the fixed values shared across modules (the diagram's measures, the database adapters and URL schemes), each saying what outside hekireki can change it; imports only types
└── types/       # the type words shared across modules (Dialect, the diagram's shapes); imports nothing of the project
test/
├── prisma/          # the one schema every language check generates from
├── lang/            # per-language checks (setup.ts regenerates the harness, and the SQLite and MySQL variants of five targets)
└── harness/         # per-language host projects (go.mod, Cargo.toml, mix.exs, …)
```

Dependencies flow one way: `utils` → `annotation`, `naming`, `prisma`, `literal`, `sql` → `helper → generator → core/bin`. `utils` imports nothing at all. The five after it are the leaves: they import `utils`, each other and the shared types, and nothing else of the project.

## Studio's UI

The Studio client is [HeroUI v3](https://heroui.com) (React Aria + Tailwind CSS v4) with
[react-icons](https://react-icons.github.io/react-icons/) for the marks — Lucide, imported as
`Lu*` from `react-icons/lu`. Nothing in `src/studio` draws its own buttons, tabs, chips,
key caps, toasts, dialogs or SVG paths: reach for the component before writing one.

`styles.css` keeps Studio's own palette (`--c-*`) and points HeroUI's variables at it, so both
draw from one set of colours — the same one the ER diagram is drawn in, on the canvas and in
its PNG/SVG downloads (`PALETTES` of `er-chart-react`). A colour changed here has to change
there too.

The ER diagram is not drawn here: the layout, the wires and the SVG/PNG are
[er-chart](https://github.com/nakita628/er-kit)'s, which the `hekireki-er` and `hekireki-docs`
generators call, and Studio's canvas is `er-chart-react`'s `SchemaCanvas`
(`features/schema/schema-view.tsx` hands it the schema, the stored layout, the theme and the
wire style). A change to how the diagram looks belongs in er-kit.

The rest of what a schema Studio is made of comes from er-kit too, and is not written here
either: the frame, the sidebar, the command palette, split panes, the fields table, the details
panel, the enum and documentation pages and the query page's result pane are `er-studio-react`'s;
the data grid and the result table are `er-data-react`'s; the SQL editor, the data-flow graph, the
columns, type, parameter and plan views are `er-sql-react`'s, on the analysis of `er-sql` (which
the server runs, with its `EXPLAIN` reader). Studio hands them the schema, the rows, its routes
(`components/studio-link.tsx`) and the theme; `styles.css` points their `--erk-*` colours at the
palette above. What is still drawn here is what only this Studio has: the Prisma schema editor,
the Prisma Client page's editor and the Migrate page.

Two `overrides` in `pnpm-workspace.yaml` pin `@react-types/color` and `@react-types/slider` below
the versions HeroUI asks for: at those versions they depend on Adobe's Spectrum design system for
declarations that are erased at build time, which lands thousands of files in `node_modules`.

## Coding rules

Most of these are enforced by `pnpm exec vp lint` (the oxlint plugin in `packages/hekireki/lint/`); the rest in review, so following them up front saves a round-trip:

- **Pure functions by default.** Side effects (file writes) belong in `emit/`; a function that writes must say so in its name (`write*`, `emit*`).
- **No `as` casts** (tests are exempt), **no `any`**, **no `let` / reassignment** — use `const` with `map` / `reduce` / ternaries.
- **Let inference work.** Don't annotate return types; write argument types inline instead of declaring one-off named types.
- **No pass-through functions.** A function that returns its own argument, hands its arguments to another call unchanged, or renames a built-in check (`typeof x === 'function'`) is written at its call sites instead. `custom/no-pass-through` enforces it; a type guard and a generic identity are exempt, because they carry a type the call site cannot write. Helpers that hold logic used in several places (escaping, quoting, pluralising) stay.
- **Schemas are PascalCase.** A value that names a shape — zod, valibot, or Effect's `Schema.*` — is `PascalCase` (`SeedConfig`, `FieldRule`), and everything else in application logic is `camelCase`. `custom/schema-pascal-case` and `custom/logic-camel-case` enforce both. The verbs of the `Schema` namespace make a function, not a shape, so `decodeConfig` stays camelCase.
- **A reusable function is in `src/utils/index.ts`, and stands alone.** The module imports nothing, not a type either, and holds exported functions only; none of them calls another or reads anything but its arguments and the language (`custom/standalone-function`). Each does one thing: a flag among its parameters or an `And` in its name is two functions (`custom/single-responsibility`), and so is one of more than 20 lines, 3 parameters or a complexity of 8. It says what it is for in its TSDoc, and is tested in `index.test.ts`. There is no other `utils`, as a module or a directory (`custom/one-utils-module`).
- **A function that needs more is in the leaf of its subject**, beside what it needs: a table, a package, Prisma's types, another function. The leaves are `annotation/`, `naming/`, `prisma/`, `literal/` and `sql/`, or a new one named for a new subject; a leaf imports only `utils`, the other leaves and `types/`. Don't add functions that merely compose or alias other exported functions — composition belongs in `helper/` or the call site.
- **A function is written once.** Look in `utils` and the leaves before writing one: code that says what one of theirs does is reported with the name to import (`custom/no-restated-util`), and a function two other modules hold is reported as one to share (`custom/no-duplicate-function`). Both compare what the code does, whatever its names are, and read the sources, so there is no list to keep.
- **Descriptive names in generated code.** No new one-letter variables in emitted templates (`result`, not `r`).
- **A condition is a boolean, and one that can go both ways.** `model === undefined`, not `!model`, for an object as for a string or a number (`typescript/strict-boolean-expressions`); a `?.` or `??` the types rule out is deleted, or the type corrected (`typescript/no-unnecessary-condition`). An array method takes an arrow, `xs.map((x) => f(x))`, so `f` never receives the index by accident (`unicorn/no-array-callback-reference`).
- **Comments are rare.** Write one only when the _why_ is not obvious from the code; never restate the _what_, and never reference PR numbers, dates, or discussions.
- **Commands go through pnpm** (`pnpm <script>`, `pnpm exec <tool>`), never `npx` or a bare `vp`: a tool resolved outside the workspace can be another version of it. Lint the directories you touched (`pnpm exec vp lint src/<directory>`); the client has its own type check, `pnpm exec tsgo -p src/studio/tsconfig.json --noEmit`.
- **What `safeParse` returns is `result`** (`result.success`, `result.data`), and the value handed in is named for where it came from (`json`). The package validates with zod only: valibot is a generator target, not a dependency.
- **A helper earns its place by holding logic** used in several places. Don't lift a value into a function to save repeating it (a handler's problem response, an options object), and don't name a few lines used once; write them where they are used.
- **A function that builds SQL shows the SQL**: its TSDoc carries an `@example` with a fenced `sql` block for a small named case, per dialect where they differ, taken from running the function or from a test's expectation.
- **A generator reads a `///` comment through `stripAnnotations` or an annotation reader.** The prose goes into the generated code as that language's comment, the annotation lines never do; a comment writer takes the prose (`goCommentLines(stripAnnotations(field.documentation))`), and a JSDoc / KDoc / PHPDoc comment around text is built by `docBlockLines`. `lint/codegen.js` holds both (`custom/documentation-read`, `custom/doc-block-helper`).
- **A generator returns the same text for the same schema.** Nothing in `src/helper`, `src/generator`, `src/utils` or the leaves (`src/annotation`, `src/naming`, `src/prisma`, `src/literal`, `src/sql`) reads the clock, draws a random value, reads `process`, logs, waits or is `async` (`custom/generator-pure`); and a helper imports nothing of `src/generator` (`custom/helper-no-generator-import`). The values a generator needs are read in `src/core` and passed in.
- **A test asserts what it means, unconditionally.** The jest plugin's rules hold the tests (oxlint reads `describe` / `it` / `expect` by name): no `.only` or `.skip` left behind, no title twice, an `expect` outside a branch (only `test/db`, where a scenario runs on four servers, branches on the server), `toStrictEqual` and never `toEqual`, `toBe` for a primitive, and no snapshot — the expected text is written in the test. A matcher that looks at a part of the value (`toContain`, `toMatch`, `toMatchObject`, `toHaveProperty`, `toSatisfy`, and `expect.objectContaining` and its kin inside `toStrictEqual`) is reported, as is one that passes on almost anything (`toBeTruthy`, `toBeDefined`, `toBeTypeOf`); `lint/oxlint.ts` names what stays beside `toBe` and `toStrictEqual`. Every `it` sits in a `describe` named for what it tests.
- **A generator's options are its README row.** An option `src/core/<target>.ts` reads from `options.generator.config` is listed in the row of `hekireki-<target>` in the README's tables, and the row lists none it does not read (`custom/generator-option-documented`). `src/bin/index.test.ts` holds every provider to a shim, a `bin` entry, a row of the README's tables and a block of `example/schema.prisma`, so the golden files cover it.
- **Generated SQL carries no comment of ours.** `hekireki migrate plan` writes statements and one marker line, `-- hekireki migrate plan`; what a person needs to know goes to the CLI's notes.
- **In `src/migrate`, what crosses a boundary is read through a zod schema** and the function says so in its type (`z.infer<typeof WriteDecisionsInput>`); what has been read is branded, and a brand stays out of what other packages are returned (a declaration cannot name zod's `$brand`).
- **The Studio server is layered**: handlers → usecases → services, and usecases → domain. `lint/layers.js`, `lint/failures.js`, `lint/docs.js` and `lint/performance.js` say each rule's why, and `pnpm exec vp lint` holds the code to them.
- **A change to how the ER diagram is drawn shows in the committed drawings**: regenerate `example/generated/er` (`pnpm example`) and `examples/better-auth/*/er.png` (`pnpm generate` there). A change meant to leave the drawing alone leaves them byte for byte as they were.
- **Doc comments are TSDoc.** `/** … */` blocks are linted by oxlint's `jsdoc` plugin: a `@param` carries a name and a description, `@returns` carries a description, and no tag carries a `{type}` — the type is the signature's job. TSDoc tags (`@remarks`, `@typeParam`, `@defaultValue`, …) are allowed; JSDoc-only ones are not.

### Codegen principles

- **The input Prisma schema is the single source of truth.** Generation is one-way; generators never re-parse their own emitted strings (parse the DMMF, not the output).
- **Carry structured data, stringify late.** Build `{ name, code }`-style entries and join them at the emit boundary.
- **Match the target's official conventions.** When in doubt about what a generator should emit, the primary sources win: the target ORM's official documentation and, for schema semantics, the Prisma docs. Cite them in the PR description for anything non-obvious.

## Testing rules

- **Tests assert full equality**: `toBe` / `toStrictEqual` on the complete value, the generated output above all. No `toContain` / `toMatch` / `toMatchObject` partial matching — byte-for-byte output is the contract, and `jest/no-restricted-matchers` reports the rest. To get there, make the fixture small enough that the whole output reads in the test.
- Test files are `*.test.ts`. Unit tests are co-located next to what they test; the per-language toolchain checks live in `test/lang/`, generating from `test/prisma/schema.prisma`.
- **Every bug fix needs a regression test** that fails without the fix.
- Keep test logic inline — no shared extraction/transform helpers between tests (fixture setup and lifecycle hooks are fine). Tests are read as documentation.
- Coverage targets: 90% lines / 90% functions / 85% branches. Don't let a PR lower them.
- If your change affects generated foreign-language code, run `pnpm lang` for the languages you can, and rely on CI's `Lang Check` matrix for the rest. The `unit` project owns the byte-equality contract; `lang` owns "does it actually compile and load against the real ORM API".

## Pull request process

1. Fork and create a topic branch from `main`, named `type/topic` (`fix/zod-map-keys`, `feat/studio-plan-view`).
2. Keep PRs focused — one bug fix or one feature per PR. Changes that alter generated output for existing users need an issue first.
3. Title the PR `type(scope): summary` — imperative mood, no trailing period; `type` is one of `feat | fix | perf | refactor | docs | test | build | ci | chore`, `scope` a generator name or `studio | server | client | api | cli | sql | diagram | e2e | example | docs | ci`. Fill in every heading of `.github/pull_request_template.md` (Why / What / Where / Who / When / How); write `None.` under one that does not apply rather than deleting it, and tick a box only for a command that ran and passed.
4. Before pushing, make sure all of these pass locally:
   - `pnpm check` (clean, no diffs left behind)
   - `pnpm test`
   - `cd packages/hekireki && pnpm test:e2e` if you touched Studio (`src/studio/`)
   - regression / new tests included
5. Update user-facing docs in the same PR when behavior changes: README examples for new options, and note breaking changes explicitly.
6. Versioning follows [SemVer](https://semver.org/) and the changelog follows [Keep a Changelog](https://keepachangelog.com/) — maintainers handle releases, but stating "patch / minor / breaking" under **When** in your PR description helps triage. The version is bumped by a pull request release-please opens and merges itself, with no approval (`chore: bump version to x.y.z`, from `.github/workflows/release-please.yml`), worked out from the titles of the PRs merged since the last tag that change a file under `packages/hekireki/` — `main` takes squash merges only, so each title becomes the commit message: `feat` raises the minor version, `fix` and `perf` the patch, and a breaking change (`feat!:`, `fix!:`) the minor while the version is 0.x. So merging such a PR releases it: once Test passes on the bump, `release.yml` tags it, publishes it to npm and writes the GitHub Release. Don't bump `version` by hand: release-please counts from `.release-please-manifest.json`, so a bump that `release.yml` asks for to recover from a failed release changes it there too.
7. CI must be green: `Test` (lint, unit tests, coverage), `Lint` (Markdown, spelling and the workflow files), `E2E` (the Studio suite in Chromium) and, if you touched `src/` or `test/`, the per-language `Lang Check` matrix.

## Adding a new generator

New targets (a new ORM, validator, or language) are the biggest contributions we take — and the most design-sensitive. Please:

1. **Open an issue first** describing the target, its official docs, and a sketch of the generated output for a small schema.
2. Mirror the existing structure: `bin/<target>.ts` → `core/<target>.ts` → `generator/<target>.ts` → `helper/<target>.ts`, with unit tests at every layer, and list the generator in `core/index.ts`: `prisma generate` and `hekireki generate` both run it from there.
3. Cover the hard schema shapes — `test/prisma/schema.prisma` shows what every generator must survive: every scalar type, enum defaults, `@map`/`@@map`, self-relations, two relations to the same model, composite primary keys, implicit many-to-many join tables (Prisma's `A`/`B` columns), `uuid(7)`/`ulid()` defaults, and reserved-word field names.
4. Add a language check leg (a generator block in `test/prisma/schema.prisma` + `test/harness/<target>/` + `test/lang/<target>.test.ts` + a `Lang Check` matrix entry) so the generated code is compiled against the real toolchain in CI.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](./LICENSE).
