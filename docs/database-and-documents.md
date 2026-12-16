# Database and documents

`hekireki-er` and `hekireki-docs` draw with [er-chart](https://github.com/nakita628/er-kit), as
Studio's canvas does. `wireStyle` says how the wires between the cards run: `curved`, the default,
is a smooth curve from field to field, which may cross a card or another wire; `orthogonal` runs
them straight along the grid, turning at right angles, round the cards and apart from each other.

```prisma
generator ER {
  provider  = "hekireki-er"
  outputs   = ["../docs/er.svg", "../docs/er.png"]
  wireStyle = "orthogonal"
}
```

`hekireki/er` exports the generator as a function, for a tool that writes the diagram without
`prisma generate`. `schema` is the path of the schema file or of a directory of `.prisma` files, or
the schema's text, and `format` one of the extensions `outputs` takes. The promise resolves to what
the file would hold, the text of `md`, `dbml` and `svg` and the bytes of `png`, and writes nothing;
it rejects with what Prisma says of a schema it refuses, and for an option the format does not
read.

```ts
import { erDiagram } from 'hekireki/er'

const mermaid = await erDiagram({ schema: 'prisma/schema.prisma', format: 'md' })
const svg = await erDiagram({
  schema: 'prisma/schema.prisma',
  format: 'svg',
  theme: 'light',
  wireStyle: 'orthogonal',
})
```

`hekireki-atlas` writes the tables as Prisma Migrate makes them, so `atlas schema diff` against a
database Prisma made has nothing to change. `hekireki-openapi` writes them as the
`components.schemas` Atlas's template writes, `///` comments as descriptions; with `paths`, each
model gets `GET` and `POST /users` and `GET`, `PATCH` and `DELETE /users/{id}`.

`hekireki-docs` writes the schema's docs into the directory `output` names: `README.md`, every
model with its fields, constraints, defaults, indexes, relations both ways, `CREATE TABLE` and
queries, and every enum, each described by its `///` comment; `er.svg`, the ER
diagram it opens with; and `tables/<Model>.svg`, one diagram per model with a relation, of the
model and the models it joins. The definitions are what `prisma migrate diff --from-empty` writes
for PostgreSQL, MySQL and SQLite. The queries (every row, how many, with the relations, one by its
key, a create, update and delete) are shown beside the SQL they send, in the library `client`
names: Prisma Client (`prisma`, the default), Drizzle over the tables `hekireki-drizzle` writes
(`drizzle`), or Kysely over the `DB` `hekireki-kysely` writes (`kysely`, which reads no relations,
so it has no query with them). The SQL is what the library itself builds from the call shown
(Drizzle's `toSQL()`, Kysely's `compile()`), each one a dependency of hekireki: the query compiler of `@prisma/client`, drizzle-orm with its proxy driver, and Kysely
with its `DummyDriver`. Nothing connects to a database, and nothing is read from the project's own
`node_modules`. A default drizzle-orm computes is shown as the schema names it (`<uuid(7)>`), and
`now()` and `@updatedAt` as one instant, so the docs are the same on every run.

```prisma
generator Docs {
  provider = "hekireki-docs"
  output   = "../docs"
  client   = "drizzle"
}
```

[example/generated/docs](https://github.com/nakita628/hekireki/tree/main/example/generated/docs)
is such a directory.

`hekireki/docs` exports the generator as a function, for a tool that writes the docs without
`prisma generate`. It takes `schema` as `erDiagram` does and the options of the generator block, and resolves to the files of the directory, each with its path
from it (`README.md`, `er.svg`, `tables/<Model>.svg`) and what it holds. Nothing is written and
nothing removed: the caller picks the directory, and can leave a file that has not changed alone.

```ts
import { schemaDocs } from 'hekireki/docs'

const files = await schemaDocs({
  schema: 'prisma/schema.prisma',
  theme: 'light',
  wireStyle: 'curved',
  client: 'drizzle',
})
// readonly { path: string; content: string | Uint8Array }[]
```
