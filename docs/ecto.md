# Ecto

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
