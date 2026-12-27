![img](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/docs/img/hekireki.png)

# Hekireki

**[Hekireki](https://www.npmjs.com/package/hekireki)** reads a [Prisma](https://www.prisma.io/)
schema and writes validation schemas, ORM models, an OpenAPI document, an ER diagram and seed
data. It also comes with a Studio for the schema and its database.

## Installation

```bash
npm install -D hekireki
```

## Quick start

Add a generator block to `schema.prisma` and run `npx prisma generate`. `output` is required.

```prisma
generator Hekireki-Zod {
    provider = "hekireki-zod"
    output   = "./zod"
    type     = true  // Export TypeScript types
}
```

A `///` comment can carry a line for a validation generator (`/// @z.email()`); see
[Comments](https://github.com/nakita628/hekireki/blob/main/docs/comments.md).

## Generators

The `provider` of the generator block picks the output. Every option is optional.
What each one does is in the [docs](https://github.com/nakita628/hekireki/blob/main/docs/README.md).

### Validation schemas

| Provider            | Writes        | Options                                                             |
| ------------------- | ------------- | ------------------------------------------------------------------- |
| `hekireki-zod`      | Zod           | `type`, `relation`, `zod` (`"v4"`, `"mini"`, `"@hono/zod-openapi"`) |
| `hekireki-valibot`  | Valibot       | `type`, `relation`                                                  |
| `hekireki-arktype`  | ArkType       | `type`, `relation`                                                  |
| `hekireki-effect`   | Effect Schema | `type`, `relation`                                                  |
| `hekireki-typebox`  | TypeBox       | `type`, `relation`                                                  |
| `hekireki-ajv`      | AJV           | `type`, `relation`                                                  |
| `hekireki-pydantic` | Pydantic      | `relation`                                                          |

`type` also exports the TypeScript type of each schema; `relation` adds a schema per relation.

### ORM models

| Provider                | Writes                        | Options                                              |
| ----------------------- | ----------------------------- | ---------------------------------------------------- |
| `hekireki-drizzle`      | Drizzle tables                |                                                      |
| `hekireki-void`         | Void `db/schema.ts`           | `relation`, `auth`                                   |
| `hekireki-kysely`       | Kysely `DB` interface         |                                                      |
| `hekireki-sqlalchemy`   | SQLAlchemy models             |                                                      |
| `hekireki-django`       | Django models                 |                                                      |
| `hekireki-activerecord` | Rails models                  | `locales`: directory of the translated messages      |
| `hekireki-gorm`         | GORM structs                  | `package` (`model`)                                  |
| `hekireki-sea-orm`      | SeaORM entities               | `renameAll`: serde's `rename_all`                    |
| `hekireki-ecto`         | Ecto schemas                  | `app` (`MyApp`), `mysqlFlavor`: `mysql` or `mariadb` |
| `hekireki-eloquent`     | Eloquent models               | `namespace` (`App\Models`)                           |
| `hekireki-efcore`       | EF Core entities, `DbContext` | `namespace` (`Models`), `context` (`AppDbContext`)   |
| `hekireki-exposed`      | Exposed tables                | `package` (`models`), `dao` (`true`)                 |

Details: [ORM models](https://github.com/nakita628/hekireki/blob/main/docs/orm.md), [Active Record](https://github.com/nakita628/hekireki/blob/main/docs/active-record.md),
[Ecto](https://github.com/nakita628/hekireki/blob/main/docs/ecto.md).

### Database and documents

| Provider           | Writes                              | Options                                                                                                                               |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `hekireki-atlas`   | Atlas HCL                           | `schemaName` (`public`, `main` on SQLite)                                                                                             |
| `hekireki-openapi` | OpenAPI 3.1 (`.yaml`, `.json`)      | `title`, `version`, `paths`: the CRUD of each model                                                                                   |
| `hekireki-er`      | ER diagram                          | `outputs`: files, one per extension (`.md`, `.dbml`, `.png`, `.svg`); `theme` (`light`, `dark`); `wireStyle` (`curved`, `orthogonal`) |
| `hekireki-docs`    | Schema docs (`README.md`, diagrams) | `output`: the directory; `theme` (`light`, `dark`); `wireStyle` (`curved`, `orthogonal`); `client` (`prisma`, `drizzle`, `kysely`)    |
| `hekireki-seed`    | Schema module for `hekireki seed`   |                                                                                                                                       |

Details: [Database and documents](https://github.com/nakita628/hekireki/blob/main/docs/database-and-documents.md).

### API

| Provider                    | Writes                                     | Options                                                                                |
| --------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------- |
| `hekireki-zod-openapi-hono` | Hono app of the CRUD (`@hono/zod-openapi`) | `prisma` (`./prisma`), `auth` (`jwt`, `jwks`, `cloudflare-access`), `title`, `version` |

Details: [API](https://github.com/nakita628/hekireki/blob/main/docs/api.md).

## Generate

```bash
npx hekireki generate
```

The hekireki generators of the schema, run without `prisma generate`: the same files, with no
Prisma CLI in the project. The Prisma Client stays `prisma generate`'s. Details:
[Generate](https://github.com/nakita628/hekireki/blob/main/docs/generate.md).

## Studio

```bash
npx hekireki studio
```

Your schema and database in the browser, on SQLite, PostgreSQL and MySQL. Details:
[Studio](https://github.com/nakita628/hekireki/blob/main/docs/studio.md).

**Browse the rows** of each model: search, add, edit and export them.

![The rows of the User model](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/docs/img/studio-data.png)

**Run SQL** with completion from the schema. The ER diagram marks the tables a statement reads.

![A SELECT typed and run in the SQL console](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/docs/img/studio-sql.gif)

**Try Prisma Client calls** and see the SQL each one sends.

![prisma.user.findMany() typed and run in the Prisma Client playground](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/docs/img/studio-prisma-client.gif)

**Edit the schema** beside its ER diagram, which follows the file as it changes.

![The Prisma schema editor and the ER diagram](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/docs/img/studio-prisma-schema.png)

**Read the docs** of every model: its fields, and an example of each operation.

![The generated docs of the User model](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/docs/img/studio-docs.png)

## Seed

```bash
npx hekireki seed
```

Rows for every model, through the project's Prisma Client or as a SQL script. Details:
[Seed](https://github.com/nakita628/hekireki/blob/main/docs/seed.md).

## License

MIT. See [LICENSE](https://github.com/nakita628/hekireki?tab=MIT-1-ov-file).
