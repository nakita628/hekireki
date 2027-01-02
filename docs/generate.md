# Generate

```bash
npx hekireki generate                                  # Every hekireki generator of the schema
npx hekireki generate -g Hekireki-Zod -g Hekireki-ER   # Only the blocks of these names
```

The hekireki generators of a schema, run by hekireki itself: without `prisma generate`, and
without the Prisma CLI in the project. Each `generator` block whose `provider` is one of hekireki's
runs in the order the schema declares it and is handed what Prisma would hand it, so the files are
the ones `prisma generate` writes.

```text
⚡️ Ran 2 generators
   Schema: /app/prisma/schema.prisma
   ✓ Hekireki-Zod to src/zod
   ✓ Hekireki-ER to docs/er.md
   Left to prisma generate: client (prisma-client)
```

Without `--schema`, the schema is the `schema` of `prisma.config.ts`, else `./prisma/schema.prisma`
or `./schema.prisma`. A directory is read with every `.prisma` file under it, and an `output` is
resolved from the file that declares its block, as Prisma resolves it.

| Flag                | What it does                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `--schema`, `-s`    | The schema file, or a directory of `.prisma` files.                                                     |
| `--generator`, `-g` | Runs only the block of this name. Give the flag again for another; they run in the order of the schema. |

A generator that fails does not stop the ones after it. Every result is listed, and the command
exits with 1 when one failed.

## What it leaves to `prisma generate`

Only the generators of hekireki run. A block of another provider (`prisma-client`, or a generator
of another package) is not run and is named under `Left to prisma generate`: the Prisma Client
still comes from `prisma generate`.

Three things differ from a run under `prisma generate`:

- The schema is read by the Prisma engine hekireki comes with, as Studio and Seed read it, and not
  by the Prisma of the project. A schema that engine rejects fails here with its message.
- `env("NAME")` in a block, as its `provider` or `output`, is read from the environment of the
  command. What `prisma.config.ts` loads from a `.env` file is not there, as that file is not run.
  A block whose variable is not set fails alone, where Prisma stops the whole run.
- `binaryTargets` is handed to a generator empty. No generator of hekireki reads it.

## Prisma 8

Prisma 8 has no generators: its `prisma generate` is refused as a Prisma 7 command, and a
`generator` block in `contract.prisma` is an error. hekireki reads the schema of Prisma 7
(`schema.prisma`), and not `contract.prisma`.

A project that moves to Prisma 8 and keeps its `schema.prisma`
(`contract: prisma7Schema('prisma/schema.prisma')`, on PostgreSQL) still has the file the generators
read. `hekireki generate` runs them there without the Prisma 7 CLI; `prisma7 generate` of
`@prisma/prisma7` runs them too, and also writes the Prisma Client.
