# Studio

```bash
npx hekireki studio
npx hekireki studio --url file:./dev.db
```

Your schema and database in the browser, on SQLite, PostgreSQL and MySQL. Without flags, Studio
reads the `schema` of `prisma.config.ts`, else `./prisma/schema.prisma` or `./schema.prisma`, and
listens on port 5555.

The database driver is your project's own: `pg` for PostgreSQL (Neon, Supabase, PlanetScale
Postgres), `mysql2` for MySQL (PlanetScale), the built-in `node:sqlite` for a SQLite file, and
`@libsql/client` for a libSQL server (Turso, or `sqld`). A token in the URL is shown as `***`.

```bash
npx hekireki studio --url "postgresql://user:pass@ep-x.neon.tech/app?sslmode=require"
npx hekireki studio --url 'mysql://user:pass@aws.connect.psdb.cloud/app?ssl={"rejectUnauthorized":true}'
npx hekireki studio --url "libsql://app-org.turso.io?authToken=$TURSO_AUTH_TOKEN"
```

On a libSQL server, the Migrate page takes no backup and runs no rehearsal: both copy the database
file, which is not here. The service's own point-in-time restore takes the backup's place.

**Browse the rows** of each model: search, add, edit and export them.

**Run SQL** with completion from the schema. The ER diagram marks the tables a statement reads,
and the result comes with the TypeScript types of its rows.

**Try Prisma Client calls** and see the SQL each one sends.

**Edit the schema** beside its ER diagram, which follows the file as it changes.

**Read the docs** of every model: its fields, and an example of each operation.
