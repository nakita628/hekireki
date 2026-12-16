# Active Record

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
