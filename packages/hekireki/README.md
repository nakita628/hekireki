![img](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/assets/img/hekireki.png)

# Hekireki

**[Hekireki](https://www.npmjs.com/package/hekireki)** reads a [Prisma](https://www.prisma.io/)
schema and writes what the rest of the project needs from it: validation schemas, ORM models, an
OpenAPI document, an ER diagram and seed data. It also comes with a Studio for the schema and its
database.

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

A `///` comment on a field can carry a line for a validation generator, which uses it as it is.
The prefix says which: `@z.` Zod, `@v.` Valibot, `@a.` ArkType, `@e.` Effect Schema, `@t.`
TypeBox, `@j.` AJV, `@p.` Pydantic, `@ar.` Active Record, `@ecto.` Ecto.

```prisma
model User {
    /// @z.email()
    /// @v.pipe(v.string(), v.email())
    email String @unique
}
```

The rest of a `///` comment, the prose without those lines, is written into the code each
generator emits, above the model, the field or the enum it documents, as a comment of that
language: JSDoc in TypeScript, docstrings in Python, `//` in Go, `///` in Rust, `<summary>` in C#,
KDoc in Kotlin, PHPDoc in PHP (a column's as its `@property` tag), `@moduledoc` and `#` in Elixir,
and `#` in Ruby (a column's as an entry `name:: prose` above the class) and in Atlas HCL.

## Generators

The `provider` of the generator block picks the output. Every option is optional.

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

Every ORM generator stores a `DateTime` as Prisma Client stores it, so the ORM and Prisma read
each other's rows alike.

On MySQL, `hekireki-gorm` gives a `String` with no native type `VARCHAR(191)`, the column Prisma
Migrate creates, whatever `mysql.Config{DefaultStringSize}` says, a `uuid()` or `ulid()` key
included. The next `AutoMigrate` alters a column an earlier one made `longtext`, `varchar(n)` or
`char(36)` to it, which fails (or, outside strict mode, cuts the value) on a value longer than 191
characters: check with `SELECT MAX(CHAR_LENGTH(column))` first, and give a field that holds longer
values `@db.Text`.

GORM's `primaryKey` has no setting for a prefix, so on MySQL `AutoMigrate` keys the whole column
of a key Prisma Migrate keys on a prefix (`@id(length: 100)` on a `@db.VarChar(255)`). That key is
looser than Prisma's: rows whose first 100 characters are the same are refused by Prisma's table
and taken by `AutoMigrate`'s. A prefixed key MySQL cannot take whole fails generation: one with a
TEXT or BLOB column (or a `Bytes` with no native type, `longblob`), which MySQL keys only on a
prefix, and one whose whole columns take more than the 3072 bytes InnoDB keys. The count is for
the tables Prisma Migrate makes, `utf8mb4` (a character counting 4 bytes) in InnoDB's `DYNAMIC`
row format: `AutoMigrate` leaves a table in the database's default character set, and a
`COMPACT` or `REDUNDANT` table keys at most 767 bytes.

MySQL has no `RETURNING` (MariaDB has since 10.5, and GORM's driver uses it there), so after
`Create` GORM reads back only `LastInsertId()`, and only into one key field: the one named `id`, or
the sole key field, or else the `autoincrement()` field of a composite key. Any other
`@default(autoincrement())` column, one that is not the key or a field of a composite key with an
`id` (`@@id([seq, id])`), is filled by MySQL but not read back: the struct's field stays 0 (nil
where it is optional) until the row is read again, as the field's comment says. For the same
reason a model fails generation where that key field has a database default (a `dbgenerated()`,
or a literal `@default` on an integer key or on a field of a composite key) beside such a column:
GORM writes the other column's id into the key of a map it creates, and of a struct whose key is
still zero, and a later `Save` of that struct writes another row. Set the key in the application,
make the autoincrement column the key, or drop its `autoincrement()`.

`hekireki-gorm` also gives a native type the column Prisma Migrate makes for it: `uuid` for a
PostgreSQL or CockroachDB `@db.Uuid` (not `char(36)`), `int unsigned` and the like for MySQL's
unsigned types, `decimal(65,30)` for a MySQL `Decimal`. On a database an earlier `AutoMigrate`
made, the next one alters such a column, and the database refuses that while a foreign key points
at it or from it: drop the foreign keys, alter the key and its foreign key columns together, and
add the foreign keys back, or migrate with Prisma Migrate.

On PostgreSQL, `hekireki-gorm` holds a `Decimal @db.Money` in `Money` and a `Json @db.Json` in
`PlainJSON`, types written beside the models. PostgreSQL prints money in its locale's form
(`$1,234.50`), which a `float64` cannot scan: `Money` reads the C and en_US form or a plain number,
refuses any other text (a locale whose decimal mark is `,`) and an amount past $90 trillion,
which a `float64` does not hold to the cent, and writes the amount through
`numeric`, which no locale reads.
`PlainJSON` keeps the JSON text as written and tells `AutoMigrate` the column is `json`, where
`datatypes.JSON` makes it `jsonb`. Both answer `money` and `json` to `AutoMigrate`, so the next
`AutoMigrate` on a table an earlier one made alters a `jsonb` column to `json` (which PostgreSQL
refuses while a GIN index is on it: drop the index first), and a `decimal` column to `money`,
which keeps two decimal places. These fields were a `float64` and a
`datatypes.JSON` before 0.54, so code that uses them changes:
`float64(field)` and `datatypes.JSON(field)` convert back. A `Decimal[] @db.Money` cannot be read
at all and fails generation; make it a list of `@db.Decimal`.

On MySQL, `hekireki-gorm` makes a `Boolean @db.Bit(1)` the `bit(1)` Prisma Migrate makes, held in
`BitBool`, a named `bool` written beside the models: go-sql-driver returns a BIT(1) as a byte, which
a Go `bool` cannot scan. Releases before `BitBool` made these fields a `bool` (or `*bool`), so code
that assigns one a `bool` variable converts it: `BitBool(v)`, or `b := BitBool(v)` and `&b` for a
`*BitBool` (an optional field, or one with `@default(true)`). On a database an earlier `AutoMigrate`
made, the next one alters the column from `tinyint(1)` to `bit(1)`, which fails in strict mode on a
stored value other than 0 or 1. One limitation: MySQL reports a BIT(1) default as `b'1'`, which
GORM's migrator does not read as `true`, so every `AutoMigrate` alters a column with
`@default(true)` to the same default (`ALTER TABLE ... MODIFY ... DEFAULT true`). The ALTER changes
nothing; a `@default(false)` column is left alone.

`hekireki-sqlalchemy` and `hekireki-django` give a `uuid()`, `cuid()`, `ulid()` or `nanoid()`
default the value Prisma Client would make, with a package from PyPI where Python's standard
library has none: `uuid6` for `uuid(7)`, `python-ulid` for `ulid()`, `cuid` for `cuid()`, `cuid2`
for `cuid(2)` (2.1 or later, for `create_id()`) and `nanoid` for `nanoid()` (and `types-nanoid`
for mypy). A module imports only the ones its schema uses. With such a default on a Django primary
key, `save()` on a new instance given an existing key inserts, as with `uuid()`: update with
`update_or_create()` or `save(force_update=True)`.

On PostgreSQL, `hekireki-django` writes a `Json @db.Json` field as Prisma Client does: the value
goes in as compact JSON text, which a `json` column keeps as given, key order included. Lookups and
key lookups on the column compare it as `jsonb`, and cast another `@db.Json` column given with
`F()` on the right-hand side to `jsonb` too (`filter(metadata=F("other"))`). The right-hand side
is not cast when the left-hand side is not a `@db.Json` column (a `jsonb` column or a key lookup),
or when it is an `OuterRef()` or a `QuerySet` (wrap it in `Subquery()`, except for `__in`). A `Json[] @db.Json` list is declared with `PlainJSONArrayField`,
which binds each element as JSON text and compares the list as `jsonb[]`, so `tags=[...]`,
`tags__contains`, `tags__overlap` and `tags__in` work. `distinct()`, `order_by()` or grouping
on the whole column still fail, since `json` has no equality or ordering.

On PostgreSQL and CockroachDB, `hekireki-django` declares a column Django has no field for with a
field that makes Prisma's: `NativeCharField`, `NativeTextField`, `NativeIntegerField`,
`NativeFloatField`, `NativeBigIntegerField`, `NativeDecimalField`, `NativeTimeField` and
`NativeDateTimeField`, each Django's own field with an optional `db_column_type`
(`NativeCharField(max_length=2, db_column_type="char(2)")`), and `UtcDateTimeField` takes it too.
So `migrate` makes `timestamp(3)` for a `DateTime`, the precision of `@db.Timestamp(p)`, `@db.Time(p)`, `@db.Timetz(p)` and
`@db.Timestamptz(p)`, `char(n)`, `bit(n)`, `varbit`, `xml`, `citext`, `real`, `oid` and an
unconstrained `decimal`, as Prisma does. On CockroachDB, where Django's `integer` is an `INT8`, an
`Int` (with or without `@db.Int4`) is an `int4`, and a foreign key to one is too; `@db.Int2` is a
`SmallIntegerField` (`INT2`), `@db.String(n)` a `CharField(max_length=n)` and
`@db.CatalogSingleChar` a `"char"`. A table an earlier `models.py` migrated on CockroachDB holds its
`Int` columns as `INT8`, so `makemigrations` writes an `AlterField` for each, which narrows them to
`INT4`; CockroachDB refuses it for a column holding a value out of `INT4`'s range. The column type
is used on the schema's own database only: a test database on SQLite gets Django's. A `@db.Oid` is
held in a `bigint` field that validates the range of an `oid`, and a `@db.Money` is a `MoneyField`, which reads the column as `numeric` and
binds a value as its text, so it reads back as a `Decimal` and compares with one (a `Decimal[]
@db.Money` stays a list of `DecimalField`). Migrations import these classes from the models module,
and the module declares only the ones its schema uses: when a schema stops using one that an old
migration names, copy the class from the earlier `models.py` into a module of your own and point
those migrations at it, or squash them. On a database Django already migrated, `makemigrations`
writes an `AlterField` for each such column, every `DateTime` included; PostgreSQL converts a
`timestamptz` to `timestamp(3)` at the session's wall clock, so run that migration in a UTC session
(Django's, with `USE_TZ = True`) to keep the UTC instant, rounded to milliseconds. Django's date and
time lookups (`__date`, `__year`, `__hour`, ...) take such a column to the current time zone from
the UTC instant it holds; `Trunc*` and `Extract*` called on the column directly do not, so reach
them through the lookup (`values("created_at__date")`) under a time zone other than UTC. A `text` column becomes `xml`, `bit` or `varbit` only with a
`USING` clause, which Django does not write: replace that operation with
`migrations.RunSQL('ALTER TABLE "T" ALTER COLUMN "c" TYPE xml USING "c"::xml',
state_operations=[...the AlterField...])`.

On MySQL the same classes, with `NativeSmallIntegerField`, `NativePositiveSmallIntegerField`,
`NativePositiveIntegerField` and `NativeBinaryField`, make Prisma's column where Django's differs:
`datetime(3)` for a `DateTime`, the precision of `@db.DateTime(p)`, `@db.Timestamp(p)` and
`@db.Time(p)` (none for a bare one), `timestamp`, `tinyint`, `mediumint` and their unsigned
forms, `year`, `float`, `char(n)`, `tinytext`, `text`, `mediumtext`, `varbinary(n)`, `binary(n)`,
`bit(n)` for a `Bytes`, `tinyblob`, `blob` and `mediumblob`; a `tinyint`, `mediumint` or `year`
validates its range (a `year` from 1901 to 2155). A `Boolean @db.TinyInt` is a `BooleanField`, and
a `Boolean @db.Bit(1)` a `BitBooleanField`, which makes a `bit(1)` and reads it back as a `bool`.
A `DateTime` that `save()`, `bulk_create()` or `update()` writes is cut to its column's
precision, as Prisma Client cuts it to milliseconds, where MySQL would round it (a `time` past
`23:59:59` to `24:00:00`); a lookup's value is left whole, and the instance keeps its own until it
is read again. An unsigned column (`NativePositiveSmallIntegerField`, `NativePositiveIntegerField`,
`NativePositiveBigIntegerField`) gets no `CHECK`, as Prisma's has none.
An unsigned `@id @default(autoincrement())` (`@db.UnsignedInt`, `@db.UnsignedSmallInt`,
`@db.UnsignedBigInt`, and `@db.UnsignedTinyInt` / `@db.UnsignedMediumInt` with
`db_column_type`) is a `PositiveAutoField`, `PositiveSmallAutoField` or `PositiveBigAutoField`:
Django's auto field, read back after an insert, made `int unsigned AUTO_INCREMENT` with no `CHECK`,
followed by a foreign key's `int unsigned`, and holding the whole unsigned range. A signed
`@db.TinyInt` or `@db.MediumInt` key is a `NativeAutoField(db_column_type="tinyint")`, and a
non-key autoincrement column of those types takes `db_column_type` too, so each is Prisma's
`tinyint` or `mediumint AUTO_INCREMENT`, validates its range, and is followed by a foreign key. MySQL converts a
`timestamp` from the session's time zone, which Django leaves at the server's, so keep the instant
Prisma reads by setting it to UTC, as Prisma does: `"OPTIONS": {"init_command": "SET time_zone =
'+00:00'"}` in `DATABASES`. On a database
Django already migrated, `makemigrations` writes an `AlterField` for each such column, every
`DateTime` included (`datetime(6)` becomes `datetime(3)`, which MySQL rounds to milliseconds).

`hekireki-django` declares a `@default(autoincrement())` column that is not the model's single
`@id` with an auto field of its own (`AutoIncrementField`, `BigAutoIncrementField`,
`SmallAutoIncrementField`): an unset value is inserted as `DEFAULT` and read back with `RETURNING`,
and `save()` keeps the stored value. On PostgreSQL and CockroachDB it is made as Django's own auto
field is, an identity column (`unique_rowid()` on CockroachDB), which Prisma reads as autoincrement.
On MySQL it keeps its type, unsigned included (`PositiveAutoIncrementField`), and is
`AUTO_INCREMENT`. MySQL has no `RETURNING`, so reload the row (`refresh_from_db()`) to read the
value; and MySQL wants an `AUTO_INCREMENT` column to be a key when the table is made, which Django
makes an `@@index` only after, so generation stops on such a column covered by nothing more than an
`@@index`: make it `@unique` or lead a `@@unique` with it. An optional one stays a plain nullable
field, as an identity cannot be NULL. SQLite has no `DEFAULT` in an `INSERT`, so a test database on
SQLite needs the value given. An
existing column gets an `AlterField`. On PostgreSQL, the identity it adds starts at 1, so set it past
the values already there:
`SELECT setval(pg_get_serial_sequence('"T"', 'c'), (SELECT max("c") FROM "T"))`. Django's own sequence reset
(`loaddata`, `sqlsequencereset`, `reset_sequences`) passes these columns by, so run the same after
loading rows with their values. On MySQL a member of a compound `@@id` is never read back after an
insert, so the instance has no key until you query it by the rest of the row.

On CockroachDB, a required integer `@default(sequence())` column, the `@id` and a member of a compound
`@@id` included, is declared with the same classes and `identity=True`
(`AutoIncrementField(identity=True, primary_key=True)`), and is inserted and read back the same
way. `migrate` makes it the identity column Prisma makes, `int4 GENERATED BY DEFAULT AS IDENTITY`
(`int8` for a `BigInt`, `int2` for `@db.Int2`), where Django's auto field would make
`unique_rowid()`; the DMMF leaves out the arguments of `sequence()`, so that identity takes
CockroachDB's defaults. For such a column an earlier migration made, `makemigrations` writes an
`AlterField`, which django-cockroachdb runs as `SET GENERATED BY DEFAULT AS IDENTITY`, a statement
CockroachDB refuses: replace the operation with `migrations.RunSQL(sql,
state_operations=[...the AlterField...])`, where `sql` is `migrations.RunSQL.noop` if Prisma made the
table, as its column is the identity already, and
`'ALTER TABLE "T" ALTER COLUMN "c" ADD GENERATED BY DEFAULT AS IDENTITY (START WITH n)'`, with `n`
past the values already there, if Django did.
Django's CockroachDB backend resets no sequence after `loaddata` (django-cockroachdb's
`sequence_reset_sql` returns nothing), so after loading rows with their keys into such a column,
move its identity past them before the next insert, as on PostgreSQL:
`SELECT setval(pg_get_serial_sequence('"Ledger"', 'id'), coalesce(max("id"), 1), max("id") IS NOT NULL) FROM "Ledger"`.
The same holds for each `sequence()` column, a non-key one and a member of a compound `@@id`
included; a non-key `autoincrement()` column is `unique_rowid()` there and has no sequence.

On MySQL, `hekireki-sqlalchemy` keys a model whose `@id` or `@@id` is on a prefix of a column
(`@id(length: 100)` on a `@db.Text`) with `PrefixedPrimaryKey`, which the models module declares:
`create_all()` writes the key as Prisma Migrate does, ``PRIMARY KEY (`key`(100))``, for MySQL and
MariaDB, and a plain key elsewhere. Alembic's autogenerate renders it as a plain
`sa.PrimaryKeyConstraint(...)`, without the prefix: in such a migration, replace it with
`PrefixedPrimaryKey(..., mysql_length={...})` imported from the models module, as `mysql_length` is
accepted on that class only.

On MySQL, a `@default(autoincrement())` column that is not the model's single `@id` (a `@unique`
one) is `AUTO_INCREMENT` in the table the ORM makes, as Prisma Migrate makes it
(`INT NOT NULL AUTO_INCREMENT`): `hekireki-sea-orm` gives it
`column_type = "custom(\"int AUTO_INCREMENT\")"`, with the native type where there is one
(`int unsigned AUTO_INCREMENT`), and
`hekireki-sqlalchemy` marks it `info={"auto_increment": True}`, which a `CreateColumn` compiler in
the models module writes for MySQL and MariaDB. MySQL wants such a column to be a key when the table
is made: `hekireki-sqlalchemy` writes a unique key led by it as a `UniqueConstraint`, inside
`CREATE TABLE`, and SeaORM writes a `@unique` one there. A column keyed by nothing more than an
`@@index`, a `@@unique` it does not lead or, in SQLAlchemy, a unique with a descending column (in
SeaORM, by anything but `@unique`) would be keyed only after the table, so it is left without
`AUTO_INCREMENT`: make it a plain `@unique` for these ORMs to create it as Prisma Migrate does.
The models module owns the MySQL and MariaDB compiler of `CreateColumn`: one the application
registers as well replaces it, or is replaced, whichever is registered last. Alembic's
`op.add_column` writes the column without the compiler, so a migration adding such a column to an
existing table needs `ALTER TABLE ... MODIFY ... AUTO_INCREMENT` written by hand.

On PostgreSQL, hand the `MapEnums` of the `DbContext` `hekireki-efcore` writes to Npgsql:
`UseNpgsql(connectionString, AppDbContext.MapEnums)`, or `AppDbContext.MapEnums(builder)` on your
own `NpgsqlDataSourceBuilder` as well when you pass `UseNpgsql` the data source it builds. It maps
the enums, and it is also what reads a `Decimal` with no native type: that column is
`numeric(65,30)`, every value of which has 30 decimal places, and Npgsql refuses to read more than
the 28 of `System.Decimal` into a `decimal`, whatever the value ("Numeric value does not fit in a
System.Decimal"). For a schema with such a column (or a `@db.Decimal(p, s)` with `s` over 28) the
context carries a converter of its own, which `MapEnums` registers: the property stays a `decimal`
and reads what a `decimal` can hold of the value, the decimal places past the 28th rounded off, and
still fails on a value too large for it. The converter is written against `Npgsql.Internal`, the
API of Npgsql's own plugins, which Npgsql marks experimental (`NPG9001`; checked against Npgsql 10). With a
`DbConnection` passed to `UseNpgsql`, EF Core uses no data source and the converter is not
applied. `@db.Decimal(p, s)` with `s` up to 28 needs none of this. A Prisma `view` is mapped with
`ToView`, so `EnsureCreated()` and migrations leave it alone.

EF Core compares the values of a key or a unique index, so on PostgreSQL a column of one keeps a
CLR type that can be compared: a `String @db.Inet` there is a `string`, converted to the
`NpgsqlInet` the column takes and compared as an address (`10.0.0.1` is `10.0.0.1/32`), and a
scalar list an array (`long[]`) instead of a `List<T>`. Every other `@db.Inet` stays an
`NpgsqlInet` and every other list a `List<T>`. A list of `DateTime` or of `@db.Inet`, or a
`@db.Bit` / `@db.VarBit` column, in a unique index is not covered yet: EF Core still refuses it.

An integer key that is also the foreign key of a one-to-one (`id Int @id` with
`@relation(fields: [id], ...)`) takes the principal's key: EF Core's own convention copies it in and
generates no value for it. EF Core doesn't use an `@default(autoincrement())` on such a key:
`hekireki-efcore` writes no `ValueGeneratedOnAdd()` for it, so set the key, or the navigation to the
principal, before saving. On PostgreSQL the property keeps `UseSerialColumn()`, so `EnsureCreated()`
and migrations still make the `serial` column Prisma Migrate makes. On MySQL and SQLite they make the
column without `AUTO_INCREMENT` / `AUTOINCREMENT`; create the table with Prisma Migrate to keep
Prisma's.

On MySQL, `hekireki-efcore` gives a native integer or float type the C# type the MySQL provider
maps its column to, so `EnsureCreated()` and migrations make Prisma's column: `@db.TinyInt` is
`sbyte`, `@db.SmallInt` and `@db.Year` `short`, `@db.UnsignedTinyInt` `byte`, `@db.UnsignedSmallInt`
`ushort`, `@db.UnsignedMediumInt` and `@db.UnsignedInt` `uint`, `@db.UnsignedBigInt` `ulong` and
`@db.Float` `float` (a `Boolean @db.TinyInt` stays a `bool`). An `int` written to a `smallint` would
go through EF Core's unchecked cast, which writes a value out of range as another number where the
database refuses it. These properties were `int`, `long` and `double` before 0.55, so code that uses
them changes, and a column an earlier `EnsureCreated()` or migration made is altered by the next
migration.

On MySQL, a `Bytes @db.Bit(n)` is a `ulong` with the store type `bit(n)`, the type both MySQL
providers map a `bit(n)` column to, so `EnsureCreated()` and migrations make Prisma's `BIT(n)`, which
MySQL can index. Its default is the big-endian number of the bytes (`@default("AQI=")` is `258UL`).
It was a `byte[]` in a `longblob` column before 0.60, so code that uses it changes from `byte[]` to
`ulong`, and a `longblob` column an earlier `EnsureCreated()` or migration made is altered to
`bit(n)` by the next migration, which fails on a row holding more than `n` bits.

On MySQL, `hekireki-efcore` writes an index's `length:` (on `@@index`, `@unique`, `@@unique` and
`@id`) with `HasPrefixLength`, the API of Pomelo.EntityFrameworkCore.MySql and of its EF Core 10+
fork Microting.EntityFrameworkCore.MySql, and gives a TEXT or BLOB column its store type in an index
too. With Oracle's MySql.EntityFrameworkCore, add `global using MySql.EntityFrameworkCore.Extensions;`
to compile, and create those tables with Prisma Migrate, since that provider leaves the prefix out of
its DDL. Before 0.56 such a column was left as `varchar(255)` or `varbinary(3072)` in an index.

Prisma Migrate gives the join table of an implicit many-to-many relation (`_DocToTag`) no primary
key on MySQL and SQLite: a unique index `_DocToTag_AB_unique` on (`A`, `B`) and an index on `B`.
EF Core needs a key on the join entity, so `hekireki-efcore` keys it with `HasKey("A", "B")`, and
the table `EnsureCreated()` or a migration makes on those databases has a primary key on (`A`, `B`)
where Prisma's has the unique index. The rows each allows are the same; create the table with
Prisma Migrate to have Prisma's. On PostgreSQL, Prisma 6 and later key the join table with that
primary key as well.

`hekireki-eloquent` declares a model keyed by a `DateTime` or a `Decimal` `$keyType = 'string'`,
and casts the key as it casts any other column of its type, so that eager loading binds each key as
it is (Eloquent's default `'int'` binds `(int) $key`) and matches it with the foreign keys that name
it. A model keyed by a `DateTime` or an enum queries through `PrismaKeyBuilder`, which binds a date
given to `find()` or `whereKey()` as Prisma writes it and a case as its value, and a `DateTime` key's
`getKey()` and `getRouteKey()` are the date in Prisma's form. Eloquent matches a relation on a date
by Carbon's string, to the second, so two keys less than a second apart share their related rows.
Earlier versions read these keys as the driver hands them over: a `DateTime` key is now a Carbon and
a `Decimal` key the string `AsDecimal` reads, in the model and in `toArray()`. `PrismaKeyBuilder` was
`EnumKeyBuilder`, whose file a regenerated output leaves behind unused. A `DateTime` key of a model
with a many-to-many, whose join table hands the key over in each driver's own form, and a
`@db.Date` or `@db.Time` key are left to Eloquent, as are a `Bytes` and a `Float` key (Eloquent's
collections key their models by `getKey()`, and PHP makes a float an `int` as an array key, so a
collection would hold one of the models keyed `1.25` and `1.5`): they keep `'int'`, and eager loading
on them loads nothing.

A Prisma `view` is the database's own, which Prisma Migrate never creates. `hekireki-django`
marks its model `managed = False` and a `ForeignKey` to or from it `db_constraint=False` (one from it also `on_delete=DO_NOTHING`), so `migrate`
leaves it alone. GORM and SeaORM have no way for a model to say it is a view: the struct or entity
`hekireki-gorm` and `hekireki-sea-orm` write says so in its comment, and is not to be passed to
`AutoMigrate` or `Schema::create_table_from_entity`. SeaORM 1.1 also writes a foreign key for every
`belongs_to`, so the entity of a model that points at a view says that its table is not to be
created with `Schema::create_table_from_entity` either.

### Database and documents

| Provider           | Writes                              | Options                                                                                                                               |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `hekireki-atlas`   | Atlas HCL                           | `schemaName` (`public`, `main` on SQLite)                                                                                             |
| `hekireki-openapi` | OpenAPI 3.1 (`.yaml`, `.json`)      | `title`, `version`, `paths`: the CRUD of each model                                                                                   |
| `hekireki-er`      | ER diagram                          | `outputs`: files, one per extension (`.md`, `.dbml`, `.png`, `.svg`); `theme` (`light`, `dark`); `wireStyle` (`curved`, `orthogonal`) |
| `hekireki-docs`    | Schema docs (`README.md`, diagrams) | `output`: the directory; `theme` (`light`, `dark`); `wireStyle` (`curved`, `orthogonal`); `client` (`prisma`, `drizzle`, `kysely`)    |
| `hekireki-seed`    | Schema module for `hekireki seed`   |                                                                                                                                       |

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

Every generator keeps Prisma's names: a model or field without `@map` keeps the name it has in the
schema, and each ORM is told so where its own convention would say otherwise. Active Record and Ecto
take `///` lines of their own, described below.

`hekireki-drizzle` exports each table under its table name as a camelCase identifier (`users` for
`@@map("users")`, `orderItems` for `order-items`, `_2faCodes` for `2fa_codes`), with `Table` after it
where that name is one the schema module can import or declare on the provider: a drizzle column
function or one of hekireki's column helpers (`typedText`, PostgreSQL's `bit`, MySQL's `year`), a
JavaScript reserved word (`delete`), `relations`, `table`, `crypto`, `queueMicrotask`, `undefined`,
`eval`, `arguments`, an enum's export on PostgreSQL (`statusEnum`, used by a field or not), or an
export an earlier table already has (join tables come after every model). The set is fixed per
provider, so an export never changes because a field was added: on PostgreSQL `model Bit` is
`bitTable`, and its relations are `db.query.bitTable`.

`hekireki-drizzle` writes a PostgreSQL `@db.Money` as `moneyDecimal`, a `money` column read as
numeric text, as Prisma Client reads it: a relational query's rows select it as numeric, and a
plain select reads the session's `lc_monetary` form, which it takes in the C / en_US form (`$1,234.56`)
and refuses otherwise rather than read a wrong number. A value is written as its numeric text, which
PostgreSQL also reads in the `lc_monetary` form, as it does Prisma Client's: keep the database's
`lc_monetary` C or en_US. To read the column under another locale, cast it in every select with an
instance codec:

```ts
import { sql } from 'drizzle-orm'
import { nodePgCodecs } from 'drizzle-orm/node-postgres'

const db = drizzle({
  client,
  codecs: {
    ...nodePgCodecs,
    money: {
      cast: (name) => sql`${name}::numeric::text`,
      castArray: (name) => sql`${name}::numeric[]::text[]`,
    },
  },
})
```

On MySQL, a `Boolean @db.Bit(1)` is `bitBoolean`, a `bit(1)` that reads the bytes mysql2 gives and
whose default is the bit literal (``sql`b'1'` ``), and a `Bytes @db.Bit(n)` is `bytes({ type: 'bit(n)' })`.
A `bytes` column reads a relational query's nested rows from the base64 MySQL writes there. A
`Bytes @db.Bit(n)` default stays the `0x…` expression Prisma writes, which drizzle-kit 1.0.0-rc.5
alters on every push however it is written.

`hekireki-void` writes the `db/schema.ts` of a [Void](https://void.cloud/guide/database) project:
the tables `hekireki-drizzle` writes, under the same exports, from the modules Void hands
drizzle-orm out as. The datasource picks the module: `sqlite` is `void/schema-d1` (the D1 Void makes
by default), `postgresql` and `cockroachdb` are `void/schema-pg` (`database: 'pg'` in
`void.config.ts`), and `mysql` is `void/schema-mysql` (`database: 'mysql'`); `sql` is the one
`void/db` exports. Every column is given its name, so `database.casing` changes nothing.

```prisma
generator Hekireki-Void {
  provider = "hekireki-void"
  output   = "../db/schema.ts"
  relation = true
}
```

Void's drizzle-orm is 0.45, where `hekireki-drizzle` writes for 1.0, so `relation` writes one
`relations` per table (`userRelations`) for `db.query` to read `with` from, not one
`defineRelations`. `relations` is drizzle-orm's own export, which Void hands out nowhere: with
`relation`, add the `drizzle-orm` Void depends on to the project. An implicit many-to-many is read
as the rows of its join table, each of which reads the model on its other column
(`with: { tags: { with: { tag: true } } }`), drizzle-orm 0.45 having no `through`. A table named
`One` or `Many` is `oneTable` or `manyTable`.

Void makes the Better Auth tables itself and exports them as `@auth-schema`, typed as Better Auth's
Drizzle adapter types them and not as Prisma Migrate does, so `db/schema.ts` must not declare them
again. The Prisma schema holds their models like any other, each mapped to its table, and
`hekireki-void` knows them by that name, with nothing to set:

| Tables (`@@map`)                             | Made by                                    |
| -------------------------------------------- | ------------------------------------------ |
| `user`, `session`, `account`, `verification` | Better Auth                                |
| `rateLimit`                                  | `rateLimit` with `storage: 'database'`     |
| `organization`, `member`, `invitation`       | `organization`                             |
| `team`, `teamMember`                         | `organization` with `teams`                |
| `organizationRole`                           | `organization` with dynamic access control |
| `twoFactor`                                  | `twoFactor`                                |
| `jwks`                                       | `jwt`                                      |
| `deviceCode`                                 | `deviceAuthorization`                      |
| `walletAddress`                              | `siwe`                                     |

Each is imported under its name and `Table` (`userTable`, `teamMemberTable`), as Void exports it.

```prisma
model User {
  id    String @id
  posts Post[]

  @@map("user")
}

model Post {
  id       String @id
  authorId String @map("author_id")
  author   User   @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@map("post")
}
```

```ts
import { userTable } from '@auth-schema'
import { foreignKey, primaryKey, sqliteTable, text } from 'void/schema-d1'

export const post = sqliteTable(
  'post',
  { id: text('id').notNull(), authorId: text('author_id').notNull() },
  (table) => [
    primaryKey({ columns: [table.id] }),
    foreignKey({
      name: 'post_author_id_fkey',
      columns: [table.authorId],
      foreignColumns: [userTable.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)
```

A model mapped to one of them is not written, nor a PostgreSQL enum only such models use, and a
foreign key to it references the import (`foreignColumns: [userTable.id]`), by the field's Prisma
name. The name is the table's, as written: `User` without `@@map("user")` is a table of the
project. An implicit many-to-many with such a model keeps its join table, which is the project's
own; one between two such models is left out. A table of the project never takes the name of an
import. On MySQL a `String` foreign key is `varchar(191)` where Better Auth's id is `varchar(255)`
or `varchar(36)`: give the field the id's type (`@db.VarChar(255)`) to make the two alike.
`hekireki-er` and `hekireki-docs` draw and describe these models with the rest.

The list is what better-auth 1.7.30 makes with the plugins of `better-auth/plugins`. A plugin of
another package (passkey, API key, SSO, Stripe), a plugin of your own and a table the auth config
renames are not in it: the generator block declares those, and `voidSchema` below takes the whole
list. A table of the project cannot take one of these names while Void's auth is on: `member` is
imported whether or not the organization plugin is. `auth = false` declares them all like any other
table, for a project that does not use Void's auth.

With `relation`, an external table is given no `relations`: the module that declares it may give it
its own. A table of the project reads the external one where it holds the foreign key
(`author: one(userTable, { fields: [...], references: [...] })`) and through a join table; a
relation whose columns only the external table's own `relations` could name, a list of its rows or
the end of a one-to-one without the key, is left out.

`hekireki/void` exports the generator as a function, for a tool that writes `db/schema.ts` without
`prisma generate`. `schema` is the path of the schema file or of a directory of `.prisma` files, or
the schema's text; the promise resolves to the formatted file and rejects with what Prisma says of
a schema it refuses. It imports only the tables `external` names, each by the table's name in the
database and its export, and declares every table without it: a tool that reads the project's
Better Auth config passes the tables of that config, plugins and renamed tables included.

```ts
import { voidSchema } from 'hekireki/void'

const code = await voidSchema({
  schema: 'prisma/schema.prisma',
  relation: true,
  external: {
    module: '@auth-schema',
    tables: { user: 'userTable', session: 'sessionTable', account: 'accountTable' },
  },
})
```

The column helpers keep their types and what they write and read, without the codecs of drizzle-orm
1.0: a relational query's nested rows, which the database gives as JSON, may not read a `Bytes`, a
PostgreSQL `@db.Money` or a MySQL `@db.Bit` column as a plain select does. On D1, which binds no `bigint` and gives a BLOB
back as an array, a `BigInt` is sent as its digits and read back through a number, exact up to
`Number.MAX_SAFE_INTEGER`, and a `Bytes` is read from that array.

### API

| Provider                    | Writes                                     | Options                                                                                |
| --------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------- |
| `hekireki-zod-openapi-hono` | Hono app of the CRUD (`@hono/zod-openapi`) | `prisma` (`./prisma`), `auth` (`jwt`, `jwks`, `cloudflare-access`), `title`, `version` |

`hekireki-zod-openapi-hono` writes, in the directory `output` names, `openapi.yaml`: the CRUD of
each model, `GET` and `POST /users` and `GET`, `PATCH` and `DELETE /users/{id}`, with the rows as
Prisma Client reads them, fields under their Prisma names. It then runs the template of
[Hono Takibi](https://github.com/nakita628/hono-takibi) on it, `routeHandler`, which writes the
routes and their Zod schemas in one file (`routes.ts`), a file of `RouteHandler`s per model
(`handlers/`) and the app that registers each route with its handler (`index.ts`), and fills each
handler with the call to Prisma Client: `prisma.user.findMany()`, `create`, and `findFirst`,
`updateMany` and `deleteMany` by the key, answering 404 for a key no row has. The handlers import
`prisma` from the module `prisma` names, as the app entry sees it; that module exports the client:

```ts
// src/prisma.ts
import { PrismaPg } from '@prisma/adapter-pg'

import { PrismaClient } from './generated/prisma/client'

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
})
```

`GET /users` answers a page: `limit` rows (20 by default, at most 100) after `offset`, in the
order of the key, and the number of rows in all in the `X-Total-Count` header. No request reads a
whole table.

A `POST` or a `PATCH` takes only the fields a client may write. A field the server fills is left
out: `@updatedAt`, and a `@default` the database or Prisma makes (`autoincrement()`, `now()`,
`uuid()`, `cuid()`, `ulid()`, `nanoid()`, `dbgenerated()`); a plain `@default("user")` is not. A
`///` line keeps any other field from the API: `@api.readonly` answers it and never takes it,
`@api.hidden` neither answers nor takes it, and every query omits it. Zod drops a field its schema
does not have, so a request that sends one changes nothing.

```prisma
model User {
  id           Int      @id @default(autoincrement()) // answered, never taken
  email        String   @unique
  /// @api.readonly
  role         String   @default("user")              // answered, never taken
  /// @api.hidden
  passwordHash String                                  // neither answered nor taken
  createdAt    DateTime @default(now())                // answered, never taken
}
```

A required field the API never takes and that has no `@default` (`passwordHash` above) leaves
`POST /users` unable to make a row: such a model is created by a handler of your own.

With `auth`, every operation asks for a token (`bearerAuth` in the document, `cloudflareAccess`
for `cloudflare-access`, and a 401 and a 403 among its answers), and the app entry runs `auth` on every model's paths, `app.use('/users/*', auth)`.
`auth.ts`, written when it is not there and left as it is after, checks the token; a handler reads
its payload with `c.get('jwtPayload')`. A guard of a model's paths that is not in the app entry is
added again when the generator runs.

| `auth`              | The token                                                                                            | Environment                                |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `jwks`              | Signed by an issuer with a key it publishes (RS256, PS256, ES256, EdDSA)                             | `JWKS_URI`, `JWT_ISSUER`, `JWT_AUDIENCE`   |
| `jwt`               | Signed with HS256 by a secret the app shares with the issuer                                         | `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE` |
| `cloudflare-access` | Put in `Cf-Access-Jwt-Assertion` by Cloudflare Access, signed with RS256 by a key the team publishes | `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`   |

Whatever the kind, a token passes only with the `iss` and `aud` named, and with an `exp`: Hono checks `exp`
only when a token has it, so `auth.ts` refuses one without it, which would never expire. A missing
variable fails every request with 500 rather than let one through.

With `jwt` and `jwks`, the API writes every model, so a valid token also has to hold the `admin`
role, in its `role` claim (a string or an array of strings), or it is answered 403. `REQUIRED_ROLES` and `ROLE_CLAIM` in
`auth.ts` say which roles and which claim (an identity provider may put roles under a claim of its
own, such as `https://example.com/roles`); an empty `REQUIRED_ROLES` lets any valid token through.

`jwks` is safer than `jwt`: the app holds no key that signs a token, and the issuer (an identity
provider such as Auth0, Clerk or Okta) rotates and revokes them. `JWKS_URI` is https
(http only on `localhost`); the keys are cached for ten minutes and fetched again for a `kid` the
cache lacks, at most once a minute.

`cloudflare-access` is for an app behind
[Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/), on Workers
or behind a Cloudflare Tunnel. `CF_ACCESS_TEAM_DOMAIN` is the team domain
(`https://<team>.cloudflareaccess.com`), the token's `iss`, and `CF_ACCESS_AUD` the application's
Application Audience (AUD) tag. The keys come from `<team domain>/cdn-cgi/access/certs`, cached as
with `jwks`. Access's token carries no role, since its policy decides who passes, so
`REQUIRED_ROLES` starts empty there. The signature is checked all the same, so a request that
reaches the app around Access (its `workers.dev` URL, the origin's own address) is refused. The
document names the header (`cloudflareAccess`) rather than a bearer token.

With `jwt`, `JWT_SECRET` is at least 32 bytes (`openssl rand -base64 48`), shared with nothing but
the issuer, and a token lives at most an hour from its `iat` (`MAX_TOKEN_LIFETIME_SECONDS` in
`auth.ts`). A token cannot be taken back before its `exp`; only a new secret ends every token.

An `auth.ts` written by a release before 0.52.0 lets through a token without `exp`, and does not
check `iss`, `aud` or a role. Delete it and run the generator to have the current one, then set the
variables above.

A handler that has a body is kept when the generator runs again, as Hono Takibi keeps it, so a
handler changed by hand stays as it is; only an empty one is filled. A `BigInt` is answered as a
number and `Bytes` as base64, which the handler encodes and decodes with `Buffer`. `hono-takibi`
is a peer dependency: `npm install -D hono-takibi`.

### Active Record

`hekireki-activerecord` writes `app/models` from the schema: `application_record.rb` and one model
per Prisma model, as a Rails developer would write them (and `prisma_date_time.rb` where a column
needs it). What Rails works out on its own (`table_name`, `class_name`, `foreign_key`,
`inverse_of` where the names follow its conventions) is left unsaid; what the schema promises is
written: `attribute` defaults, `enum`, timestamps, associations with `dependent:` from `onDelete`,
and validations from the columns (`presence`, `uniqueness`, `length`).

Rails' own inflections decide what is left unsaid: `has_many :event_data` of `EventData` names
the class, as Rails would look for `EventDatum`. A name Rails refuses is given another: a model
named after a constant Ruby or Rails has already loaded (`Monitor`, `Set`, `Data`) is written as
`MonitorRecord`, with its table named, and a relation named after a method Active Record defines
on a record (`attributes`, `errors`) becomes the association Rails would name after its class
(`contact_attributes`), or where that is the same name, one with the model's name before it
(`organization_errors`). A column whose attribute methods Active Record defines itself (`invalid`
for `invalid?`, `hash`, `class`) leaves those methods to Active Record and is reached through an
alias with `_value` after its name (`alias_attribute :invalid_value, :invalid`), which its
validations and translations name too; such an enum column is held to its values by an `inclusion`
validation instead of `enum`. Its messages name the alias ("Hash value can't be blank") unless an
`@ar.name` names the column.

A `/// @ar.` line on a field is a validator (`presence`, `length(maximum: 255)`) added to that
field's `validates`; on a model it is a Ruby line written into the class as it is
(`has_secure_password`, `has_many :tags, through: :post_tags`, `scope ...`). A message or name
given per locale, `message: { ja: "...", en: "..." }` or `@ar.name(ja: "...")`, goes to
`config/locales/models/<model>/<locale>.yml` under the key Rails reads. From `app/models` that
directory is the application's own; from anywhere else, `locales` has to name it, relative to
`output`.

```prisma
generator Hekireki-ActiveRecord {
    provider = "hekireki-activerecord"
    output   = "../app/models"
}

/// @ar.name(ja: "やること", en: "Todo")
model Todo {
  id        Int      @id @default(autoincrement())
  /// @ar.name(ja: "タイトル", en: "Title")
  /// @ar.presence(message: { ja: "を入力してください", en: "is required" })
  /// @ar.length(maximum: 255, too_long: { ja: "%{count}文字以内で入力してください", en: "must be %{count} characters or less" })
  title     String   @db.VarChar(255)
  completed Boolean  @default(false)
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  @@map("todos")
}
```

```ruby
# app/models/todo.rb
class Todo < ApplicationRecord
  attribute :completed, default: false

  validates :title, presence: true, length: { maximum: 255 }
end
```

```yaml
# config/locales/models/todo/ja.yml
ja:
  activerecord:
    models:
      todo: 'やること'
    attributes:
      todo:
        title: 'タイトル'
    errors:
      models:
        todo:
          attributes:
            title:
              blank: 'を入力してください'
              too_long: '%{count}文字以内で入力してください'
```

The tables stay Prisma's to create, so set `config.active_record.migration_error = false` and
create the test database with `prisma migrate deploy`.

A `DateTime` is stored as Prisma Client stores it:

- Every `@updatedAt` column is bumped, not only the one aliased to `updated_at`.
- A column holding fewer than three digits of a second (`@db.Timestamp(0)`, MySQL's bare
  `@db.DateTime`) is sent Prisma's milliseconds for the database to round (`precision: 3`), where
  Active Record would cut them off first.
- A `@db.Timetz` column is read as a time, not a String. Active Record still warns
  `unknown OID 1266` once as it reads the table's columns, before the declared type takes over.
- On SQLite every `DateTime` column is declared with `PrismaDateTime`, which writes Prisma's text
  (`2030-01-02T03:04:05.678+00:00`) so that comparisons, unique indexes and ordering see both
  clients' rows alike. On SQL Server a `@db.DateTime` or `@db.SmallDateTime` column is too: it
  sends milliseconds for the server to round to 1/300 s or to the minute as Prisma's are, where
  the adapter would round or cut them first. The type is generated into `prisma_date_time.rb`
  beside the models, so Zeitwerk loads it from wherever it loads them, whatever `output` is.
- On SQLite and SQL Server, whose `CURRENT_TIMESTAMP` is text of another shape or the server's
  local time, `now()` is filled in by the model.

Keep `config.active_record.default_timezone` at `:utc`, Rails' default: with `:local`, a
`timestamp` column is written in the process's zone and Prisma reads it as UTC.

`examples/active-record` in the repository runs a fuller schema against Active Record on SQLite,
and is the place to read what each thing becomes.

### Ecto

`hekireki-ecto` writes one `Ecto.Schema` module per model. A model with a `/// @ecto` line on it
or on one of its fields also gets a `changeset/2`:

- `cast` of every field it can write;
- `validate_required` of the required fields Prisma gives no default;
- a `unique_constraint` for each `@unique` and `@@unique`;
- a `foreign_key_constraint` for each foreign key;
- a `no_assoc_constraint` for each `has_one` or `has_many` whose rows the database will not let
  go of (`Restrict` or `NoAction` on delete, which Prisma makes of a required relation that names
  neither), so a refused delete is an error on the association.

Each constraint is named as the database reports it: Prisma's `<table>_<columns>_key` and
`_fkey`, cut to the database's limit in bytes as Prisma cuts them, or the `map:` given. On SQLite
a unique key takes the name Ecto derives itself, and a foreign key gets no constraint, since
SQLite names none when it refuses a row; with `relationMode = "prisma"` there is no foreign key in
the database to report.

A `/// @ecto.` line on a field is an `Ecto.Changeset` function that takes the field first, written
without the field: `validate_length(max: 50)`, or `validate_required(message: "...")` for a
message of the field's own. `unique_constraint(message: "...")` on a `@unique` field and
`foreign_key_constraint(message: "...")` on a foreign key give the constraint its message. On a
relation field, `assoc_constraint` (the side with the key) puts a missing row's error on the
association, and `no_assoc_constraint(message: "...")` on a `has_one` or `has_many` gives a refused
delete its message (or asks for one where the database cascades).

On a model, a line is a step of the pipeline written as it is (`validate_confirmation(:password)`);
`unique_constraint([:a, :b], message: "...")` on the fields of a `@@unique` gives that constraint
its message; `cast(empty_values: [])` hands its options to the changeset's `cast`; and a bare
`/// @ecto` asks for the changeset with nothing added. With empty values of the model's own, `""`
is a value, as it is to the column, so the required fields are checked by a `validate_not_null`
written into the module, which counts only `nil` as missing (`validate_required` would count `""`
too); a field's own `validate_required` line keeps Ecto's meaning. Ecto has no association for a
foreign key of several columns, so the constraints of one are `foreign_key_constraint`s with the
error on the relation's name.

```prisma
model User {
  id    Int     @id @default(autoincrement())
  /// @ecto.validate_required(message: "名前を入力してください")
  /// @ecto.validate_length(max: 50, message: "%{count}文字以内で入力してください")
  name  String
  age   Int?
  email String? @unique
}
```

```elixir
def changeset(user, attrs) do
  user
  |> cast(attrs, [:name, :age, :email])
  |> validate_required([:name], message: "名前を入力してください")
  |> validate_length(:name, max: 50, message: "%{count}文字以内で入力してください")
  |> unique_constraint(:email, name: "User_email_key")
end
```

A `DateTime` is kept as Prisma Client keeps it, through modules written alongside the schemas:
`PrismaDateTime` holds the instant in UTC in milliseconds (on SQLite the text Prisma writes,
`2030-01-01T09:00:00.000+00:00`, so an equality or a range finds Prisma's rows), `PrismaDate` a
`@db.Date` and `PrismaTime` a `@db.Time` or `@db.Timetz`. `now()` and `@updatedAt` are
`timestamps()` calls of those types. An optional `@updatedAt` is stored as null on insert only when
given by `Ecto.Changeset.force_change/3`, as a struct's `nil` is no change. On PostgreSQL and MySQL
the module's documentation names the session time zone a `@db.Timestamptz`, `@db.Timetz` or
`TIMESTAMP` column needs.

A `Json` is kept in `PrismaJson`, written alongside them too: Ecto's `:map` loads a JSON object
only, and a `Json` column holds any JSON value, so an array, a string, a number or a boolean that
Prisma Client wrote reads back as it is (on SQLite as the column keeps it: a `1.0` is `1`), and an
`@default("[]")` is a default of the field.
On MySQL, the type cannot tell a JSON string MyXQL decoded from the JSON text MariaDB keeps in its
`LONGTEXT` column, so by default it decodes a value that is JSON text: a MySQL string such as
`"12345"`, `"true"` or `"null"` then loads as a number, a boolean or `nil`. `mysqlFlavor = "mysql"`
keeps every MySQL string as it is, and `mysqlFlavor = "mariadb"` decodes every MariaDB value.

A `String @db.Inet` is kept in `PrismaInet`, written alongside them as well: Postgrex sends an
`inet` column only from a `%Postgrex.INET{}`, so a `:string` field could not insert an address. The
field holds the address as the text Prisma Client reads and writes (`10.0.0.1`, `10.0.0.0/8`),
and an address that is not one is refused by the changeset's cast. It takes an address in its
canonical form only: `10.0.0.0/8`, not PostgreSQL's abbreviated `10/8` or zero-padded octets such
as `010.0.0.1`, which the cast refuses (and an `@default` written that way does not compile).

A `uuid()` or `uuid(7)` key without `@db.Uuid` or `@db.UniqueIdentifier` is a text column, so it
is a `:string` key that `Repo.insert/2` fills with `Ecto.UUID.generate()` (`generate(version: 7)`
for `uuid(7)`, Ecto 3.14 or later). A `ulid()` key is a text column too, a `:string` key filled
with `Ecto.ULID.generate()` from ecto_ulid_next. As in Prisma Client, an id you give is neither
checked nor lower-cased. `Repo.insert_all/3` fills only an `autoincrement()` key and a `uuid()` key of a
`@db.Uuid` or `@db.UniqueIdentifier` column (`:id` and `:binary_id`), so its rows need an `id` of
their own for any other generated key (a text `uuid()`, a `uuid(7)`, a `ulid()`), as they need a
value for a `uuid()` or `ulid()` field that is not the key.

On SQL Server, a `String @db.UniqueIdentifier` is `Tds.Ecto.UUID`, so the changeset's cast
refuses a malformed GUID as `Ecto.UUID` does. A key (a `uuid()` key among them), a foreign key and
a field a foreign key references are `:binary_id`, as the keys that match them are, except a
`uuid(7)` key and a field with a `uuid()` or `uuid(7)` default, which Ecto fills through
`Tds.Ecto.UUID`. `:binary_id` casts any binary, so a malformed GUID in one of those keys passes
the changeset and `Repo.insert` raises `Ecto.ChangeError`. The Tds adapter loads and dumps
both in SQL Server's byte order, where `Ecto.UUID` would write the bytes of another GUID and
`:string` would hold the raw bytes.

`examples/ecto` in the repository runs a schema against Ecto on SQLite.

## Studio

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

![The rows of the User model](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/assets/img/studio-data.png)

**Run SQL** with completion from the schema. The ER diagram marks the tables a statement reads,
and the result comes with the TypeScript types of its rows.

![A SELECT typed in the SQL console](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/assets/img/studio-sql.gif)

**Try Prisma Client calls** and see the SQL each one sends.

![prisma.user.findMany() in the Prisma Client playground](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/assets/img/studio-prisma-client.gif)

**Edit the schema** beside its ER diagram, which follows the file as it changes.

![The Prisma schema editor and the ER diagram](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/assets/img/studio-prisma-schema.png)

**Read the docs** of every model: its fields, and an example of each operation.

![The generated docs of the User model](https://raw.githubusercontent.com/nakita628/hekireki/refs/heads/main/assets/img/studio-docs.png)

## Seed

```bash
npx hekireki seed                    # Through the project's Prisma Client
npx hekireki seed --sql seed.sql     # Or as a SQL script
```

The `hekireki-seed` generator writes a schema module; `hekireki.config.ts` imports it and is typed
against it, so each model's fields are known as the config is written.

```ts
// hekireki.config.ts
import { defineConfig } from 'hekireki'

import { schema } from './prisma/seed/schema' // written by the hekireki-seed generator

export default defineConfig(schema, {
  seed: 42,
  models: {
    User: { count: 100, fields: { age: { min: 18, max: 65 } } },
    Tag: { data: [{ label: 'prisma' }, { label: 'effect' }] },
  },
})
```

Every foreign key, unique constraint and enum is respected.

## License

MIT. See [LICENSE](https://github.com/nakita628/hekireki?tab=MIT-1-ov-file).
