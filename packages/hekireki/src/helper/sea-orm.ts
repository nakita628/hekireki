import type { DMMF } from '@prisma/generator-helper'

import { stripAnnotations } from '../annotation/index.js'
import { constraintName, makePascalCase, makeSnakeCase } from '../naming/case.js'
import { allocate } from '../naming/index.js'
import {
  nativeArgs,
  isAutoincrement,
  isFunctionDefault,
  primaryKeyFields,
  relationEnds,
} from '../prisma/model.js'

const PRISMA_TO_RUST: { [k: string]: string } = {
  String: 'String',
  Int: 'i32',
  BigInt: 'i64',
  Float: 'f64',
  Decimal: 'Decimal',
  Boolean: 'bool',
  // Prisma DateTime is timestamp without time zone on PostgreSQL; sqlx only
  // decodes that as NaiveDateTime (sea-orm's DateTime), not DateTime<Utc>.
  DateTime: 'DateTime',
  Json: 'Json',
  Bytes: 'Vec<u8>',
}

function lookup(table: { readonly [key: string]: string }, key: string) {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

// The Rust type of a native type, under the Prisma type and the native type where it is the Rust
// type of that Prisma type alone.
const NATIVE_RUST_TYPES: { readonly [nativeType: string]: string } = {
  Uuid: 'Uuid',
  'Int SmallInt': 'i16',
  'Int TinyInt': 'i8',
  UnsignedTinyInt: 'u8',
  UnsignedSmallInt: 'u16',
  UnsignedMediumInt: 'u32',
  UnsignedInt: 'u32',
  UnsignedBigInt: 'u64',
  Year: 'u16',
  Oid: 'u32',
  'Float Real': 'f32',
  Timestamptz: 'DateTimeWithTimeZone',
  Date: 'Date',
  Time: 'Time',
}

// The Rust type of a DateTime column where it is not the Prisma-scalar default. On SQLite the
// instant is text that is compared as text, and Prisma writes it with exactly three decimals
// (`2030-01-02T03:04:05.000+00:00`); sqlx writes DateTimeUtc with none on a whole second and
// DateTime as `2030-01-02 03:04:05.678`, so the column is a PrismaDateTime (prisma_date_time.rs)
// that writes Prisma's text. sqlx reads a MySQL TIMESTAMP only as DateTime<Utc>. A `String
// @db.Uuid` is a `uuid` column, which sqlx-postgres neither binds a String to (PostgreSQL does not
// cast a `text` parameter to `uuid`) nor decodes into one: it is a Uuid. sqlx decodes a `smallint`
// only into an i16 and a MySQL `TINYINT` only into an i8, which sea-orm reads as SmallInteger and
// TinyInteger. sqlx-mysql decodes an `UNSIGNED` integer or a `YEAR` only into an unsigned Rust
// integer as wide as the column, and sqlx-postgres a `real` only into an f32 and an `oid` only
// into a u32 (which sea-orm reads through sqlx's Oid).
function rustTypeForNative(field: DMMF.Field, provider?: string) {
  const nativeName = field.nativeType?.[0]
  if (nativeName === 'Timestamp' && provider === 'mysql') return 'DateTimeUtc'
  if (nativeName !== undefined) {
    const native =
      lookup(NATIVE_RUST_TYPES, `${field.type} ${nativeName}`) ??
      lookup(NATIVE_RUST_TYPES, nativeName)
    if (native !== undefined) return native
  }
  if (field.type === 'DateTime' && provider === 'sqlite') return 'PrismaDateTime'
  return null
}

// For each Rust type a DateTime column can have: how the DateTimeUtc `now` becomes one, and the
// part of an ISO instant (`2024-01-15T10:30:00.000Z`) its FromStr reads.
const DATE_TIME_FORMS = {
  DateTime: { fromUtc: '.naive_utc()', text: [0, -1] },
  DateTimeUtc: { fromUtc: '', text: [0] },
  PrismaDateTime: { fromUtc: '.into()', text: [0] },
  DateTimeWithTimeZone: { fromUtc: '.fixed_offset()', text: [0] },
  Date: { fromUtc: '.date_naive()', text: [0, 10] },
  Time: { fromUtc: '.time()', text: [11, -1] },
} as const satisfies Readonly<
  Record<string, { readonly fromUtc: string; readonly text: readonly [number, number?] }>
>

function isDateTimeForm(type: string): type is keyof typeof DATE_TIME_FORMS {
  return Object.hasOwn(DATE_TIME_FORMS, type)
}

export function prismaTypeToRustType(type: string, isRequired: boolean) {
  const base = PRISMA_TO_RUST[type] ?? 'String'
  if (!isRequired) {
    return `Option<${base}>`
  }
  return base
}

const RUST_KEYWORDS = new Set([
  'as',
  'break',
  'const',
  'continue',
  'crate',
  'dyn',
  'else',
  'enum',
  'extern',
  'false',
  'fn',
  'for',
  'if',
  'impl',
  'in',
  'let',
  'loop',
  'match',
  'mod',
  'move',
  'mut',
  'pub',
  'ref',
  'return',
  'self',
  'Self',
  'static',
  'struct',
  'super',
  'trait',
  'true',
  'type',
  'unsafe',
  'use',
  'where',
  'while',
  'async',
  'await',
  'abstract',
  'become',
  'box',
  'do',
  'final',
  'macro',
  'override',
  'priv',
  'typeof',
  'unsized',
  'virtual',
  'yield',
  'try',
  'gen',
])
// These four keywords cannot be written as raw identifiers (`r#self` is illegal),
// so a field named after one is renamed and its column preserved via column_name.
const RUST_NON_RAW = new Set(['self', 'Self', 'crate', 'super'])

// Maps a snake_case field name to a valid Rust struct-field identifier, plus the
// column name sea-orm will derive from that identifier (it strips a leading r#).
function rustFieldIdent(snake: string) {
  if (!RUST_KEYWORDS.has(snake)) return { ident: snake, derivedColumn: snake }
  if (RUST_NON_RAW.has(snake)) return { ident: `${snake}_`, derivedColumn: `${snake}_` }
  return { ident: `r#${snake}`, derivedColumn: snake }
}

/**
 * The module a model, an enum or a join table is written as: its name in snake_case, a raw
 * identifier where that is a Rust keyword, in a file named without the `r#`.
 *
 * @example
 * ```rust
 * pub mod r#type; // type.rs
 * use super::r#type::Type;
 * ```
 */
export function rustModule(name: string) {
  const { ident } = rustFieldIdent(makeSnakeCase(name))
  return { ident, file: `${ident.startsWith('r#') ? ident.slice(2) : ident}.rs` }
}

/**
 * The Rust name of each scalar field of a model, the column sea-orm derives from it and the
 * `Column` variant DeriveEntityModel makes of it. Two fields can become one name in snake_case
 * (`createdAt` beside the `created_at` an OAuth provider returns): the one already written that
 * way keeps it, and the other is numbered (`created_at1`, variant `CreatedAt1`), which
 * `column_name` maps back to its own column.
 */
function seaOrmFieldNames(model: DMMF.Model) {
  const candidates = model.fields
    .filter((f) => f.kind !== 'object')
    .map((f) => ({ key: f.name, candidate: makeSnakeCase(f.name) }))
  const names = allocate(
    [
      ...candidates.filter((c) => c.candidate === c.key),
      ...candidates.filter((c) => c.candidate !== c.key),
    ],
    [],
    (name) => name,
  )
  return new Map(
    candidates.map(({ key, candidate }) => {
      const name = names.get(key) ?? candidate
      return [key, { ...rustFieldIdent(name), variant: makePascalCase(name) }]
    }),
  )
}

// The `Column` variant of a field of the named model.
function columnVariant(models: readonly DMMF.Model[], modelName: string, fieldName: string) {
  const model = models.find((m) => m.name === modelName)
  return (
    (model === undefined ? undefined : seaOrmFieldNames(model).get(fieldName)?.variant) ??
    makePascalCase(fieldName)
  )
}

/**
 * A method chain on a relation followed by `suffix`, laid out as rustfmt lays it out: on one
 * line while it fits in 100 columns and, with more than one call, the chain takes no more than
 * 60 (`chain_width`); otherwise one call per line under the path. Where the path alone does not
 * fit, rustfmt leaves the line as it is.
 *
 * @example
 * ```rust
 *         Relation::Author.def()
 *             super::block_version_to_resource::Relation::BlockVersion
 *                 .def()
 *                 .rev(),
 * ```
 */
function relationChain(indent: string, path: string, calls: readonly string[], suffix: string) {
  const line = `${indent}${path}${calls.join('')}${suffix}`
  const fits = line.length <= 100 && (calls.length === 1 || `${path}${calls.join('')}`.length <= 60)
  const broken = [
    `${indent}${path}`,
    ...calls.map((call, i) => `${indent}    ${call}${i === calls.length - 1 ? suffix : ''}`),
  ]
  return fits || broken.some((part) => part.length > 100) ? line : broken.join('\n')
}

/**
 * The body of `via()`: the relation from the join table back to this model, in `Some`, which
 * rustfmt opens onto lines of its own when the chain inside is broken.
 *
 * @example
 * ```rust
 *         Some(super::post_to_tag::Relation::Post.def().rev())
 *         Some(
 *             super::block_version_to_resource::Relation::BlockVersion
 *                 .def()
 *                 .rev(),
 *         )
 * ```
 */
function viaBody(path: string) {
  const line = `        Some(${path}.def().rev())`
  const inner = relationChain('            ', path, ['.def()', '.rev()'], ',')
  return inner.includes('\n') ? `        Some(\n${inner}\n        )` : line
}

// The sea-orm column type of a native type whose column is the same for every argument; one not
// here (`Timestamp` among them) is left to the Rust type. `Uuid`, `SmallInt`, `TinyInt`, the
// unsigned integers and `Real` are: the Rust type is a Uuid, an i16, an i8, a u8 to u64 or an f32,
// which sea-orm reads as the column type `Uuid`, `SmallInteger`, `TinyInteger`, `TinyUnsigned` to
// `BigUnsigned` or `Float` (`real` on PostgreSQL).
const NATIVE_COLUMN_TYPES: { readonly [nativeType: string]: string } = {
  Text: 'Text',
  DoublePrecision: 'Double',
  Double: 'Double',
  Float: 'Float',
  Year: 'Year',
  Timestamptz: 'TimestampWithTimeZone',
  Date: 'Date',
  Time: 'Time',
  JsonB: 'JsonBinary',
  Blob: 'Blob',
  Inet: 'Inet',
  Money: 'Money(None)',
}

// The native types sea-query has no column type for, as the database names them.
const CUSTOM_NATIVE_TYPES: { readonly [nativeType: string]: string } = {
  TinyText: 'tinytext',
  MediumText: 'mediumtext',
  LongText: 'longtext',
  TinyBlob: 'tinyblob',
  MediumBlob: 'mediumblob',
  LongBlob: 'longblob',
  MediumInt: 'mediumint',
  UnsignedMediumInt: 'mediumint unsigned',
  Xml: 'xml',
  Citext: 'citext',
  Oid: 'oid',
}

// The date-time native types that take a precision, as the database names them. sea-query writes
// none, so a column of another precision than the database gives one without (none on MySQL, six
// digits on PostgreSQL) is a custom type.
const FRACTIONAL_NATIVE_TYPES: { readonly [nativeType: string]: string } = {
  DateTime: 'datetime',
  Timestamp: 'timestamp',
  Timestamptz: 'timestamptz',
  Time: 'time',
}

// The column Prisma Migrate creates for a field without a native type, where sea-orm would derive
// another from the Rust type: on MySQL `varchar(191)`, `decimal(65,30)`, `datetime(3)` and
// `longblob` (not `varchar(255)`, `decimal`, `datetime` and `varbinary(255)`); on PostgreSQL
// `text`, `numeric(65,30)`, `timestamp(3)` and `jsonb` (not `varchar`, `numeric`, `timestamp` and
// `json`); on SQLite `TEXT` and `BLOB` (not `varchar` and `varbinary_blob`).
const SCALAR_COLUMN_TYPES: {
  readonly [provider: string]: { readonly [prismaType: string]: string }
} = {
  mysql: {
    String: 'String(StringLen::N(191))',
    Decimal: 'Decimal(Some((65, 30)))',
    DateTime: 'custom("datetime(3)")',
    Bytes: 'custom("longblob")',
  },
  postgresql: {
    String: 'Text',
    Decimal: 'Decimal(Some((65, 30)))',
    DateTime: 'custom("timestamp(3)")',
    Json: 'JsonBinary',
  },
  sqlite: {
    String: 'Text',
    Bytes: 'Blob',
  },
}

function optionalLength(length: string | undefined) {
  return length === undefined ? 'None' : `Some(${length})`
}

// The column type of a native type whose arguments are its size, or undefined for another.
function sizedColumnType(
  type: string,
  nativeName: string,
  first: string | undefined,
  second: string | undefined,
) {
  switch (nativeName) {
    case 'VarChar':
      return first === undefined ? null : `String(StringLen::N(${first}))`
    case 'Char':
      return `Char(${optionalLength(first)})`
    case 'Decimal':
      return second === undefined ? 'Decimal(None)' : `Decimal(Some((${first}, ${second})))`
    case 'VarBinary':
      return first === undefined ? null : `VarBinary(StringLen::N(${first}))`
    case 'Binary':
      return `Binary(${first ?? 1})`
    // sqlx decodes no Vec<u8> from a MySQL BIT, so a `Bytes @db.Bit` keeps the column it had.
    case 'Bit':
      return type === 'Bytes' ? null : `Bit(${optionalLength(first)})`
    case 'VarBit':
      return first === undefined ? 'custom("varbit")' : `VarBit(${first})`
    default:
      return undefined
  }
}

function nativeColumnType(field: DMMF.Field, provider: string | undefined) {
  const [nativeName] = field.nativeType ?? ['']
  const [first, second] = nativeArgs(field)
  const fractional = lookup(FRACTIONAL_NATIVE_TYPES, nativeName)
  const defaultPrecision = provider === 'mysql' ? 0 : 6
  if (fractional !== undefined && first !== undefined && Number(first) !== defaultPrecision) {
    return `custom("${fractional}(${first})")`
  }
  const sized = sizedColumnType(field.type, nativeName, first, second)
  if (sized !== undefined) return sized
  const custom = lookup(CUSTOM_NATIVE_TYPES, nativeName)
  if (custom !== undefined) return `custom("${custom}")`
  return lookup(NATIVE_COLUMN_TYPES, nativeName) ?? null
}

// CockroachDB takes PostgreSQL's types and the pgsql driver, as Prisma's connector does.
function columnDialect(provider: string | undefined) {
  return provider === 'cockroachdb' ? 'postgresql' : provider
}

/**
 * The sea-orm column type (a `ColumnType` variant or constructor) of the column Prisma Migrate
 * creates for a field, where it is not the one sea-orm derives from the Rust type; a list is an
 * array of it.
 *
 * @example
 * ```rust
 * #[sea_orm(column_type = "Decimal(Some((65, 30)))")]
 * #[sea_orm(column_type = "custom(\"longblob\")")]
 * #[sea_orm(column_type = "Array(RcOrArc::new(ColumnType::Text))")]
 * ```
 */
export function resolveSeaOrmColumnType(field: DMMF.Field, provider?: string) {
  if (field.kind !== 'scalar') return null
  const dialect = columnDialect(provider)
  const columnType =
    field.nativeType === undefined || field.nativeType === null
      ? (lookup(SCALAR_COLUMN_TYPES[dialect ?? ''] ?? {}, field.type) ?? null)
      : nativeColumnType(field, dialect)
  if (columnType === null || !field.isList) return columnType
  return `Array(RcOrArc::new(ColumnType::${columnType}))`
}

// The PostgreSQL types sqlx binds no String to and decodes none from, and the type each is read
// back as. An `inet` is read as a `name`: its cast to text writes the netmask of a host
// (`10.0.0.1/32`), while there is no cast to name, so PostgreSQL writes it as it prints it
// (`10.0.0.1`, what Prisma Client reads), which sqlx decodes into a String as it does a text.
const TEXT_NATIVE_TYPES: { readonly [nativeType: string]: string } = {
  Inet: 'name',
  Xml: 'text',
  Bit: 'text',
  VarBit: 'text',
}

/**
 * The casts a PostgreSQL column takes on its way out of the database and into it, as `select_as`
 * and `save_as`. An `inet`, `xml`, `bit` or `varbit` column is read as text (an `inet` as a
 * `name`) and written from it (`CAST($1 AS inet)`: PostgreSQL does not cast a `text` parameter to
 * one of these of itself), and a `money` column, which sqlx decodes no Decimal from, is read as
 * `numeric`.
 *
 * @example
 * ```rust
 * #[sea_orm(column_type = "Inet", select_as = "name", save_as = "inet")]
 * ```
 */
function seaOrmCasts(field: DMMF.Field, provider?: string) {
  if (
    columnDialect(provider) !== 'postgresql' ||
    field.kind !== 'scalar' ||
    field.nativeType === undefined ||
    field.nativeType === null
  ) {
    return null
  }
  const [nativeName] = field.nativeType
  const [first] = nativeArgs(field)
  const list = field.isList ? '[]' : ''
  const readAs = lookup(TEXT_NATIVE_TYPES, nativeName)
  if (field.type === 'String' && readAs !== undefined) {
    const sqlType = `${nativeName.toLowerCase()}${first === undefined ? '' : `(${first})`}`
    return { selectAs: `${readAs}${list}`, saveAs: `${sqlType}${list}` }
  }
  if (field.type === 'Decimal' && nativeName === 'Money') {
    return { selectAs: `numeric${list}`, saveAs: `money${list}` }
  }
  return null
}

function generatedIdExpr(field: DMMF.Field) {
  if (!isFunctionDefault(field.default)) return null
  // A `@db.Uuid` field is a Uuid, so it takes the value itself; a ULID is not the text of one
  // (Prisma Client's own insert of it fails on the column), so nothing is generated for it.
  const isUuid = rustTypeForNative(field) === 'Uuid'
  if (field.default.name === 'uuid') {
    const call = field.default.args[0] === 7 ? 'uuid::Uuid::now_v7()' : 'uuid::Uuid::new_v4()'
    return isUuid ? call : `${call}.to_string()`
  }
  // Ulid::generate is the ulid crate 3.x API (1.x/2.x had Ulid::new).
  if (field.default.name === 'ulid') return isUuid ? null : 'ulid::Ulid::generate().to_string()'
  return null
}

function formatRustDefault(def: DMMF.Field['default']) {
  if (def === undefined) return null
  if (typeof def === 'boolean') return def ? 'true' : 'false'
  if (typeof def === 'number') return String(def)
  return typeof def === 'string' ? rustString(def) : null
}

/** A Rust string literal: a backslash, a quote and a line break are escaped. */
function rustString(value: string) {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
  return `"${escaped}"`
}

// The columns rustfmt counts for a character: two for a wide one (CJK, most emoji), none for a
// combining mark, one otherwise.
const WIDE =
  /[\p{Emoji_Presentation}ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{20000}-\u{3FFFF}]/u

const COMBINING = /\p{Mn}/u

function charWidth(char: string) {
  if (WIDE.test(char)) return 2
  return COMBINING.test(char) ? 0 : 1
}

function displayWidth(text: string) {
  let width = 0
  for (const char of text) {
    width += charWidth(char)
  }
  return width
}

/**
 * A `#[sea_orm(...)]` attribute at `indent`, laid out as rustfmt lays it out: on one line while
 * that line fits in 100 columns (99 on a field or a variant, where rustfmt keeps one for the
 * comma after it) and, with more than one argument, the arguments take no more than 70
 * (`attr_fn_like_width`); otherwise one argument per line.
 *
 * @example
 * ```rust
 * #[sea_orm(column_name = "jsonArr", default_value = "[]")]
 * #[sea_orm(
 *     column_name = "jsonObj",
 *     default_value = "{\"a\":1,\"b\":[true,null,\"x\"]}"
 * )]
 * ```
 */
export function seaOrmAttribute(indent: string, args: readonly string[]) {
  const inline = `${indent}#[sea_orm(${args.join(', ')})]`
  const fits = displayWidth(inline) <= (indent === '' ? 100 : 99)
  return fits && (args.length === 1 || displayWidth(args.join(', ')) <= 70)
    ? inline
    : [
        `${indent}#[sea_orm(`,
        args.map((arg) => `${indent}    ${arg}`).join(',\n'),
        `${indent})]`,
      ].join('\n')
}

/**
 * A struct field, with its type on a line of its own where rustfmt would put it: when the one
 * line runs past 100 columns.
 *
 * @example
 * ```rust
 * pub author_id: i32,
 * pub extraordinarily_long_model_name_for_testing_rustfmt_width_limits_in_generated_code_id:
 *     String,
 * ```
 */
function rustField(name: string, type: string) {
  const line = `    pub ${name}: ${type},`
  return displayWidth(line) > 100 ? `    pub ${name}:\n        ${type},` : line
}

/**
 * The header of `impl Related<...> for Entity`, broken before `for` as rustfmt breaks it when
 * the one line runs past 100 columns.
 *
 * @example
 * ```rust
 * impl Related<super::post::Entity> for Entity {
 * impl Related<super::another_extraordinarily_long_child_model_name_for_testing_widths::Entity>
 *     for Entity
 * {
 * ```
 */
function relatedImplHeader(targetModule: string) {
  const line = `impl Related<super::${targetModule}::Entity> for Entity {`
  return displayWidth(line) > 100
    ? `impl Related<super::${targetModule}::Entity>\n    for Entity\n{`
    : line
}

// An enum default arrives as the Prisma-level value name; the column
// stores the @map-ped database value.
function enumMappedDefault(field: DMMF.Field, enums: readonly DMMF.DatamodelEnum[] | undefined) {
  if (field.kind !== 'enum' || typeof field.default !== 'string') return null
  return (
    enums?.find((e) => e.name === field.type)?.values.find((v) => v.name === field.default)
      ?.dbName ?? null
  )
}

// The `column_type` argument of a column type, its quotes escaped in the Rust string.
function columnTypePart(columnType: string) {
  return `column_type = "${columnType.replaceAll('"', '\\"')}"`
}

// The integer native types MySQL takes AUTO_INCREMENT on, `UnsignedInt` as `int unsigned`.
const MYSQL_INTEGER_NATIVE_TYPE = /^(Unsigned)?(TinyInt|SmallInt|MediumInt|Int|BigInt)$/u

// The MySQL type of an autoincrement column, as `create_table_from_entity` writes it for the Rust
// type: `int` for an Int and `bigint` for a BigInt, or the native type (`int unsigned`).
function mysqlIntegerType(field: DMMF.Field) {
  const nativeName = field.nativeType?.[0]
  if (nativeName === undefined) return field.type === 'BigInt' ? 'bigint' : 'int'
  const match = MYSQL_INTEGER_NATIVE_TYPE.exec(nativeName)
  if (match === null) return null
  const [, unsigned, name] = match
  return `${name?.toLowerCase()}${unsigned === undefined ? '' : ' unsigned'}`
}

// The serial type of an autoincrement column sea-orm does not make auto_increment itself: one off
// the key (a `@unique` one) or in a composite key. sea-orm's `auto_increment` is one flag of the
// entity's primary key, which `create_table_from_entity` gives only a single key column, so
// PostgreSQL's column is a custom `serial` (`bigserial` for a BigInt, `smallserial` for a
// `@db.SmallInt`) and MySQL's a custom `<type> AUTO_INCREMENT` (`int unsigned AUTO_INCREMENT`),
// as Prisma Migrate creates them. MySQL takes AUTO_INCREMENT only on a column keyed in CREATE
// TABLE itself, which sea-orm writes for a `#[sea_orm(unique)]` one alone (an index comes after
// the table), so a MySQL column without `@unique` keeps its type, as does a CockroachDB one.
function serialColumnType(
  field: DMMF.Field,
  isPk: boolean,
  isCompositePk: boolean,
  provider: string | undefined,
) {
  if ((isPk && !isCompositePk) || !isAutoincrement(field)) return null
  if (provider === 'mysql') {
    if (!field.isUnique) return null
    const type = mysqlIntegerType(field)
    return type === null ? null : `custom("${type} AUTO_INCREMENT")`
  }
  if (provider !== 'postgresql') return null
  if (field.type === 'BigInt') return 'custom("bigserial")'
  return field.nativeType?.[0] === 'SmallInt' ? 'custom("smallserial")' : 'custom("serial")'
}

function columnAttributeParts(
  field: DMMF.Field,
  isPk: boolean,
  isCompositePk: boolean,
  derivedColumn: string | undefined,
  enums: readonly DMMF.DatamodelEnum[] | undefined,
  provider: string | undefined,
) {
  const columnParts: string[] = []

  // column_name: emit when the real column differs from the one sea-orm derives
  // from the (possibly keyword-escaped) Rust field identifier.
  const columnName = field.dbName ?? field.name
  const snakeName = derivedColumn ?? makeSnakeCase(field.name)
  if (columnName !== snakeName) {
    columnParts.push(`column_name = "${columnName}"`)
  }

  const colType =
    serialColumnType(field, isPk, isCompositePk, provider) ??
    resolveSeaOrmColumnType(field, provider)
  if (colType !== null) {
    columnParts.push(columnTypePart(colType))
  }
  const casts = seaOrmCasts(field, provider)
  if (casts !== null) {
    columnParts.push(`select_as = "${casts.selectAs}"`, `save_as = "${casts.saveAs}"`)
  }

  // A DateTime default (now() or a literal) is filled in by ActiveModelBehavior, as Prisma Client
  // does: sea-query would write a literal back as `2024-01-15 10:30:00 +00:00`.
  if ((!isPk || isCompositePk) && field.type !== 'DateTime') {
    const defaultVal = formatRustDefault(enumMappedDefault(field, enums) ?? field.default)
    if (defaultVal !== null) {
      columnParts.push(`default_value = ${defaultVal}`)
    }
  }
  const defaultExpr =
    databaseDefaultExpr(field, provider) ?? rowidDefaultExpr(field, isPk, isCompositePk, provider)
  if (defaultExpr !== null) {
    columnParts.push(`default_expr = ${rustString(defaultExpr)}`)
  }
  return columnParts
}

/**
 * The `default_expr` of a default the database fills: `now()` and `dbgenerated("...")`. sea-orm
 * leaves it out of an insert's values either way, but `Schema::create_table_from_entity` writes it
 * as the column's DEFAULT, the one Prisma Migrate writes, so a row inserted past the entity has
 * these columns filled. A literal DateTime default and a literal default on a single-column key
 * still have none.
 *
 * @example
 * ```rust
 * #[sea_orm(default_expr = "Expr::current_timestamp()")]
 * #[sea_orm(default_expr = "Expr::cust(\"gen_random_uuid()::text\")")]
 * ```
 */
function databaseDefaultExpr(field: DMMF.Field, provider: string | undefined) {
  if (!isFunctionDefault(field.default)) return null
  if (field.default.name === 'now') {
    const now = nowSql(field, provider)
    if (now === null) return null
    return now === 'CURRENT_TIMESTAMP' ? 'Expr::current_timestamp()' : `Expr::cust("${now}")`
  }
  const [sql] = field.default.args
  if (field.default.name !== 'dbgenerated' || typeof sql !== 'string' || sql === '') return null
  return `Expr::cust(${rustString(sql)})`
}

// CockroachDB's DEFAULT for an autoincrement column off the single key (a `@unique` one, or one of a
// composite key), as Prisma Migrate creates it: sea-orm's `auto_increment` makes only a single key
// column the database's to fill, and `create_table_from_entity` would leave this one with none.
function rowidDefaultExpr(
  field: DMMF.Field,
  isPk: boolean,
  isCompositePk: boolean,
  provider: string | undefined,
) {
  if (provider !== 'cockroachdb' || (isPk && !isCompositePk) || !isAutoincrement(field)) return null
  return 'Expr::cust("unique_rowid()")'
}

// The DEFAULT Prisma Migrate writes for now(). MySQL takes CURRENT_TIMESTAMP as the default of a
// DATETIME(n) or TIMESTAMP(n) column only at the column's own precision (3 for a DateTime with no
// native type), and refuses the bare form for any n but 0; on a DATE or a TIME it refuses it
// outright, so that column gets none (before_save fills it).
function nowSql(field: DMMF.Field, provider: string | undefined) {
  if (provider !== 'mysql') return 'CURRENT_TIMESTAMP'
  const nativeName = field.nativeType?.[0]
  if (nativeName === undefined) return 'CURRENT_TIMESTAMP(3)'
  if (nativeName !== 'DateTime' && nativeName !== 'Timestamp') return null
  const precision = field.nativeType?.[1]?.[0] ?? '0'
  if (!/^\d+$/u.test(precision)) return null
  return precision === '0' ? 'CURRENT_TIMESTAMP' : `CURRENT_TIMESTAMP(${precision})`
}

export function buildSeaOrmAttributes(
  field: DMMF.Field,
  isPk: boolean,
  isCompositePk: boolean,
  derivedColumn?: string,
  enums?: readonly DMMF.DatamodelEnum[],
  provider?: string,
) {
  const attrs: string[] = []

  if (isPk) {
    const parts: string[] = ['primary_key']
    if (!isAutoincrement(field)) {
      parts.push('auto_increment = false')
    }
    attrs.push(seaOrmAttribute('    ', parts))
  }

  if (field.isUnique) {
    attrs.push('    #[sea_orm(unique)]')
  }

  const columnParts = columnAttributeParts(
    field,
    isPk,
    isCompositePk,
    derivedColumn,
    enums,
    provider,
  )
  if (columnParts.length > 0) {
    attrs.push(seaOrmAttribute('    ', columnParts))
  }

  return attrs
}

/**
 * The referential actions of the foreign key `field` holds, as `ForeignKeyAction` variants (Prisma
 * names them alike): the ones its `@relation` states, else Prisma's defaults — `Cascade` on update,
 * and on delete `SetNull` when every column of the key is nullable, else `Restrict`. Prisma reads
 * the columns, not the relation field: an optional relation over a required column is `Restrict`.
 * SQL Server has no RESTRICT: Prisma Migrate makes such a key `NoAction` there, and so is the one
 * SeaORM 1.1 creates for every `belongs_to` under `relationMode = "prisma"`, where Prisma makes none
 * and Prisma Client emulates `Restrict`.
 *
 * @example
 * ```rust
 * #[sea_orm(
 *     belongs_to = "super::role::Entity",
 *     from = "Column::RoleId",
 *     to = "super::role::Column::Id",
 *     on_update = "Cascade",
 *     on_delete = "SetNull",
 *     fk_name = "Optional_roleId_fkey"
 * )]
 * ```
 */
function foreignKeyActions(model: DMMF.Model, field: DMMF.Field, provider: string | undefined) {
  const keyFields = new Set(field.relationFromFields)
  const nullable = model.fields.every((f) => !keyFields.has(f.name) || !f.isRequired)
  const required = provider === 'sqlserver' ? 'NoAction' : 'Restrict'
  return {
    onDelete: field.relationOnDelete ?? (nullable ? 'SetNull' : required),
    onUpdate: field.relationOnUpdate ?? 'Cascade',
  }
}

function getAssociations(model: DMMF.Model, allModels: readonly DMMF.Model[], provider?: string) {
  const belongsTo: {
    name: string
    targetModel: string
    foreignKey: string
    references: string
    foreignKeys: readonly string[]
    referencesList: readonly string[]
    onDelete: string
    onUpdate: string
  }[] = []
  const hasMany: {
    name: string
    targetModel: string
    foreignKey: string
    references: string
    isList: boolean
  }[] = []
  const hasOne: {
    name: string
    targetModel: string
    foreignKey: string
    references: string
    isList: boolean
  }[] = []
  const manyToMany: {
    name: string
    targetModel: string
    relationName: string
    isSideA: boolean
  }[] = []

  for (const end of relationEnds(model, allModels)) {
    const { field } = end
    if (end.kind === 'belongsTo') {
      const foreignKeys = field.relationFromFields ?? []
      belongsTo.push({
        name: field.name,
        targetModel: field.type,
        foreignKey: foreignKeys[0] ?? '',
        references: field.relationToFields?.[0] ?? 'id',
        foreignKeys,
        referencesList: field.relationToFields ?? ['id'],
        ...foreignKeyActions(model, field, provider),
      })
      continue
    }
    if (end.kind === 'manyToMany') {
      manyToMany.push({
        name: field.name,
        targetModel: field.type,
        relationName: field.relationName ?? `${model.name}To${field.type}`,
        isSideA: end.isSideA,
      })
      continue
    }
    const association = {
      name: field.name,
      targetModel: field.type,
      foreignKey: end.inverse.relationFromFields?.[0] ?? '',
      references: end.inverse.relationToFields?.[0] ?? 'id',
      isList: end.kind === 'hasMany',
    }
    if (end.kind === 'hasMany') hasMany.push(association)
    else hasOne.push(association)
  }

  return { belongsTo, hasMany, hasOne, manyToMany }
}

// Types that do NOT implement Eq in Rust (f64: NaN != NaN)
const NON_EQ_PRISMA_TYPES = new Set(['Float'])

export function canDeriveEq(fields: readonly DMMF.Field[]) {
  return fields.filter((f) => f.kind !== 'object').every((f) => !NON_EQ_PRISMA_TYPES.has(f.type))
}

function buildSerdeAttributes(opts: { readonly renameAll?: string }) {
  const parts: string[] = []
  if (opts.renameAll !== undefined && opts.renameAll !== '') {
    parts.push(`rename_all = "${opts.renameAll}"`)
  }
  if (parts.length === 0) return []
  return [`#[serde(${parts.join(', ')})]`]
}

/**
 * The prose of a `///` comment as Rust `///` doc lines at `indent`, a blank line as a bare `///`.
 *
 * @param text - the prose, as `stripAnnotations` returns it
 * @param indent - the indentation of the documented item
 * @returns the doc lines, none when there is no prose
 */
function rustDocLines(text: string | undefined, indent: string) {
  return text === undefined
    ? []
    : text
        .split('\n')
        .map((line) => `${indent}///${line.trimEnd() === '' ? '' : ` ${line.trimEnd()}`}`)
}

export function generateEnum(e: DMMF.DatamodelEnum, serde: { readonly renameAll?: string } = {}) {
  const variants = e.values.map((value) => {
    // SCREAMING_SNAKE values must become UpperCamelCase variants, or
    // `Pending_review`-style names trip the non_camel_case_types lint on
    // every user build; the DB value stays intact in string_value.
    const pascalName = value.name
      .split('_')
      .filter((part) => part !== '')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join('')
    return `${seaOrmAttribute('    ', [`string_value = "${value.dbName ?? value.name}"`])}\n    ${pascalName},`
  })

  const derives =
    '#[derive(Debug, Clone, PartialEq, Eq, EnumIter, DeriveActiveEnum, Serialize, Deserialize)]'

  const serdeAttrs = buildSerdeAttributes(serde)

  return [
    ...rustDocLines(stripAnnotations(e.documentation), ''),
    derives,
    ...serdeAttrs,
    seaOrmAttribute('', [
      'rs_type = "String"',
      'db_type = "Enum"',
      `enum_name = "${e.dbName ?? e.name}"`,
    ]),
    `pub enum ${e.name} {`,
    ...variants,
    '}',
  ].join('\n')
}

/**
 * The name of the foreign key `model` holds in `fieldNames`: the `@relation(map: "...")` one, or
 * the `<table>_<columns>_fkey` Prisma Migrate gives it. Without `fk_name`, SeaORM's
 * `create_table_from_entity` names it `fk-<table>-<column>`.
 *
 * @example
 * ```rust
 * #[sea_orm(
 *     belongs_to = "super::user::Entity",
 *     from = "Column::AuthorId",
 *     to = "super::user::Column::Id",
 *     on_update = "Cascade",
 *     on_delete = "Cascade",
 *     fk_name = "posts_author_id_fkey"
 * )]
 * ```
 */
function foreignKeyName(
  model: DMMF.Model,
  relationField: string,
  fieldNames: readonly string[],
  relationMaps: ReadonlyMap<string, string>,
  provider: string | undefined,
) {
  const columnOf = new Map(model.fields.map((f) => [f.name, f.dbName ?? f.name]))
  const columns = fieldNames.map((name) => columnOf.get(name) ?? name)
  return (
    relationMaps.get(`${model.name}.${relationField}`) ??
    constraintName(model.dbName ?? model.name, columns, 'fkey', provider ?? '')
  )
}

function generateRelationEnum(
  model: DMMF.Model,
  associations: ReturnType<typeof getAssociations>,
  allModels: readonly DMMF.Model[],
  provider: string | undefined,
  relationMaps: ReadonlyMap<string, string>,
) {
  const hasAny =
    associations.belongsTo.length > 0 ||
    associations.hasMany.length > 0 ||
    associations.hasOne.length > 0

  if (!hasAny) {
    return ['#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]', 'pub enum Relation {}'].join(
      '\n',
    )
  }

  const variants: string[] = []

  // A bare has_many/has_one derives its join from the target's single
  // Related<Self> impl. With two relations to the same target (Follow
  // follower/following) every variant would resolve to that one impl's
  // columns, so ambiguous variants pin their join with explicit from/to.
  const targetCount = new Map<string, number>()
  for (const assoc of [
    ...associations.belongsTo,
    ...associations.hasMany,
    ...associations.hasOne,
  ]) {
    targetCount.set(assoc.targetModel, (targetCount.get(assoc.targetModel) ?? 0) + 1)
  }
  const isAmbiguous = (targetModel: string) => (targetCount.get(targetModel) ?? 0) > 1

  for (const assoc of associations.belongsTo) {
    const variantName = makePascalCase(assoc.name)
    const targetModule = rustModule(assoc.targetModel).ident
    const own = (c: string) => `Column::${columnVariant(allModels, model.name, c)}`
    const target = (c: string) =>
      `super::${targetModule}::Column::${columnVariant(allModels, assoc.targetModel, c)}`
    // Composite FKs use sea-orm's tuple syntax: from = "(Column::A, Column::B)".
    const fromCol =
      assoc.foreignKeys.length > 1
        ? `(${assoc.foreignKeys.map(own).join(', ')})`
        : own(assoc.foreignKey)
    const toCol =
      assoc.referencesList.length > 1
        ? `(${assoc.referencesList.map(target).join(', ')})`
        : target(assoc.references)
    const attribute = seaOrmAttribute('    ', [
      `belongs_to = "super::${targetModule}::Entity"`,
      `from = "${fromCol}"`,
      `to = "${toCol}"`,
      `on_update = "${assoc.onUpdate}"`,
      `on_delete = "${assoc.onDelete}"`,
      `fk_name = ${rustString(foreignKeyName(model, assoc.name, assoc.foreignKeys, relationMaps, provider))}`,
    ])
    variants.push(`${attribute}\n    ${variantName},`)
  }

  for (const assoc of associations.hasMany) {
    const variantName = makePascalCase(assoc.name)
    const targetModule = rustModule(assoc.targetModel).ident
    const attribute = seaOrmAttribute('    ', [
      `has_many = "super::${targetModule}::Entity"`,
      ...(isAmbiguous(assoc.targetModel)
        ? [
            `from = "Column::${columnVariant(allModels, model.name, assoc.references)}"`,
            `to = "super::${targetModule}::Column::${columnVariant(allModels, assoc.targetModel, assoc.foreignKey)}"`,
          ]
        : []),
    ])
    variants.push(`${attribute}\n    ${variantName},`)
  }

  for (const assoc of associations.hasOne) {
    const variantName = makePascalCase(assoc.name)
    const targetModule = rustModule(assoc.targetModel).ident
    const attribute = seaOrmAttribute('    ', [
      `has_one = "super::${targetModule}::Entity"`,
      ...(isAmbiguous(assoc.targetModel)
        ? [
            `from = "Column::${columnVariant(allModels, model.name, assoc.references)}"`,
            `to = "super::${targetModule}::Column::${columnVariant(allModels, assoc.targetModel, assoc.foreignKey)}"`,
          ]
        : []),
    ])
    variants.push(`${attribute}\n    ${variantName},`)
  }

  return [
    '#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]',
    'pub enum Relation {',
    ...variants,
    '}',
  ].join('\n')
}

function generateRelatedImpls(model: DMMF.Model, associations: ReturnType<typeof getAssociations>) {
  const impls: string[] = []

  // Rust allows at most one `impl Related<Target>` per (Self, Target). When several
  // relations point at the same target (self-referential FKs), emit only the first
  // to avoid E0119; the inverse side's `has_many` still resolves against this impl.
  const emittedTargets = new Set<string>()

  for (const assoc of associations.belongsTo) {
    if (emittedTargets.has(assoc.targetModel)) continue
    emittedTargets.add(assoc.targetModel)
    impls.push(
      [
        relatedImplHeader(rustModule(assoc.targetModel).ident),
        '    fn to() -> RelationDef {',
        relationChain('        ', `Relation::${makePascalCase(assoc.name)}`, ['.def()'], ''),
        '    }',
        '}',
      ].join('\n'),
    )
  }

  for (const assoc of associations.hasMany) {
    if (emittedTargets.has(assoc.targetModel)) continue
    emittedTargets.add(assoc.targetModel)
    impls.push(
      [
        relatedImplHeader(rustModule(assoc.targetModel).ident),
        '    fn to() -> RelationDef {',
        relationChain('        ', `Relation::${makePascalCase(assoc.name)}`, ['.def()'], ''),
        '    }',
        '}',
      ].join('\n'),
    )
  }

  for (const assoc of associations.hasOne) {
    if (emittedTargets.has(assoc.targetModel)) continue
    emittedTargets.add(assoc.targetModel)
    impls.push(
      [
        relatedImplHeader(rustModule(assoc.targetModel).ident),
        '    fn to() -> RelationDef {',
        relationChain('        ', `Relation::${makePascalCase(assoc.name)}`, ['.def()'], ''),
        '    }',
        '}',
      ].join('\n'),
    )
  }

  for (const assoc of associations.manyToMany) {
    // A self many-to-many has two ends over one join table, and `Related<Entity>` could name only
    // one of them: each end is a `Linked` instead, from the rows that hold its own key (`A` on
    // side A) to the model the other column points at.
    if (assoc.targetModel === model.name) {
      const junctionModule = rustModule(assoc.relationName).ident
      const [own, other] = assoc.isSideA ? ['A', 'B'] : ['B', 'A']
      impls.push(
        [
          `pub struct ${makePascalCase(assoc.name)}Link;`,
          '',
          `impl Linked for ${makePascalCase(assoc.name)}Link {`,
          '    type FromEntity = Entity;',
          '    type ToEntity = Entity;',
          '',
          '    fn link(&self) -> Vec<RelationDef> {',
          '        vec![',
          relationChain(
            '            ',
            `super::${junctionModule}::Relation::${own}`,
            ['.def()', '.rev()'],
            ',',
          ),
          relationChain(
            '            ',
            `super::${junctionModule}::Relation::${other}`,
            ['.def()'],
            ',',
          ),
          '        ]',
          '    }',
          '}',
        ].join('\n'),
      )
      continue
    }
    if (emittedTargets.has(assoc.targetModel)) continue
    emittedTargets.add(assoc.targetModel)
    const targetModule = rustModule(assoc.targetModel).ident
    const junctionModule = rustModule(assoc.relationName).ident
    const junctionRelToTarget = makePascalCase(assoc.targetModel)
    const junctionRelToSelf = makePascalCase(model.name)

    impls.push(
      [
        relatedImplHeader(targetModule),
        '    fn to() -> RelationDef {',
        relationChain(
          '        ',
          `super::${junctionModule}::Relation::${junctionRelToTarget}`,
          ['.def()'],
          '',
        ),
        '    }',
        '    fn via() -> Option<RelationDef> {',
        viaBody(`super::${junctionModule}::Relation::${junctionRelToSelf}`),
        '    }',
        '}',
      ].join('\n'),
    )
  }

  return impls
}

// rustfmt orders a path segment by segment: `status` before `status2`.
function compareModules(a: string, b: string) {
  if (a < b) return -1
  return a > b ? 1 : 0
}

function fieldRustType(
  field: DMMF.Field,
  enumNames: ReadonlySet<string>,
  provider: string | undefined,
) {
  const nativeOverride = rustTypeForNative(field, provider)
  const isEnum = enumNames.has(field.type)
  const elemType = isEnum ? field.type : (nativeOverride ?? prismaTypeToRustType(field.type, true))
  if (field.isList) return { elemType, rustType: `Vec<${elemType}>` }
  if (isEnum || nativeOverride !== null) {
    return { elemType, rustType: field.isRequired ? elemType : `Option<${elemType}>` }
  }
  return { elemType, rustType: prismaTypeToRustType(field.type, field.isRequired) }
}

// What before_save sets a DateTime to: `now` is a DateTimeUtc at Prisma's millisecond precision;
// a literal is parsed as the field's own type, which Set leaves the compiler to infer.
function stampValue(field: DMMF.Field, elemType: string) {
  if (field.type !== 'DateTime' || field.isList) return null
  const form = isDateTimeForm(elemType) ? DATE_TIME_FORMS[elemType] : DATE_TIME_FORMS.DateTime
  if (
    field.isUpdatedAt === true ||
    (isFunctionDefault(field.default) && field.default.name === 'now')
  ) {
    return `now${form.fromUtc}`
  }
  return typeof field.default === 'string'
    ? `"${new Date(field.default).toISOString().slice(...form.text)}".parse().unwrap()`
    : null
}

// Laid out as rustfmt lays them out. It puts a method chain longer than 60 columns
// (`chain_width`) one call per line, and the right-hand side of an assignment that runs past
// 100 columns on the next line. Where even that does not fit, rustfmt leaves the line as it is.
function stampLines(field: DMMF.Field, fieldName: string, value: string) {
  const updated = field.isUpdatedAt === true
  const check = updated ? 'is_set' : 'is_not_set'
  const chainIndent = updated ? '            ' : '                '
  const condition =
    `self.${fieldName}.${check}()`.length <= 60 || `${chainIndent}.${fieldName}`.length > 100
      ? [
          updated
            ? `        if !self.${fieldName}.is_set() {`
            : `        if insert && self.${fieldName}.is_not_set() {`,
        ]
      : [
          ...(updated ? ['        if !self'] : ['        if insert', '            && self']),
          `${chainIndent}.${fieldName}`,
          `${chainIndent}.${check}()`,
          '        {',
        ]
  const assignment = `            self.${fieldName} = Set(${field.isRequired ? value : `Some(${value})`});`
  return [
    ...condition,
    assignment.length <= 100 || `            self.${fieldName} =`.length > 99
      ? assignment
      : `            self.${fieldName} =\n                ${assignment.trimStart().slice(`self.${fieldName} = `.length)}`,
    '        }',
  ]
}

function superImportNames(
  f: DMMF.Field,
  enumNames: ReadonlySet<string>,
  provider: string | undefined,
) {
  if (enumNames.has(f.type)) return [f.type]
  return f.type === 'DateTime' && provider === 'sqlite' ? ['PrismaDateTime'] : []
}

function newFnField(field: DMMF.Field, ident: string) {
  const generate = generatedIdExpr(field) ?? ''
  const value = field.isRequired ? generate : `Some(${generate})`
  // rustfmt's layout of the field, as it writes it for each length of the name (n) and
  // of the generator call (g): on one line while `name: Set(value)` fits in 100
  // columns; then the argument of Set, or of Some, on a line of its own; then the value
  // on the line after the name. Past 85 it leaves the line as it is. The bounds are
  // what rustfmt 1.9 does, not a rule it states, and test/lang/sea-orm.test.ts holds
  // the harness to it.
  const n = ident.length
  const g = generate.length
  const inner = '                '
  // The comma counts toward the 100 columns only after Some.
  const width = `            ${ident}: Set(${value})`.length + (field.isRequired ? 0 : 1)
  if (width <= 100 || n > 85) {
    return `            ${ident}: Set(${value}),`
  }
  if (n > 82) return `            ${ident}:\n${inner}Set(${value}),`
  if (!field.isRequired) {
    return n > 75
      ? `            ${ident}: Set(\n${inner}${value},\n            ),`
      : `            ${ident}: Set(Some(\n${inner}${generate},\n            )),`
  }
  // A call that is no method chain (the Uuid of a `@db.Uuid` field) always takes the comma.
  if (!generate.endsWith('.to_string()') || n + g > 93) {
    return `            ${ident}: Set(\n${inner}${value},\n            ),`
  }
  if (n + g < 93) return `            ${ident}: Set(\n${inner}${value}\n            ),`
  // At exactly 93 rustfmt breaks inside the generator's own call.
  const call = generate.slice(0, -'().to_string()'.length)
  return `            ${ident}: Set(${call}(\n            )\n            .to_string()),`
}

function behaviorImpl(
  newFn: readonly string[],
  stamps: readonly string[],
  stampsNow: boolean,
  stampsOnInsert: boolean,
) {
  const beforeSave =
    stamps.length === 0
      ? []
      : [
          `    async fn before_save<C>(mut self, _db: &C, ${stampsOnInsert ? 'insert' : '_insert'}: bool) -> Result<Self, DbErr>`,
          '    where',
          '        C: ConnectionTrait,',
          '    {',
          ...(stampsNow ? ['        let now = chrono::Utc::now().trunc_subsecs(3);'] : []),
          ...stamps,
          '        Ok(self)',
          '    }',
        ]
  if (newFn.length === 0 && beforeSave.length === 0) {
    return 'impl ActiveModelBehavior for ActiveModel {}'
  }
  return [
    ...(beforeSave.length > 0 ? ['#[async_trait::async_trait]'] : []),
    'impl ActiveModelBehavior for ActiveModel {',
    ...newFn,
    ...(newFn.length > 0 && beforeSave.length > 0 ? [''] : []),
    ...beforeSave,
    '}',
  ].join('\n')
}

/**
 * What an entity says of a view: Prisma Migrate never creates one (its SQL is written by hand),
 * and SeaORM has no notion of one, so `Schema::create_table_from_entity` would create a table of
 * the view's name, and write a foreign key for every `belongs_to` (SeaORM 1.1 has no way for a
 * relation to opt out), which the database refuses for one that references a view.
 */
function viewDocLines(
  model: DMMF.Model,
  belongsTo: readonly { readonly targetModel: string }[],
  views: ReadonlySet<string>,
  hasDoc: boolean,
) {
  const separator = hasDoc ? ['///'] : []
  if (views.has(model.name)) {
    return [
      ...separator,
      '/// A database view: read it, do not write to it, and do not pass it to',
      '/// `Schema::create_table_from_entity`, which would create a table of that name.',
    ]
  }
  const targets = [...new Set(belongsTo.map((assoc) => assoc.targetModel))].filter((target) =>
    views.has(target),
  )
  if (targets.length === 0) return []
  return [
    ...separator,
    `/// It points at the Prisma ${targets.length > 1 ? 'views' : 'view'} ${targets.map((target) => `\`${target}\``).join(', ')}, which no foreign key can reference.`,
    '/// Do not create its table with `Schema::create_table_from_entity`, which would write one.',
  ]
}

/**
 * The columns with the key's in the order of its `@@id`, at the place of the first of them, when
 * that order is not the fields' own; every other column stays where it is. DeriveEntityModel
 * makes the `PrimaryKey` enum, the tuple of its `ValueType` (what `find_by_id` takes) and the key
 * `Schema::create_table_from_entity` writes of the fields in their order, so `@@id([b, a])` over
 * `a` and `b` would otherwise be `PRIMARY KEY (a, b)`.
 */
function inKeyOrder<T extends { readonly field: DMMF.Field }>(
  columns: readonly T[],
  keyFields: readonly string[],
) {
  const byName = new Map(columns.map((c) => [c.field.name, c]))
  const keyColumns = keyFields.flatMap((name) => byName.get(name) ?? [])
  const isKey = new Set(keyColumns)
  const inFieldOrder = columns.filter((c) => isKey.has(c))
  if (keyColumns.every((c, i) => c === inFieldOrder[i])) return columns
  const first = columns.findIndex((c) => isKey.has(c))
  const rest = columns.filter((c) => !isKey.has(c))
  return [...rest.slice(0, first), ...keyColumns, ...rest.slice(first)]
}

export function generateEntityFile(
  model: DMMF.Model,
  allModels: readonly DMMF.Model[],
  enums: readonly DMMF.DatamodelEnum[],
  serde: { readonly renameAll?: string } = {},
  provider?: string,
  views: ReadonlySet<string> = new Set(),
  relationMaps: ReadonlyMap<string, string> = new Map(),
) {
  const keyFields = primaryKeyFields(model)
  const primaryKey = new Set(keyFields)
  const isCompositePk = primaryKey.size > 1

  if (primaryKey.size === 0) return ''

  const tableName = model.dbName ?? model.name
  const associations = getAssociations(model, allModels, provider)
  const enumNames = new Set(enums.map((e) => e.name))
  const fieldNames = seaOrmFieldNames(model)
  const identOf = (field: DMMF.Field) =>
    fieldNames.get(field.name) ?? rustFieldIdent(makeSnakeCase(field.name))

  const scalarFields = model.fields.filter((f) => f.kind !== 'object')
  const columns = scalarFields.map((field) => {
    const isPk = primaryKey.has(field.name)
    const { ident, derivedColumn } = identOf(field)
    const attrs = buildSeaOrmAttributes(field, isPk, isCompositePk, derivedColumn, enums, provider)
    const { elemType, rustType } = fieldRustType(field, enumNames, provider)
    return {
      field,
      ident,
      lines: [
        ...rustDocLines(stripAnnotations(field.documentation), '    '),
        ...attrs,
        rustField(ident, rustType),
      ],
      stamp: stampValue(field, elemType),
    }
  })
  const fieldLines = inKeyOrder(columns, keyFields).flatMap((c) => c.lines)
  // What before_save sets, as Prisma Client does: an @updatedAt on every save the caller left it
  // out of, a now() or literal default on insert.
  const stamped = columns.flatMap(({ field, ident, stamp }) =>
    stamp === null ? [] : [{ field, ident, value: stamp }],
  )
  const stamps = stamped.flatMap(({ field, ident, value }) => stampLines(field, ident, value))
  const stampsNow = stamped.some(({ value }) => value.startsWith('now'))
  const stampsOnInsert = stamped.some(({ field }) => field.isUpdatedAt !== true)

  const relationEnum = generateRelationEnum(model, associations, allModels, provider, relationMaps)
  const relatedImpls = generateRelatedImpls(model, associations)

  const superImports = [
    ...new Set(scalarFields.flatMap((f) => superImportNames(f, enumNames, provider))),
  ]
    .map((name) => ({ module: rustModule(name).ident, name }))
    .toSorted((a, b) => compareModules(a.module, b.module))
    .map(({ module, name }) => `use super::${module}::${name};`)

  const generatedIdFields = scalarFields.filter(
    (f) => f.type === 'String' && !f.isList && generatedIdExpr(f) !== null,
  )

  // rustfmt puts `super` first.
  const useLines = [
    ...superImports,
    ...(stampsNow ? ['use chrono::SubsecRound;'] : []),
    'use sea_orm::entity::prelude::*;',
    ...(generatedIdFields.length > 0 || stamps.length > 0 ? ['use sea_orm::Set;'] : []),
    'use serde::{Deserialize, Serialize};',
  ]

  const newFn =
    generatedIdFields.length === 0
      ? []
      : [
          '    fn new() -> Self {',
          '        Self {',
          ...generatedIdFields.map((field) => newFnField(field, identOf(field).ident)),
          '            ..ActiveModelTrait::default()',
          '        }',
          '    }',
        ]

  const eq = canDeriveEq(scalarFields)
  const deriveModel = eq
    ? '#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]'
    : '#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]'

  const serdeAttrs = buildSerdeAttributes(serde)

  const doc = rustDocLines(stripAnnotations(model.documentation), '')
  const viewDoc = viewDocLines(model, associations.belongsTo, views, doc.length > 0)

  const lines = [
    ...useLines,
    '',
    ...doc,
    ...viewDoc,
    deriveModel,
    ...serdeAttrs,
    seaOrmAttribute('', [`table_name = "${tableName}"`]),
    'pub struct Model {',
    ...fieldLines,
    '}',
    '',
    relationEnum,
    '',
    ...relatedImpls.map((impl) => `${impl}\n`),
    behaviorImpl(newFn, stamps, stampsNow, stampsOnInsert),
    '',
  ]

  return lines.join('\n')
}

// The join table's column is of its model's key: a `uuid` for a `@db.Uuid` key, a `smallint` for
// a `@db.SmallInt` one, an `int unsigned` for a `@db.UnsignedInt` one, a `varchar(191)` for a
// MySQL String.
function joinColumn(
  modelName: string,
  models: readonly DMMF.Model[],
  column: 'A' | 'B',
  provider: string | undefined,
) {
  const pkField = models.find((m) => m.name === modelName)?.fields.find((f) => f.isId)
  // The key's own Rust type, as its entity declares it: a date-time key keeps its form
  // (DateTimeWithTimeZone, Date, DateTimeUtc on a MySQL TIMESTAMP, PrismaDateTime on SQLite).
  const native = pkField === undefined ? null : rustTypeForNative(pkField, provider)
  const rustType = native ?? prismaTypeToRustType(pkField?.type ?? 'String', true)
  const columnType =
    pkField === undefined ? null : resolveSeaOrmColumnType({ ...pkField, isList: false }, provider)
  // A key of a type sqlx binds no String to (an `inet`) is cast as on the model's entity.
  const casts = pkField === undefined ? null : seaOrmCasts({ ...pkField, isList: false }, provider)
  const attribute = seaOrmAttribute('    ', [
    'primary_key',
    'auto_increment = false',
    `column_name = "${column}"`,
    ...(columnType === null ? [] : [columnTypePart(columnType)]),
    ...(casts === null ? [] : [`select_as = "${casts.selectAs}"`, `save_as = "${casts.saveAs}"`]),
  ])
  return { rustType, attribute }
}

// The `use` lines of a join entity: PrismaDateTime, a SQLite date-time key's type, is imported
// from its module beside the entities. rustfmt puts `super` first.
function joinEntityUses(rustTypes: readonly string[]) {
  return [
    ...(rustTypes.includes('PrismaDateTime')
      ? ['use super::prisma_date_time::PrismaDateTime;']
      : []),
    'use sea_orm::entity::prelude::*;',
    'use serde::{Deserialize, Serialize};',
  ]
}

export function generateM2MEntity(
  leftModel: string,
  rightModel: string,
  relationName: string,
  allModels: readonly DMMF.Model[],
  serde: { readonly renameAll?: string } = {},
  provider?: string,
) {
  const [sortedLeft, sortedRight] =
    leftModel < rightModel ? [leftModel, rightModel] : [rightModel, leftModel]

  const tableName = `_${relationName}`
  const leftModule = rustModule(sortedLeft).ident
  const rightModule = rustModule(sortedRight).ident
  // In a self-relation both columns hold the one model's key, so `<model>_id` and the relation
  // named after the model would each be declared twice: the fields and relations take the
  // columns' own names, which the model's `Linked` ends refer to.
  const isSelf = sortedLeft === sortedRight
  const leftFk = isSelf ? 'a' : `${makeSnakeCase(sortedLeft)}_id`
  const rightFk = isSelf ? 'b' : `${makeSnakeCase(sortedRight)}_id`
  const leftCol = isSelf ? 'A' : makePascalCase(`${makeSnakeCase(sortedLeft)}Id`)
  const rightCol = isSelf ? 'B' : makePascalCase(`${makeSnakeCase(sortedRight)}Id`)
  const leftVariant = isSelf ? 'A' : makePascalCase(sortedLeft)
  const rightVariant = isSelf ? 'B' : makePascalCase(sortedRight)
  const left = joinColumn(sortedLeft, allModels, 'A', provider)
  const right = joinColumn(sortedRight, allModels, 'B', provider)
  // The column each side's key is, as its entity names it: `Column::Id` only when the key is `id`.
  const leftKey = makePascalCase(
    allModels.find((m) => m.name === sortedLeft)?.fields.find((f) => f.isId)?.name ?? 'id',
  )
  const rightKey = makePascalCase(
    allModels.find((m) => m.name === sortedRight)?.fields.find((f) => f.isId)?.name ?? 'id',
  )
  // Prisma names the join table's foreign keys `_<relation>_A_fkey` and `_<relation>_B_fkey`.
  const fkName = (column: string) => constraintName(tableName, [column], 'fkey', provider ?? '')

  const useLines = joinEntityUses([left.rustType, right.rustType])

  const deriveModel =
    '#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]'

  const serdeAttrs = buildSerdeAttributes(serde)

  return [
    ...useLines,
    '',
    deriveModel,
    ...serdeAttrs,
    seaOrmAttribute('', [`table_name = "${tableName}"`]),
    'pub struct Model {',
    // Prisma's implicit join table stores its FKs in columns "A"/"B" (models
    // in alphabetical order), not <model>_id.
    left.attribute,
    rustField(leftFk, left.rustType),
    right.attribute,
    rustField(rightFk, right.rustType),
    '}',
    '',
    '#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]',
    'pub enum Relation {',
    '    #[sea_orm(',
    `        belongs_to = "super::${leftModule}::Entity",`,
    `        from = "Column::${leftCol}",`,
    `        to = "super::${leftModule}::Column::${leftKey}",`,
    `        fk_name = ${rustString(fkName('A'))}`,
    '    )]',
    `    ${leftVariant},`,
    '    #[sea_orm(',
    `        belongs_to = "super::${rightModule}::Entity",`,
    `        from = "Column::${rightCol}",`,
    `        to = "super::${rightModule}::Column::${rightKey}",`,
    `        fk_name = ${rustString(fkName('B'))}`,
    '    )]',
    `    ${rightVariant},`,
    '}',
    '',
    'impl ActiveModelBehavior for ActiveModel {}',
    '',
  ].join('\n')
}

// The column type of every DateTime on SQLite, written beside the entities that use it. sqlx
// decodes what Prisma or a database default wrote; only the text it writes is Prisma's own.
export const PRISMA_DATE_TIME_RS = `use sea_orm::entity::prelude::*;
use sea_orm::sea_query::{ArrayType, Nullable, ValueType, ValueTypeErr};
use sea_orm::{ColIdx, TryFromU64, TryGetError, TryGetable};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct PrismaDateTime(pub DateTimeUtc);

impl From<DateTimeUtc> for PrismaDateTime {
    fn from(instant: DateTimeUtc) -> Self {
        Self(instant)
    }
}

impl From<PrismaDateTime> for DateTimeUtc {
    fn from(value: PrismaDateTime) -> Self {
        value.0
    }
}

impl std::str::FromStr for PrismaDateTime {
    type Err = <DateTimeUtc as std::str::FromStr>::Err;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        text.parse().map(Self)
    }
}

impl std::fmt::Display for PrismaDateTime {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.0.fmt(f)
    }
}

impl From<PrismaDateTime> for Value {
    fn from(value: PrismaDateTime) -> Self {
        let text = value.0.format("%Y-%m-%dT%H:%M:%S%.3f+00:00").to_string();
        Value::String(Some(Box::new(text)))
    }
}

impl Nullable for PrismaDateTime {
    fn null() -> Value {
        Value::String(None)
    }
}

impl ValueType for PrismaDateTime {
    fn try_from(v: Value) -> Result<Self, ValueTypeErr> {
        match v {
            Value::String(Some(text)) => text.parse().map_err(|_| ValueTypeErr),
            _ => Err(ValueTypeErr),
        }
    }

    fn type_name() -> String {
        "PrismaDateTime".to_owned()
    }

    fn array_type() -> ArrayType {
        ArrayType::String
    }

    fn column_type() -> ColumnType {
        ColumnType::DateTime
    }
}

impl TryGetable for PrismaDateTime {
    fn try_get_by<I: ColIdx>(res: &QueryResult, index: I) -> Result<Self, TryGetError> {
        DateTimeUtc::try_get_by(res, index).map(Self)
    }
}

impl TryFromU64 for PrismaDateTime {
    fn try_from_u64(_: u64) -> Result<Self, DbErr> {
        Err(DbErr::ConvertFromU64("PrismaDateTime"))
    }
}
`

export function generateModRs(moduleNames: readonly string[]) {
  return `${moduleNames.map((m) => `pub mod ${m};`).join('\n')}\n`
}

export function generatePreludeRs(models: readonly DMMF.Model[]) {
  return `${models
    .map((m) => ({ module: rustModule(m.name).ident, name: m.name }))
    // rustfmt orders a path segment by segment: `profile_builder_state` before
    // `profile_builder_state2`, where the lines as text would put `2` before `:`.
    .toSorted((a, b) => compareModules(a.module, b.module))
    // A model named Entity needs no alias, and rustfmt drops `as Entity`.

    .map(({ module, name }) =>
      name === 'Entity'
        ? `pub use super::${module}::Entity;`
        : `pub use super::${module}::Entity as ${name};`,
    )
    .join('\n')}\n`
}

export function collectM2MPairs(models: readonly DMMF.Model[]) {
  const pairs = models.flatMap((model) =>
    getAssociations(model, models).manyToMany.map((assoc) => {
      const [left, right] =
        model.name < assoc.targetModel
          ? [model.name, assoc.targetModel]
          : [assoc.targetModel, model.name]
      return { left, right, relationName: assoc.relationName }
    }),
  )
  const seen = new Set<string>()
  return pairs.filter((pair) => {
    const key = pair.relationName
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
