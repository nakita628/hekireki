# Hekireki docs

What each part of Hekireki does, a page per subject. The
[README](https://github.com/nakita628/hekireki/blob/main/packages/hekireki/README.md) has the
installation, the quick start and the table of every generator with its options.

## Generators

Each is a `generator` block of `schema.prisma`, run by `prisma generate` or by
[`hekireki generate`](generate.md).

| Page                                                | What it covers                                                                                                                                                                                                                            |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Comments](comments.md)                             | What a `///` comment does: the annotation lines a validation generator reads (`@z.`, `@v.`, ...) and the prose written into the generated code.                                                                                           |
| [ORM models](orm.md)                                | What each ORM generator writes from the models, and how it keeps Prisma's names and types: Drizzle, Void's `db/schema.ts` (with the Better Auth tables Void makes), Kysely, SQLAlchemy, Django, GORM, SeaORM, Eloquent, EF Core, Exposed. |
| [Active Record](active-record.md)                   | The Rails models, and the `@ar.` lines that add validations and translated messages.                                                                                                                                                      |
| [Ecto](ecto.md)                                     | The Ecto schemas, and the `@ecto.` lines that add to their changesets.                                                                                                                                                                    |
| [Database and documents](database-and-documents.md) | Atlas HCL, the OpenAPI document, the ER diagram (`hekireki-er`) and the schema's docs (`hekireki-docs`), with the functions `hekireki/er` and `hekireki/docs`.                                                                            |
| [API](api.md)                                       | `hekireki-zod-openapi-hono`: a Hono app of each model's CRUD, on Prisma Client, with its authentication.                                                                                                                                  |

## Commands

| Page                    | What it covers                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| [Generate](generate.md) | `hekireki generate`: the hekireki generators of the schema, run without `prisma generate`, and what is left to it; Prisma 8. |
| [Studio](studio.md)     | `hekireki studio`: the schema and the database in the browser, and the databases it connects to.                             |
| [Seed](seed.md)         | `hekireki seed`: rows for every model, from `hekireki.config.ts`, through Prisma Client or as a SQL script.                  |

## Pictures

`img/` holds the icon and the pictures of Studio the README shows. The pictures are taken by
`pnpm readme:shots` in `packages/hekireki`; see
[CONTRIBUTING](https://github.com/nakita628/hekireki/blob/main/CONTRIBUTING.md).
