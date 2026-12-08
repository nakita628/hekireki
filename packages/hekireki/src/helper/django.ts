import { createHash } from 'node:crypto'

import type { DMMF } from '@prisma/generator-helper'

import { stripAnnotations } from '../annotation/index.js'
import {
  jsonToPythonLiteral,
  PYTHON_KEYWORDS,
  pythonDocstringLines,
  toPythonString,
} from '../literal/python.js'
import { constraintName, makePascalCase, makeSnakeCase } from '../naming/case.js'
import {
  nativeArgs,
  backRelation,
  cuidDefaultVersion,
  isAutoincrement,
  isFunctionDefault,
  isNowDefault,
  isSequenceDefault,
  isUlidDefault,
  nanoidDefault,
  primaryKeyFields,
  uuidDefaultVersion,
} from '../prisma/model.js'
import { operatorClassName } from '../prisma/postgres.js'

const PRISMA_TO_DJANGO: { [k: string]: string } = {
  String: 'TextField',
  Int: 'IntegerField',
  BigInt: 'BigIntegerField',
  Float: 'FloatField',
  Decimal: 'DecimalField',
  Boolean: 'BooleanField',
  DateTime: 'DateTimeField',
  Json: 'JSONField',
  Bytes: 'BinaryField',
}

const PRISMA_TO_PYTHON: { [k: string]: string } = {
  String: 'str',
  Int: 'int',
  BigInt: 'int',
  Float: 'float',
  Decimal: 'Decimal',
  Boolean: 'bool',
  DateTime: 'datetime',
  Json: 'Any',
  Bytes: 'bytes',
}

export function prismaTypeToDjangoField(type: string) {
  return PRISMA_TO_DJANGO[type] ?? 'TextField'
}

// Not keywords, but unusable as Django model field names: `pk` fails the
// fields.E003 system check, `objects` shadows the default manager, and
// `self`/`cls` collide with Model.__init__'s signature when passed as kwargs.
const DJANGO_RESERVED = new Set(['pk', 'self', 'cls', 'objects'])

// Django rejects a field name that ends with an underscore (fields.E001) or
// contains a double underscore (fields.E002, which would be read as a lookup
// separator). Both are legal Prisma names, so they are folded into the nearest
// accepted spelling; the real column is preserved via db_column.
function acceptableAttrName(columnName: string) {
  const collapsed = columnName.replaceAll(/_{2,}/gu, '_')
  return collapsed.endsWith('_') ? `${collapsed}field` : collapsed
}

// A keyword or reserved name is renamed with inspectdb's `<name>_field`
// convention.
export function djangoAttrName(columnName: string) {
  const name = acceptableAttrName(columnName)
  return PYTHON_KEYWORDS.has(name) || DJANGO_RESERVED.has(name) ? `${name}_field` : name
}

// Django's Choices metaclass exposes choices/labels/values/names as
// classproperties and Python's enum rejects `mro`, so a member of any of those
// names cannot be defined at all.
const CHOICES_RESERVED = new Set(['choices', 'labels', 'values', 'names', 'mro'])

// TextChoices is a str, so a member named after one of str's methods
// (`replace`, `center`, `count`) overrides it with a string, which mypy
// --strict refuses as an incompatible assignment.
const STR_METHODS = new Set([
  'capitalize',
  'casefold',
  'center',
  'count',
  'encode',
  'endswith',
  'expandtabs',
  'find',
  'format',
  'format_map',
  'index',
  'isalnum',
  'isalpha',
  'isascii',
  'isdecimal',
  'isdigit',
  'isidentifier',
  'islower',
  'isnumeric',
  'isprintable',
  'isspace',
  'istitle',
  'isupper',
  'join',
  'ljust',
  'lower',
  'lstrip',
  'maketrans',
  'partition',
  'removeprefix',
  'removesuffix',
  'replace',
  'rfind',
  'rindex',
  'rjust',
  'rpartition',
  'rsplit',
  'rstrip',
  'split',
  'splitlines',
  'startswith',
  'strip',
  'swapcase',
  'title',
  'translate',
  'upper',
  'zfill',
])

// TextChoices members are class attributes, not model fields, so a trailing
// underscore is enough to dodge a keyword (fields.E001 does not apply); the
// value stored is still the schema's.
function enumMemberName(valueName: string) {
  return PYTHON_KEYWORDS.has(valueName) ||
    CHOICES_RESERVED.has(valueName) ||
    STR_METHODS.has(valueName)
    ? `${valueName}_`
    : valueName
}

// The Django field of a native type that takes no arguments of its own.
const NATIVE_DJANGO_FIELDS: { readonly [nativeType: string]: string } = {
  Text: 'TextField',
  TinyText: 'TextField',
  MediumText: 'TextField',
  LongText: 'TextField',
  Citext: 'TextField',
  Xml: 'TextField',
  Bit: 'TextField',
  VarBit: 'TextField',
  SmallInt: 'SmallIntegerField',
  Int2: 'SmallIntegerField',
  TinyInt: 'SmallIntegerField',
  MediumInt: 'IntegerField',
  Integer: 'IntegerField',
  Oid: 'BigIntegerField',
  BigInt: 'BigIntegerField',
  // MySQL's unsigned integers: Django's positive fields are its unsigned columns there (a
  // smallint unsigned for a tinyint unsigned, which Django has no field for).
  UnsignedTinyInt: 'PositiveSmallIntegerField',
  UnsignedSmallInt: 'PositiveSmallIntegerField',
  UnsignedMediumInt: 'PositiveIntegerField',
  UnsignedInt: 'PositiveIntegerField',
  UnsignedBigInt: 'PositiveBigIntegerField',
  Real: 'FloatField',
  Float4: 'FloatField',
  DoublePrecision: 'FloatField',
  Double: 'FloatField',
  Uuid: 'UUIDField',
  Date: 'DateField',
  Time: 'TimeField',
  Timetz: 'TimeField',
  Timestamp: 'DateTimeField',
  Timestamptz: 'DateTimeField',
  Json: 'JSONField',
  JsonB: 'JSONField',
  ByteA: 'BinaryField',
  Inet: 'GenericIPAddressField',
  Boolean: 'BooleanField',
}

// The CharField of a character native type. An unbounded @db.VarChar (PostgreSQL) is one without
// max_length, a varchar; a @db.Char without a length is Prisma's char(1), and CockroachDB's "char"
// holds one character. CockroachDB's STRING(n) is a varchar(n), its alias there; a bare @db.String
// is a text.
function charFieldOf(nativeName: string, length: string | undefined) {
  const sized = nativeName === 'String' && length !== undefined
  if (!['VarChar', 'Char', 'CatalogSingleChar'].includes(nativeName) && !sized) return null
  const max =
    nativeName === 'CatalogSingleChar' ? '1' : (length ?? (nativeName === 'Char' ? '1' : undefined))
  return { ctor: 'CharField', typeArgs: max === undefined ? [] : [`max_length=${max}`] }
}

function resolveDjangoField(field: DMMF.Field) {
  const base = prismaTypeToDjangoField(field.type)
  // Django's DecimalField requires both arguments; (65, 30) is the precision
  // Prisma itself uses for an unannotated Decimal column.
  const baseResolved =
    base === 'DecimalField'
      ? { ctor: base, typeArgs: ['max_digits=65', 'decimal_places=30'] }
      : { ctor: base, typeArgs: [] }
  // A Boolean or Bytes column holds its own Python value whatever its native type: MySQL's
  // `Boolean @db.TinyInt` and `@db.Bit(1)`, and `Bytes @db.Bit(n)`.
  if (
    field.nativeType === undefined ||
    field.nativeType === null ||
    field.type === 'Boolean' ||
    field.type === 'Bytes'
  ) {
    return baseResolved
  }

  const [nativeName] = field.nativeType
  const args = nativeArgs(field)

  const char = charFieldOf(nativeName, args[0])
  if (char !== null) return char
  if (nativeName === 'Decimal' || nativeName === 'Money') {
    return args.length >= 2
      ? { ctor: 'DecimalField', typeArgs: [`max_digits=${args[0]}`, `decimal_places=${args[1]}`] }
      : { ctor: 'DecimalField', typeArgs: ['max_digits=65', 'decimal_places=30'] }
  }
  const ctor = NATIVE_DJANGO_FIELDS[nativeName]
  return ctor === undefined ? baseResolved : { ctor, typeArgs: [] }
}

function dbGeneratedExpr(field: DMMF.Field) {
  return isFunctionDefault(field.default) &&
    field.default.name === 'dbgenerated' &&
    typeof field.default.args[0] === 'string'
    ? field.default.args[0]
    : null
}

// The Python type a DateTime column's value is: a date or time column holds
// just that.
function dateTimeKind(field: DMMF.Field) {
  const { ctor } = resolveDjangoField(field)
  if (ctor === 'DateField') return 'date'
  return ctor === 'TimeField' ? 'time' : 'datetime'
}

// A literal on a date or time column is the date or the time Prisma writes, the
// UTC part of the instant; as a datetime, Django would take it in TIME_ZONE
// first and could land on the day before.
function dateTimeLiteral(field: DMMF.Field, iso: string) {
  const at = new Date(iso)
  const kind = dateTimeKind(field)
  if (kind === 'date') {
    return `date(${at.getUTCFullYear()}, ${at.getUTCMonth() + 1}, ${at.getUTCDate()})`
  }
  if (kind === 'time') {
    const micro = at.getUTCMilliseconds() * 1000
    const parts = [at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds()]
    return `time(${[...parts, ...(micro > 0 ? [micro] : [])].join(', ')})`
  }
  return `datetime.fromisoformat(${toPythonString(iso)})`
}

// Prisma keeps a DateTime as a UTC instant with no zone: timestamp(3) on
// PostgreSQL, datetime(3) on MySQL, ISO 8601 text on SQLite. Django's own field
// reads such a column in the connection's zone and writes its own text format,
// so every one but PostgreSQL's timestamptz goes through UtcDateTimeField.
function holdsUtc(field: DMMF.Field, provider: string) {
  if (field.type !== 'DateTime' || resolveDjangoField(field).ctor !== 'DateTimeField') return false
  const zoned = provider === 'postgresql' || provider === 'cockroachdb'
  return !(zoned && field.nativeType?.[0] === 'Timestamptz')
}

// The precision a date-time native type names, or undefined for none.
function precisionOf(field: DMMF.Field) {
  return field.nativeType?.[1]?.[0]
}

// Prisma's column of a PostgreSQL or CockroachDB date-time field, when Django's own differs: a
// DateTime is timestamp(3) without a zone where Django makes timestamptz, and a time or a
// timestamptz of a precision other than 6 keeps it.
function dateTimeColumnType(field: DMMF.Field) {
  const precision = precisionOf(field)
  const sized = (type: string) => (precision === undefined ? type : `${type}(${precision})`)
  if (field.nativeType === undefined || field.nativeType === null) return 'timestamp(3)'
  switch (field.nativeType[0]) {
    case 'Timestamp':
      return sized('timestamp')
    case 'Timetz':
      return sized('timetz')
    case 'Timestamptz':
      return precision === undefined || precision === '6' ? null : `timestamptz(${precision})`
    case 'Time':
      return precision === undefined || precision === '6' ? null : `time(${precision})`
    default:
      return null
  }
}

// Prisma's column of a PostgreSQL or CockroachDB native type Django has no field for, by the
// native type's name; the rest are Django's own.
function nativeColumnType(field: DMMF.Field, provider: string) {
  const [name, args] = field.nativeType ?? ['', []]
  const length = args[0]
  const sized = (type: string) => (length === undefined ? type : `${type}(${length})`)
  switch (name) {
    case 'Char':
      return `char(${length ?? 1})`
    case 'Bit':
      return sized('bit')
    case 'VarBit':
      return sized('varbit')
    case 'Xml':
      return 'xml'
    case 'Citext':
      return 'citext'
    case 'Real':
      return 'real'
    case 'Float4':
      return provider === 'cockroachdb' ? 'float4' : null
    case 'Oid':
      return 'oid'
    case 'CatalogSingleChar':
      return '"char"'
    // An unconstrained numeric, which `prisma db pull` writes for a bare @db.Decimal: Django's
    // DecimalField has to name a precision.
    case 'Decimal':
      return args.length === 0 ? 'decimal' : null
    default:
      return null
  }
}

// Prisma's column of a MySQL date-time field, when Django's own differs: a DateTime is datetime(3)
// where Django makes datetime(6), a bare @db.DateTime, @db.Timestamp or @db.Time has precision 0,
// and Django has no timestamp.
function mysqlDateTimeColumnType(field: DMMF.Field) {
  if (field.nativeType === undefined || field.nativeType === null) return 'datetime(3)'
  const precision = precisionOf(field)
  const sized = (type: string) => (precision === undefined ? type : `${type}(${precision})`)
  switch (field.nativeType[0]) {
    case 'Timestamp':
      return sized('timestamp')
    case 'DateTime':
      return precision === '6' ? null : sized('datetime')
    case 'Time':
      return precision === '6' ? null : sized('time')
    default:
      return null
  }
}

// The MySQL native types whose column is named for them alone, and those with a length (one when
// none is given), where Django's own field makes another column (a TextField is a longtext, a
// BinaryField a longblob, a FloatField a double, a CharField a varchar).
const MYSQL_COLUMN_TYPES: { readonly [nativeType: string]: string } = {
  TinyText: 'tinytext',
  Text: 'text',
  MediumText: 'mediumtext',
  TinyBlob: 'tinyblob',
  Blob: 'blob',
  MediumBlob: 'mediumblob',
  TinyInt: 'tinyint',
  UnsignedTinyInt: 'tinyint unsigned',
  MediumInt: 'mediumint',
  UnsignedMediumInt: 'mediumint unsigned',
  Year: 'year',
  Float: 'float',
}
const MYSQL_SIZED_COLUMN_TYPES: { readonly [nativeType: string]: string } = {
  Char: 'char',
  VarBinary: 'varbinary',
  Binary: 'binary',
  Bit: 'bit',
}

// Prisma's column of a MySQL native type Django has no field for, by the native type's name.
function mysqlNativeColumnType(field: DMMF.Field) {
  // A `Boolean @db.TinyInt` is Prisma's BOOLEAN, which Django's BooleanField makes too.
  if (field.type === 'Boolean' || field.nativeType === undefined || field.nativeType === null) {
    return null
  }
  const [name, args] = field.nativeType
  const sized = MYSQL_SIZED_COLUMN_TYPES[name]
  if (sized !== undefined) return `${sized}(${args[0] ?? 1})`
  return MYSQL_COLUMN_TYPES[name] ?? null
}

/**
 * The column Prisma makes for a field, where Django's own field would make another: what its field
 * class is given as `db_column_type`. PostgreSQL, CockroachDB and MySQL.
 */
function columnTypeOf(field: DMMF.Field, provider: string) {
  // An identity's class makes its column itself.
  return isIdentity(field, provider) ? null : declaredColumnTypeOf(field, provider)
}

// The column type of a field as columnTypeOf gives it, an identity's included: the Native class an
// identity was declared with before it had one of its own, which the migrations that made it name.
function declaredColumnTypeOf(field: DMMF.Field, provider: string) {
  if (!hasColumnTypes(provider) || field.kind !== 'scalar') return null
  // An autoincrement key is one of Django's auto fields, which make the column themselves, and a key
  // can be a @unique standing in for a missing @id. On MySQL an optional one is a plain nullable
  // field, which makes Prisma's column as any other does.
  if (isAutoincrement(field) && (provider !== 'mysql' || field.isRequired)) return null
  // A MySQL `Boolean @db.Bit(1)` is a BitBooleanField, which makes its column itself.
  if (isBitBoolean(field, provider)) return null
  if (provider === 'mysql') {
    return field.type === 'DateTime' ? mysqlDateTimeColumnType(field) : mysqlNativeColumnType(field)
  }
  // CockroachDB's integer is an INT8, where Prisma's Int, with or without @db.Int4, is an INT4.
  const integer = field.type === 'Int' && (field.nativeType?.[0] ?? 'Int4') === 'Int4'
  if (provider === 'cockroachdb' && integer) return 'int4'
  return field.type === 'DateTime' ? dateTimeColumnType(field) : nativeColumnType(field, provider)
}

/**
 * A PostgreSQL @db.Money, which MoneyField reads as numeric. Not a list: ArrayField selects its
 * column itself, and psycopg has no loader for money[].
 */
function isMoney(field: DMMF.Field, provider: string) {
  return (
    provider === 'postgresql' &&
    field.type === 'Decimal' &&
    field.nativeType?.[0] === 'Money' &&
    !field.isList
  )
}

function scalarElementLiteral(field: DMMF.Field, value: unknown) {
  const { type } = field
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'number') {
    return type === 'Decimal' ? `Decimal("${value}")` : String(value)
  }
  if (typeof value === 'string') {
    if (type === 'BigInt') return value
    if (type === 'Decimal') return `Decimal("${value}")`
    if (type === 'DateTime') return dateTimeLiteral(field, value)
    // A Json list default arrives as one JSON document per element; the column
    // stores the parsed value, not the text of it.
    if (type === 'Json') return jsonToPythonLiteral(JSON.parse(value))
    return toPythonString(value)
  }
  return jsonToPythonLiteral(value)
}

function fieldColumnName(field: DMMF.Field) {
  return field.dbName ?? field.name
}

// Prisma field names are unique per model and model names are unique, so a
// model plus a field names one thing; "." cannot appear in either.
function nameKey(modelName: string, fieldName: string) {
  return `${modelName}.${fieldName}`
}

// Two Prisma names can fold onto one Python identifier — `myValue` and
// `my_value` both snake_case to `my_value`, `value_` and `value_field` both
// dodge fields.E001 as `value_field`. Python would keep the last definition and
// the other column would vanish without a word, so the later one steps aside.
function claimName(preferred: string, taken: Set<string>) {
  const free = taken.has(preferred)
    ? Array.from({ length: taken.size + 1 }, (_, i) => `${preferred}_${i + 2}`).find(
        (candidate) => !taken.has(candidate),
      )
    : preferred
  const name = free ?? preferred
  taken.add(name)
  return name
}

// The module-level names a model's class body reads while Python executes it:
// `models` on every field line, and what a default names (`now_milliseconds`,
// `uuid.uuid4`, `date(...)`, `list`, a helper function). An attribute is
// always lower snake_case, so the capitalised ones (`UtcDateTimeField`,
// `ArrayField`, `Decimal`, an enum class) cannot be hidden by a field.
const MODULE_NAMES = new Set([
  'models',
  'timezone',
  'uuid',
  'uuid6',
  'datetime',
  'date',
  'time',
  'utc_today',
  'utc_time',
  'now_milliseconds',
  'uuid4_str',
  'uuid7_str',
  'ulid_str',
  'cuid_str',
  'cuid2_str',
  'nanoid_str',
  'partial',
  'list',
  'dict',
])

// The attribute a field is emitted under, resolved once per model so that the
// columns, the Meta options and the composite primary key all name the same
// thing. Walked in field order, which is the order the class body is written in,
// and claiming a name only for the fields that are actually emitted.
//
// A class attribute hides a module-level name of the same spelling from every
// line after it in the class body: a field `uuid` followed by a column
// whose default is `uuid.uuid4` would read the field. Such a field takes
// inspectdb's `<name>_field`, as a reserved name does, and keeps its column
// through db_column.
// `pk` belongs to Django, whether or not this model declares a composite one.
const DJANGO_OWN_ATTRS: readonly string[] = ['pk']

function modelAttrNames(
  model: DMMF.Model,
  m2mTables: readonly { relationName: string; leftModel: string; rightModel: string }[],
) {
  const belongsTo = singleColumnBelongsTo(model)
  const fkByScalarName = new Map(belongsTo.map((f) => [f.relationFromFields?.[0], f]))
  // `pk` belongs to Django, whether or not this model declares a composite one.
  const taken = new Set(DJANGO_OWN_ATTRS)
  const names = new Map<string, string>()
  // What each field's line reads, at the field's place in the body. A foreign
  // key is written where its scalar column sits, so its defaults are read
  // there; a relation field writes a line only on the declaring side of a
  // many-to-many. A default helper's name is read too, but helpers step aside
  // from every attribute in resolveNames.
  const unresolved = { attr: new Map<string, string>(), helper: new Map<string, string>() }
  const reads = model.fields.map((field) => {
    if (field.kind === 'object') {
      return field.isList && isDeclaringM2MSide(model, field, m2mTables) ? ['models'] : []
    }
    // `default=partial(nanoid_str, size=10)` reads both names.
    // Only the names matter here, and no provider changes them.
    const defaults = formatDefaultArgs(model, field, unresolved, undefined).flatMap((arg) => {
      const match = /^\w+=(partial\()?([a-z_]\w*)/u.exec(arg)
      if (match === null) return []
      return match[1] === undefined ? [match[2]] : ['partial', match[2]]
    })
    return ['models', ...defaults]
  })

  for (const [i, field] of model.fields.entries()) {
    const readLater = new Set(reads.slice(i + 1).flat())
    const attrFor = (prismaName: string) => {
      const attr = djangoAttrName(makeSnakeCase(prismaName))
      return MODULE_NAMES.has(attr) && readLater.has(attr) ? `${attr}_field` : attr
    }
    if (field.kind === 'object') {
      if (field.isList && isDeclaringM2MSide(model, field, m2mTables)) {
        names.set(field.name, claimName(attrFor(field.name), taken))
      }
      continue
    }
    const owner = fkByScalarName.get(field.name)
    if (owner !== undefined) {
      // A foreign key is reachable by the relation field's name and by the
      // scalar column it collapsed, and both must answer with one attribute.
      const attr = claimName(attrFor(owner.name), taken)
      names.set(owner.name, attr)
      names.set(field.name, attr)
      continue
    }
    names.set(field.name, claimName(attrFor(field.name), taken))
  }

  return names
}

// Helper function names live in the module, so they are resolved across every
// model at once: `Foo.barBaz` and `FooBar.baz` both want `foo_bar_baz_default`.
export function resolveNames(
  models: readonly DMMF.Model[],
  m2mTables: readonly { relationName: string; leftModel: string; rightModel: string }[] = [],
) {
  const attr = new Map<string, string>()
  for (const model of models) {
    for (const [fieldName, attrName] of modelAttrNames(model, m2mTables)) {
      attr.set(nameKey(model.name, fieldName), attrName)
    }
  }

  // A helper is read in the class body by its name, so it steps aside from
  // every attribute a field took as well.
  const takenHelpers = new Set([
    'uuid4_str',
    'uuid7_str',
    'ulid_str',
    'cuid_str',
    'cuid2_str',
    'nanoid_str',
    ...attr.values(),
  ])
  const helper = new Map<string, string>()
  for (const model of models) {
    for (const field of model.fields) {
      if (field.kind === 'object') continue
      const attrName = attr.get(nameKey(model.name, field.name)) ?? makeSnakeCase(field.name)
      helper.set(
        nameKey(model.name, field.name),
        claimName(`${makeSnakeCase(model.name)}_${attrName}_default`, takenHelpers),
      )
    }
  }

  return { attr, helper } as const
}

type Names = ReturnType<typeof resolveNames>

function attrNameOf(names: Names, model: DMMF.Model, field: DMMF.Field) {
  return names.attr.get(nameKey(model.name, field.name)) ?? djangoAttrName(fieldColumnName(field))
}

function helperNameOf(names: Names, model: DMMF.Model, field: DMMF.Field) {
  return (
    names.helper.get(nameKey(model.name, field.name)) ??
    `${makeSnakeCase(model.name)}_${djangoAttrName(makeSnakeCase(field.name))}_default`
  )
}

// A JSON object/array or populated scalar-list default needs a module-level
// function: a shared mutable literal is the classic pitfall, and Django
// migrations cannot serialize a lambda.
// The Python type of a list default's elements.
function listElementPythonType(field: DMMF.Field) {
  if (field.kind === 'enum') return 'str'
  return field.type === 'DateTime' ? dateTimeKind(field) : (PRISMA_TO_PYTHON[field.type] ?? 'str')
}

function fieldDefaultHelper(
  model: DMMF.Model,
  field: DMMF.Field,
  names: Names,
  enumMap: ReadonlyMap<string, DMMF.DatamodelEnum>,
) {
  const helperName = helperNameOf(names, model, field)
  if (field.isList && Array.isArray(field.default) && field.default.length > 0) {
    // An enum list default arrives as Prisma-level value names; the column
    // stores the mapped ones, which the TextChoices members carry.
    const enumDef = field.kind === 'enum' ? enumMap.get(field.type) : undefined
    const pythonType = listElementPythonType(field)
    const items = field.default
      .map((v) =>
        enumDef !== undefined && typeof v === 'string'
          ? `${makePascalCase(field.type)}.${enumMemberName(v)}`
          : scalarElementLiteral(field, v),
      )
      .join(', ')
    return [`def ${helperName}() -> list[${pythonType}]:`, `    return [${items}]`].join('\n')
  }
  if (field.type === 'Json' && typeof field.default === 'string') {
    const parsed: unknown = JSON.parse(field.default)
    if (typeof parsed === 'object' && parsed !== null) {
      const isEmpty = Array.isArray(parsed) ? parsed.length === 0 : Object.keys(parsed).length === 0
      if (isEmpty) return null
      const returnType = Array.isArray(parsed) ? 'list[Any]' : 'dict[str, Any]'
      return [
        `def ${helperName}() -> ${returnType}:`,
        `    return ${jsonToPythonLiteral(parsed)}`,
      ].join('\n')
    }
    // Django's fields.E010 wants every JSONField default behind a callable,
    // scalar values included.
    return [
      `def ${helperName}() -> ${jsonScalarReturnType(parsed)}:`,
      `    return ${jsonToPythonLiteral(parsed)}`,
    ].join('\n')
  }
  return null
}

function pythonBytesLiteral(base64: string) {
  const escaped = [...Buffer.from(base64, 'base64')]
    .map((byte) => `\\x${byte.toString(16).padStart(2, '0')}`)
    .join('')
  return `b"${escaped}"`
}

function jsonScalarReturnType(parsed: unknown) {
  if (typeof parsed === 'string') return 'str'
  if (typeof parsed === 'boolean') return 'bool'
  if (typeof parsed === 'number') return Number.isInteger(parsed) ? 'int' : 'float'
  return 'None'
}

export function collectDefaultHelpers(
  models: readonly DMMF.Model[],
  names: Names,
  enums?: readonly DMMF.DatamodelEnum[],
) {
  const enumMap = new Map((enums ?? []).map((e) => [e.name, e]))
  const idHelpers = [
    models.some((m) =>
      m.fields.some((f) => uuidDefaultVersion(f) === 4 && f.nativeType?.[0] !== 'Uuid'),
    )
      ? ['def uuid4_str() -> str:', '    return str(uuid.uuid4())'].join('\n')
      : null,
    models.some((m) =>
      m.fields.some((f) => uuidDefaultVersion(f) === 7 && f.nativeType?.[0] !== 'Uuid'),
    )
      ? ['def uuid7_str() -> str:', '    return str(uuid6.uuid7())'].join('\n')
      : null,
    models.some((m) => m.fields.some((f) => isUlidDefault(f)))
      ? ['def ulid_str() -> str:', '    return str(ULID())'].join('\n')
      : null,
    // cuid ships no types, so mypy reads its call as Any: str() gives the helper the str it returns.
    models.some((m) => m.fields.some((f) => cuidDefaultVersion(f) === 1))
      ? ['def cuid_str() -> str:', '    return str(cuid.cuid())'].join('\n')
      : null,
    models.some((m) => m.fields.some((f) => cuidDefaultVersion(f) === 2))
      ? ['def cuid2_str() -> str:', '    return cuid2.create_id()'].join('\n')
      : null,
  ].filter((h) => h !== null)

  // One helper for every length, so that a migration naming it still loads after
  // a length changes. generate() takes the alphabet first: the length goes by name.
  const nanoidHelpers = models.some((m) => m.fields.some((f) => nanoidDefault(f) !== null))
    ? [
        ['def nanoid_str(size: int = 21) -> str:', '    return nanoid.generate(size=size)'].join(
          '\n',
        ),
      ]
    : []

  // What now() and @updatedAt stamp on a date or a time column: the UTC date or
  // time of day, as Prisma Client writes them.
  const nowKinds = new Set(
    models.flatMap((m) =>
      m.fields.filter((f) => isNowDefault(f) || f.isUpdatedAt === true).map((f) => dateTimeKind(f)),
    ),
  )
  // Prisma's DateTime is timestamp(3) / datetime(3): a now() or @updatedAt stamp
  // with microseconds would leave the instance (and a primary key it is part of)
  // apart from its row.
  const nowHelpers = [
    nowKinds.has('datetime')
      ? [
          'def now_milliseconds() -> datetime:',
          '    now = timezone.now()',
          '    return now.replace(microsecond=now.microsecond // 1000 * 1000)',
        ].join('\n')
      : null,
    nowKinds.has('date')
      ? ['def utc_today() -> date:', '    return datetime.now(dt_timezone.utc).date()'].join('\n')
      : null,
    nowKinds.has('time')
      ? [
          'def utc_time() -> time:',
          '    now = datetime.now(dt_timezone.utc)',
          '    return now.replace(microsecond=now.microsecond // 1000 * 1000).time()',
        ].join('\n')
      : null,
  ].filter((h) => h !== null)

  const fieldHelpers = models.flatMap((model) =>
    model.fields
      .filter((f) => f.kind !== 'object')
      .map((field) => fieldDefaultHelper(model, field, names, enumMap))
      .filter((h) => h !== null),
  )

  return [...idHelpers, ...nanoidHelpers, ...nowHelpers, ...fieldHelpers]
}

// The connection vendor of a provider's database: django-cockroachdb's backend is its own.
function vendorOf(provider: string) {
  return provider === 'cockroachdb' || provider === 'mysql' ? provider : 'postgresql'
}

// What a field class that can make Prisma's column holds: an optional `db_column_type`, written
// into the migration so that changing it is an AlterField, and the column it names on the schema's
// own database only (another backend, such as a test database on SQLite, makes Django's column).
function columnTypeMethods(provider: string) {
  return `    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "${vendorOf(provider)}":
            return self.db_column_type
        return super().db_type(connection)`
}

// The Django fields a native column type is declared on, each with a Native class of its own.
const NATIVE_FIELD_BASES = [
  'CharField',
  'TextField',
  'SmallIntegerField',
  'IntegerField',
  'PositiveSmallIntegerField',
  'PositiveIntegerField',
  'PositiveBigIntegerField',
  'FloatField',
  'BigIntegerField',
  'DecimalField',
  'BinaryField',
  'TimeField',
  'DateTimeField',
] as const

type NativeFieldBase = (typeof NATIVE_FIELD_BASES)[number]

// MySQL rounds a fraction of a second to its column's precision, up to the next second (or past a
// time's 23:59:59, to a 24:00:00 Django cannot read back): a value written by save(), bulk_create()
// or update() is cut to it first, as Prisma Client's milliseconds are. A lookup's value is left
// whole, so a range keeps its bounds; the instance keeps its own value until it is read again. A
// column of Django's own precision, 6, is left alone.
const MYSQL_TRUNCATED_FRACTION = `def _truncated_microsecond(microsecond: int, column_type: str) -> int:
    step: int = 10 ** (6 - int(column_type.partition("(")[2].rstrip(")") or 0))
    return microsecond // step * step`

// A time or a DateTime on MySQL is cut to its column's precision when written (MYSQL_TRUNCATED_FRACTION).
const MYSQL_TRUNCATE_ON_SAVE = `

    def get_db_prep_save(self, value: Any, connection: BaseDatabaseWrapper) -> Any:
        value = self.get_prep_value(value)
        if connection.vendor == "mysql" and self.db_column_type is not None and hasattr(value, "microsecond"):
            value = value.replace(microsecond=_truncated_microsecond(value.microsecond, self.db_column_type))
        return super().get_db_prep_save(value, connection)`

// Prisma's unsigned columns on MySQL have no CHECK, where Django's positive fields add `col >= 0`.
const MYSQL_NO_CHECK = `

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)`

function nativeFieldClass(base: NativeFieldBase, provider: string) {
  const mysql = provider === 'mysql'
  const truncated = mysql && base === 'TimeField' ? MYSQL_TRUNCATE_ON_SAVE : ''
  const unchecked = mysql && base.startsWith('Positive') ? MYSQL_NO_CHECK : ''
  return `class Native${base}(models.${base}):  # type: ignore[type-arg]
${columnTypeMethods(provider)}${truncated}${unchecked}`
}

// Django's PostgreSQL date and time transforms (__date, __hour, Trunc*, Extract*) take a column to
// the current zone with AT TIME ZONE, which on a timestamp without a zone goes the other way: the
// column is read as the UTC instant it holds first.
function utcInstant(provider: string) {
  return `class _UtcInstant(models.Func):
    template = "%(expressions)s"
    output_field = models.DateTimeField()

    def as_${vendorOf(provider)}(self, compiler: Any, connection: BaseDatabaseWrapper, **extra_context: Any) -> Any:
        return self.as_sql(compiler, connection, template="(%(expressions)s AT TIME ZONE 'UTC')", **extra_context)`
}

const UTC_TRANSFORMS = `

    def get_transform(self, lookup_name: str) -> Any:
        transform = super().get_transform(lookup_name)
        return None if transform is None else lambda lhs: transform(_UtcInstant(lhs))`

// The auto field class of each integer field a column the database fills can be declared on.
const AUTO_INCREMENT_BASES: { readonly [base: string]: { name: string; internal: string } } = {
  IntegerField: { name: 'AutoIncrementField', internal: 'AutoField' },
  BigIntegerField: { name: 'BigAutoIncrementField', internal: 'BigAutoField' },
  SmallIntegerField: { name: 'SmallAutoIncrementField', internal: 'SmallAutoField' },
  // MySQL's unsigned integers: AUTO_INCREMENT keeps them unsigned.
  PositiveIntegerField: { name: 'PositiveAutoIncrementField', internal: 'AutoField' },
  PositiveBigIntegerField: { name: 'PositiveBigAutoIncrementField', internal: 'BigAutoField' },
  PositiveSmallIntegerField: {
    name: 'PositiveSmallAutoIncrementField',
    internal: 'SmallAutoField',
  },
}

// The type of the identity a column of each of those fields is on CockroachDB, where Django's
// integer is an INT8: Prisma's INT4, INT8 or INT2.
const IDENTITY_TYPES: { readonly [base: string]: string } = {
  IntegerField: 'int4',
  BigIntegerField: 'int8',
  SmallIntegerField: 'int2',
}

// The column type an auto field is given on MySQL, which its migration keeps.
const COLUMN_TYPE_KEPT =
  '        if self.db_column_type is not None:\n            kwargs["db_column_type"] = self.db_column_type\n'

// What every auto-increment class shares: the column is the database's to fill, so an unset value
// is inserted as DEFAULT and read back with RETURNING, and an update writes the stored value back.
// It is never required in a form, and its default is None, so that adding it to a table writes no
// DEFAULT beside the identity; both stay out of the migration. A class an identity is declared with
// takes `identity`, which the migration keeps.
function autoIncrementCommon(identity: boolean, columnType: boolean) {
  const parameter = `${identity ? 'identity: bool = False, ' : ''}${columnType ? 'db_column_type: str | None = None, ' : ''}`
  const assigned = `${identity ? '        self.identity = identity\n' : ''}${columnType ? '        self.db_column_type = db_column_type\n' : ''}`
  const kept = `${identity ? '        if self.identity:\n            kwargs["identity"] = True\n' : ''}${columnType ? COLUMN_TYPE_KEPT : ''}`
  return `    db_returning = True

    def __init__(self, *args: Any, ${parameter}**kwargs: Any) -> None:
${assigned}        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
${kept}        return name, path, args, kwargs`
}

// The column of a MySQL auto field: Prisma's (a tinyint or a mediumint, signed or not) when it is
// given one, and AUTO_INCREMENT; a foreign key to it takes the column without AUTO_INCREMENT.
function mysqlAutoColumnMethods(base: string) {
  return `    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor != "mysql":
            return super().db_type(connection)
        return f"{self.db_column_type or models.${base}().db_type(connection)} AUTO_INCREMENT"

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> Any:
        if connection.vendor == "mysql" and self.db_column_type is not None:
            return self.db_column_type
        return models.${base}().db_type(connection)`
}

const AUTO_INCREMENT_PRE_SAVE = `    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)`

// The methods that make an identity of `type` on CockroachDB, the column Prisma makes for sequence()
// where Django's auto field would make unique_rowid().
function identityMethods(type: string) {
  return `    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "${type}"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())`
}

// A column the database fills. Django has no auto field that is not the key: on PostgreSQL and
// CockroachDB the field takes the internal type of Django's auto field, so the schema editor makes
// and alters it as one (an identity column, or unique_rowid() on CockroachDB, which Prisma reads as
// autoincrement); SQLite takes no AUTOINCREMENT on a column that is not the key. One an identity is
// declared with makes that column as Prisma does on CockroachDB. On MySQL it keeps its own type,
// unsigned included, and is AUTO_INCREMENT.
function autoIncrementField(
  base: string,
  { name, internal }: { name: string; internal: string },
  provider: string,
  identity: boolean,
) {
  const identityType = identity ? IDENTITY_TYPES[base] : undefined
  const suffix =
    identityType === undefined
      ? `    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())`
      : identityMethods(identityType)
  const own =
    provider === 'mysql'
      ? `${mysqlAutoColumnMethods(base)}

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)`
      : `    def get_internal_type(self) -> str:
        return "${internal}"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

${suffix}`
  return `class ${name}(models.${base}):  # type: ignore[type-arg]
${autoIncrementCommon(identityType !== undefined, provider === 'mysql')}

${own}

${AUTO_INCREMENT_PRE_SAVE}`
}

/**
 * A required CockroachDB `@default(sequence())` integer, which Prisma makes an identity of its own
 * width (`INT4 NOT NULL GENERATED BY DEFAULT AS IDENTITY`). An optional one is left a plain nullable
 * field, as an optional autoincrement one is.
 */
function isIdentity(field: DMMF.Field, provider: string) {
  return (
    provider === 'cockroachdb' &&
    isSequenceDefault(field) &&
    field.isRequired &&
    !field.isList &&
    (field.type === 'Int' || field.type === 'BigInt') &&
    ['Int2', 'Int4', 'Int8'].includes(field.nativeType?.[0] ?? 'Int4')
  )
}

/**
 * The class a column the database fills is declared with, or null for any other field: a non-key
 * autoincrement column, and an identity, the key too, which Django's auto field would make
 * unique_rowid(). An optional autoincrement column is left a plain nullable field: an identity
 * cannot be NULL.
 */
function autoIncrementClass(field: DMMF.Field, isPk: boolean, provider: string) {
  const autoIncrement = !isPk && isAutoincrement(field) && field.isRequired
  if (!autoIncrement && !isIdentity(field, provider)) return null
  return AUTO_INCREMENT_BASES[columnDjangoField(field, provider).ctor]?.name ?? null
}

// The auto field of a MySQL unsigned autoincrement key, by the positive field of its column.
const UNSIGNED_KEYS: {
  readonly [base: string]: { name: string; auto: string; signed: string }
} = {
  PositiveIntegerField: { name: 'PositiveAutoField', auto: 'AutoField', signed: 'IntegerField' },
  PositiveBigIntegerField: {
    name: 'PositiveBigAutoField',
    auto: 'BigAutoField',
    signed: 'BigIntegerField',
  },
  PositiveSmallIntegerField: {
    name: 'PositiveSmallAutoField',
    auto: 'SmallAutoField',
    signed: 'SmallIntegerField',
  },
}

/** The base of a MySQL unsigned autoincrement key (`Int @id @default(autoincrement()) @db.UnsignedInt`), or null. */
function unsignedKeyBase(field: DMMF.Field, isPk: boolean, provider: string) {
  if (!isPk || provider !== 'mysql' || !isAutoincrement(field)) return null
  const base = columnDjangoField(field, provider).ctor
  return UNSIGNED_KEYS[base] === undefined ? null : base
}

// The optional column type of a MySQL auto key, which its migration keeps.
const AUTO_COLUMN_TYPE_INIT = `    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
${COLUMN_TYPE_KEPT}        return name, path, args, kwargs`

// A MySQL unsigned autoincrement key: one of Django's auto fields, which Django reads back after an
// insert with LAST_INSERT_ID(), with the internal type of the positive field, so its range is the
// unsigned one (Django finds no row for a key past the signed range otherwise). On MySQL it makes
// Prisma's `int unsigned AUTO_INCREMENT`, which a foreign key to it follows, and no CHECK, as
// Prisma's column has none; elsewhere (a test database on SQLite) it makes Django's auto field.
function unsignedKeyField(base: string) {
  const { name, auto, signed } = UNSIGNED_KEYS[base] ?? { name: '', auto: '', signed: '' }
  return `class ${name}(models.${auto}):  # type: ignore[type-arg]
${AUTO_COLUMN_TYPE_INIT}

    def get_internal_type(self) -> str:
        return "${base}"

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor == "mysql":
            return f"{self.db_column_type or models.${base}().db_type(connection)} AUTO_INCREMENT"
        return models.${auto}().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        return connection.data_types_suffix.get("${auto}")

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor == "mysql":
            return self.db_column_type or models.${base}().db_type(connection)
        return models.${signed}().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None`
}

// A MySQL `@db.TinyInt` or `@db.MediumInt` autoincrement key: Django's auto field, made as Prisma's
// tinyint or mediumint AUTO_INCREMENT, which a foreign key to it follows.
const NATIVE_AUTO_FIELD = `class NativeAutoField(models.AutoField):  # type: ignore[type-arg]
${AUTO_COLUMN_TYPE_INIT}

${mysqlAutoColumnMethods('IntegerField')}`

/** A MySQL signed `@db.TinyInt` or `@db.MediumInt` autoincrement key, which NativeAutoField declares. */
function isNativeAutoKey(field: DMMF.Field, isPk: boolean, provider: string) {
  return (
    isPk &&
    provider === 'mysql' &&
    isAutoincrement(field) &&
    ['TinyInt', 'MediumInt'].includes(field.nativeType?.[0] ?? '')
  )
}

// The column type Prisma makes for a MySQL autoincrement column Django's field makes wider: a
// tinyint or a mediumint, signed or not.
function mysqlAutoColumnType(field: DMMF.Field, provider: string) {
  if (provider !== 'mysql' || !isAutoincrement(field) || !field.isRequired) return null
  const name = field.nativeType?.[0] ?? ''
  return ['TinyInt', 'UnsignedTinyInt', 'MediumInt', 'UnsignedMediumInt'].includes(name)
    ? mysqlNativeColumnType(field)
    : null
}

// Whether a model has a MySQL `@db.TinyInt` or `@db.MediumInt` autoincrement key.
function nativeAutoKeys(models: readonly DMMF.Model[], provider: string) {
  return models.some((model) => {
    const pk = primaryKeyFields(model)
    const key = pk.length === 1 ? model.fields.find((f) => f.name === pk[0]) : undefined
    return key !== undefined && isNativeAutoKey(key, true, provider)
  })
}

// The bases of the MySQL unsigned autoincrement keys of the models.
function unsignedKeyBases(models: readonly DMMF.Model[], provider: string) {
  return models.flatMap((model) => {
    const pk = primaryKeyFields(model)
    if (pk.length !== 1) return []
    const key = model.fields.find((f) => f.name === pk[0])
    const base = key === undefined ? null : unsignedKeyBase(key, true, provider)
    return base === null ? [] : [base]
  })
}

// The columns of a model declared with an auto-increment class: not a single-field autoincrement
// key, which is Django's own auto field, nor a foreign key's scalar.
function autoIncrementColumns(model: DMMF.Model, provider: string) {
  const pk = primaryKeyFields(model)
  const singlePk = pk.length === 1 ? pk[0] : undefined
  const collapsed = new Set(singleColumnBelongsTo(model).map((f) => f.relationFromFields?.[0]))
  return model.fields
    .filter((f) => f.kind === 'scalar' && !collapsed.has(f.name))
    .filter((f) => autoIncrementClass(f, f.name === singlePk, provider) !== null)
}

// The Django field each column of the models declared with an auto-increment class is declared on.
function autoIncrementBases(models: readonly DMMF.Model[], provider: string) {
  return models.flatMap((model) =>
    autoIncrementColumns(model, provider).map((f) => columnDjangoField(f, provider).ctor),
  )
}

// cspell:ignore datetimefield
function utcDateTimeField(provider: string) {
  const zoneless = hasEnumTypes(provider)
  const columnType = hasColumnTypes(provider) ? `${columnTypeMethods(provider)}\n\n` : ''
  const instant = zoneless ? `${utcInstant(provider)}\n\n\n` : ''
  return `${instant}class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
${columnType}    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        if not prepared:
            value = self.get_prep_value(value)
        if not isinstance(value, datetime):
            return super().get_db_prep_value(value, connection, prepared=True)
        if timezone.is_naive(value):
            value = timezone.make_aware(value, timezone.get_default_timezone())
        value = value.astimezone(dt_timezone.utc)
        if connection.vendor == "sqlite":
            return value.isoformat(timespec="milliseconds")
        return connection.ops.adapt_datetimefield_value(value.replace(tzinfo=None))

    def from_db_value(self, value: datetime | None, expression: Any, connection: BaseDatabaseWrapper) -> datetime | None:
        if value is None:
            return None
        if timezone.is_naive(value):
            value = value.replace(tzinfo=dt_timezone.utc)
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())${provider === 'mysql' ? MYSQL_TRUNCATE_ON_SAVE : ''}${zoneless ? UTC_TRANSFORMS : ''}`
}

// PostgreSQL's money is read back as text in the session's currency format ('$1.50'), and has no
// comparison with numeric: as Prisma does, it is selected as numeric, and a value is bound untyped,
// as its text, which PostgreSQL takes as money. A subquery keeps it money, for the comparison it
// feeds, and what INSERT ... RETURNING hands back, which is not selected through select_format, is
// read from its text.
const MONEY_FIELD = `class MoneyField(models.DecimalField):  # type: ignore[type-arg]
    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        return "money" if connection.vendor == "postgresql" else super().db_type(connection)

    def select_format(self, compiler: Any, sql: str, params: Any) -> Any:
        if compiler.connection.vendor != "postgresql" or compiler.query.subquery:
            return super().select_format(compiler, sql, params)
        return f"({sql})::numeric", params

    def from_db_value(self, value: Any, expression: Any, connection: BaseDatabaseWrapper) -> Any:
        if not isinstance(value, str):
            return value
        negative = value.startswith("-") or value.startswith("(")
        digits = "".join(c for c in value if c.isdigit() or c == ".")
        return Decimal(f"-{digits}" if negative else digits)

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        if connection.vendor != "postgresql":
            return super().get_db_prep_value(value, connection, prepared)
        if not prepared:
            value = self.get_prep_value(value)
        if value is None or hasattr(value, "as_sql"):
            return value
        return format(value, "f")`

const AUTO_NOW_QUERY_SET = `_M = TypeVar("_M", bound=models.Model)


class AutoNowQuerySet(models.QuerySet[_M]):
    def update(self, **kwargs: Any) -> int:
        for field in self.model._meta.concrete_fields:
            if getattr(field, "auto_now", False):
                kwargs.setdefault(field.name, getattr(field, "stamp", timezone.now)())
        return super().update(**kwargs)`

/** The databases whose columns a field class can make as Prisma does, through `db_column_type`. */
function hasColumnTypes(provider: string) {
  return hasEnumTypes(provider) || provider === 'mysql'
}

/**
 * A MySQL `Boolean @db.Bit(1)`: Prisma's bit(1), which mysqlclient reads as bytes, so
 * BitBooleanField reads it back as a bool.
 */
function isBitBoolean(field: DMMF.Field, provider: string) {
  return provider === 'mysql' && field.type === 'Boolean' && field.nativeType?.[0] === 'Bit'
}

// MySQL's bit(1) column of a Boolean: mysqlclient reads it as b"\x00" or b"\x01", which Django's
// boolean converter leaves as they are; a bool is written as 0 or 1, which the column takes.
const BIT_BOOLEAN_FIELD = `class BitBooleanField(models.BooleanField):  # type: ignore[type-arg]
    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        return "bit(1)" if connection.vendor == "mysql" else super().db_type(connection)

    def from_db_value(self, value: Any, expression: Any, connection: BaseDatabaseWrapper) -> Any:
        return int.from_bytes(value, "big") != 0 if isinstance(value, bytes) else value`

/** PostgreSQL and CockroachDB, where Prisma makes an enum a type of its own and a list an array. */
function hasEnumTypes(provider: string) {
  return provider === 'postgresql' || provider === 'cockroachdb'
}

/** `"Name"`, as PostgreSQL quotes an identifier. */
function quotedIdentifier(name: string) {
  return `"${name.replaceAll('"', '""')}"`
}

/**
 * The SQL type Prisma creates for each enum: its `@@map` name, in its `@@schema` when it names one.
 *
 * @param enums - The enums of the datamodel.
 * @param schemas - The `@@schema` of each enum that names one, which DMMF does not carry.
 * @returns The quoted type name of each enum, by its Prisma name.
 */
export function enumSqlTypes(
  enums: readonly DMMF.DatamodelEnum[],
  schemas: ReadonlyMap<string, string>,
) {
  return new Map(
    enums.map((e) => {
      const schema = schemas.get(e.name)
      const type = quotedIdentifier(e.dbName ?? e.name)
      return [e.name, schema === undefined ? type : `${quotedIdentifier(schema)}.${type}`]
    }),
  )
}

// An enum list is a column of the enum's array type, which PostgreSQL will not take a text[] for:
// ArrayField's placeholder casts to db_type, so the parameter is bound as the enum's array, and a
// lookup's right-hand side through cast_db_type. The driver knows no loader for the enum, and would
// hand the array back as its text ('{a,b}'), so it is selected as text[].
const ENUM_ARRAY_FIELD = `class EnumArrayField(ArrayField):  # type: ignore[type-arg]
    def __init__(self, base_field: Any, db_enum: str, **kwargs: Any) -> None:
        self.db_enum = db_enum
        super().__init__(base_field, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        kwargs["db_enum"] = self.db_enum
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str:
        return f"{self.db_enum}[]"

    def cast_db_type(self, connection: BaseDatabaseWrapper) -> str:
        return self.db_type(connection)

    def select_format(self, compiler: Any, sql: str, params: Any) -> Any:
        return f"{sql}::text[]", params`

// A @db.Json column is PostgreSQL's json, which psycopg 2 and 3 load into Python values themselves
// (Django registers a text loader for jsonb only): JSONField.from_db_value would hand the value to
// json.loads, and decode a JSON string a second time. On PostgreSQL what the driver loaded is kept as
// it is, and db_type is the column Prisma creates, so that migrate makes json rather than jsonb;
// another backend (a test settings file on SQLite) hands back the text, which JSONField decodes.
// As Prisma Client does, a value is bound as compact JSON text, which json keeps as it is (JSONField
// binds psycopg's Jsonb, which PostgreSQL normalises before the cast to json, losing key order),
// and the column is compared as jsonb, since json has none of the operators JSONField's lookups
// and transforms use: so is the right-hand side of a lookup when it is another @db.Json column
// (filter(metadata=F("other"))), or each such column in the list `in` takes, as PostgreSQL has no
// jsonb = json. A QuerySet on the right-hand side is a Query, not an Expression, and is left as it
// is, as is a subquery given to `in`, which Django handles on its own.
const PLAIN_JSON_FIELD = `class PlainJSONField(models.JSONField):
    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        return "json" if connection.vendor == "postgresql" else super().db_type(connection)

    def from_db_value(self, value: Any, expression: Any, connection: BaseDatabaseWrapper) -> Any:
        if connection.vendor != "postgresql":
            return super().from_db_value(value, expression, connection)
        return value

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        if connection.vendor != "postgresql":
            return super().get_db_prep_value(value, connection, prepared)
        if not prepared:
            value = self.get_prep_value(value)
        return json.dumps(value, cls=self.encoder, ensure_ascii=False, separators=(",", ":"))

    def get_lookup(self, lookup_name: str) -> Any:
        lookup = super().get_lookup(lookup_name)
        if lookup is None:
            return None
        if lookup_name == "in":
            return lambda lhs, rhs: lookup(db_functions.Cast(lhs, models.JSONField()), self.as_jsonb_list(rhs))
        return lambda lhs, rhs: lookup(db_functions.Cast(lhs, models.JSONField()), PlainJSONField.as_jsonb(rhs))

    def get_transform(self, lookup_name: str) -> Any:
        transform = super().get_transform(lookup_name)
        return None if transform is None else lambda lhs: transform(db_functions.Cast(lhs, models.JSONField()))

    @staticmethod
    def output_field_of(value: Any) -> Any:
        if not isinstance(value, (models.Expression, models.Subquery)):
            return None
        try:
            return value.output_field
        except FieldError:
            return None

    @staticmethod
    def as_jsonb(value: Any) -> Any:
        if isinstance(PlainJSONField.output_field_of(value), PlainJSONField):
            return db_functions.Cast(value, models.JSONField())
        return value

    def as_jsonb_list(self, value: Any) -> Any:
        if not isinstance(value, (list, tuple)) or not any(hasattr(v, "resolve_expression") for v in value):
            return value
        return [
            PlainJSONField.as_jsonb(v)
            if hasattr(v, "resolve_expression")
            else db_functions.Cast(models.Value(v, output_field=self), models.JSONField())
            for v in value
        ]`

// A Json[] @db.Json list is json[]. ArrayField's lookups bind each element of a list on the
// right-hand side with get_prep_value, which hands psycopg a dict it cannot adapt, and json has no
// equality for the array's: so a list is bound as the field binds a value, each element as JSON
// text, and both sides are compared as jsonb[]; a list that holds an expression is built as an
// ARRAY of jsonb values. The right-hand side of `in` is a list of such lists, each bound the same
// way. A QuerySet (a Query, not an Expression), and a subquery given to `in`, are left as they
// are, for Django's own handling of them.
const PLAIN_JSON_ARRAY_FIELD = `class PlainJSONArrayField(ArrayField):  # type: ignore[type-arg]
    def get_lookup(self, lookup_name: str) -> Any:
        lookup = super().get_lookup(lookup_name)
        if lookup is None:
            return None
        if lookup_name == "in":
            return lambda lhs, rhs: lookup(
                self.as_jsonb(lhs),
                [self.as_jsonb(v) for v in rhs] if isinstance(rhs, (list, tuple)) else rhs,
            )
        return lambda lhs, rhs: lookup(self.as_jsonb(lhs), self.as_jsonb(rhs))

    def as_jsonb(self, value: Any) -> Any:
        if isinstance(value, (list, tuple)):
            if not any(hasattr(v, "resolve_expression") for v in value):
                return db_functions.Cast(models.Value(list(value), output_field=self), ArrayField(models.JSONField()))
            return models.Func(
                *(
                    PlainJSONField.as_jsonb(v)
                    if hasattr(v, "resolve_expression")
                    else db_functions.Cast(models.Value(v, output_field=self.base_field), models.JSONField())
                    for v in value
                ),
                function="ARRAY",
                template="%(function)s[%(expressions)s]",
                output_field=ArrayField(models.JSONField()),
            )
        if isinstance(PlainJSONField.output_field_of(value), PlainJSONArrayField):
            return db_functions.Cast(value, ArrayField(models.JSONField()))
        return value`

/** A `@db.Json` column on PostgreSQL: the field PlainJSONField declares. */
function isPlainJson(field: DMMF.Field, provider: string) {
  return field.type === 'Json' && field.nativeType?.[0] === 'Json' && provider === 'postgresql'
}

/** An enum list on a database that has enum types: the field EnumArrayField declares. */
function isEnumArray(field: DMMF.Field, provider: string) {
  return field.kind === 'enum' && field.isList && hasEnumTypes(provider)
}

// Django's auto_now takes the local date or time of day, and an instant with
// microseconds; Prisma's @updatedAt on a @db.Date or @db.Time column writes the
// UTC one, and on a DateTime the instant in milliseconds.
const STAMPED_FIELDS = [
  { name: 'UtcDateField', base: 'models.DateField', type: 'date', helper: 'utc_today' },
  { name: 'UtcTimeField', base: 'models.TimeField', type: 'time', helper: 'utc_time' },
  {
    name: 'UtcAutoNowDateTimeField',
    base: 'UtcDateTimeField',
    type: 'datetime',
    helper: 'now_milliseconds',
  },
  {
    name: 'AutoNowDateTimeField',
    base: 'models.DateTimeField',
    type: 'datetime',
    helper: 'now_milliseconds',
  },
] as const

type StampedField = (typeof STAMPED_FIELDS)[number]

// On PostgreSQL, CockroachDB and MySQL a time or a timestamptz is declared on its Native class, which
// can make Prisma's column.
function stampedBase(stamped: StampedField, provider: string) {
  if (!hasColumnTypes(provider)) return stamped.base
  if (stamped.name === 'UtcTimeField') return 'NativeTimeField'
  return stamped.name === 'AutoNowDateTimeField' ? 'NativeDateTimeField' : stamped.base
}

function stampedField(stamped: StampedField, provider: string) {
  const { name, type, helper } = stamped
  const base = stampedBase(stamped, provider)
  // UtcDateTimeField and the Native classes are already declared without type arguments.
  const ignore = base.startsWith('models.') ? '  # type: ignore[type-arg]' : ''
  return `class ${name}(${base}):${ignore}
    def stamp(self) -> ${type}:
        return ${helper}()

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        if not self.auto_now:
            return super().pre_save(model_instance, add)
        value = self.stamp()
        setattr(model_instance, self.attname, value)
        return value`
}

// The scalar fields written as a column of their own: a single-column foreign key's scalar is
// written as the ForeignKey, which takes its column from the field it references.
function ownColumnFields(models: readonly DMMF.Model[]) {
  return models.flatMap((model) => {
    const collapsed = new Set(singleColumnBelongsTo(model).map((f) => f.relationFromFields?.[0]))
    return model.fields.filter((f) => f.kind !== 'object' && !collapsed.has(f.name))
  })
}

// The Native classes a module declares: those its fields are declared with, the bases of its
// @updatedAt classes, and the one each identity was declared with before, which earlier migrations
// still load.
function nativeClassesOf(scalarFields: readonly DMMF.Field[], provider: string) {
  const stamped = new Set(scalarFields.map((f) => stampedFieldClass(f, provider)))
  return new Set(
    [
      ...scalarFields.map((f) =>
        scalarFieldClass(f, provider, columnDjangoField(f, provider).ctor),
      ),
      ...scalarFields
        .filter((f) => isIdentity(f, provider) && declaredColumnTypeOf(f, provider) !== null)
        .map((f) => `Native${columnDjangoField(f, provider).ctor}`),
      ...STAMPED_FIELDS.filter((f) => stamped.has(f.name)).map((f) => stampedBase(f, provider)),
    ].filter((name) => name.startsWith('Native')),
  )
}

// The class an @updatedAt column is declared with.
function stampedFieldClass(field: DMMF.Field, provider: string): StampedField['name'] | null {
  if (field.isUpdatedAt !== true) return null
  const kind = dateTimeKind(field)
  if (kind === 'date') return 'UtcDateField'
  if (kind === 'time') return 'UtcTimeField'
  return holdsUtc(field, provider) ? 'UtcAutoNowDateTimeField' : 'AutoNowDateTimeField'
}

// The field every zoneless DateTime column is declared with, those of an
// @updatedAt column, the one an enum list is declared with, and the QuerySet a model with an @updatedAt field is
// managed by, each written once per file.
export function collectFieldClasses(models: readonly DMMF.Model[], provider: string) {
  const scalarFields = models.flatMap((m) => m.fields.filter((f) => f.kind !== 'object'))
  const stamped = new Set(scalarFields.map((f) => stampedFieldClass(f, provider)))
  const stampedClasses = STAMPED_FIELDS.filter((f) => stamped.has(f.name))
  const columnFields = ownColumnFields(models)
  const declared = nativeClassesOf(columnFields, provider)
  const autoIncrementUsed = new Set(autoIncrementBases(models, provider))
  const truncates =
    provider === 'mysql' &&
    (declared.has('NativeTimeField') || scalarFields.some((f) => holdsUtc(f, provider)))
  return [
    truncates ? MYSQL_TRUNCATED_FRACTION : null,
    ...NATIVE_FIELD_BASES.filter((base) => declared.has(`Native${base}`)).map((base) =>
      nativeFieldClass(base, provider),
    ),
    scalarFields.some((f) => holdsUtc(f, provider)) ? utcDateTimeField(provider) : null,
    ...stampedClasses.map((f) => stampedField(f, provider)),
    columnFields.some((f) => isMoney(f, provider)) ? MONEY_FIELD : null,
    columnFields.some((f) => isBitBoolean(f, provider)) ? BIT_BOOLEAN_FIELD : null,
    nativeAutoKeys(models, provider) ? NATIVE_AUTO_FIELD : null,
    ...Object.keys(UNSIGNED_KEYS)
      .filter((base) => unsignedKeyBases(models, provider).includes(base))
      .map((base) => unsignedKeyField(base)),
    ...Object.entries(AUTO_INCREMENT_BASES)
      .filter(([base]) => autoIncrementUsed.has(base))
      .map(([base, auto]) => autoIncrementField(base, auto, provider, provider === 'cockroachdb')),
    scalarFields.some((f) => isEnumArray(f, provider)) ? ENUM_ARRAY_FIELD : null,
    scalarFields.some((f) => isPlainJson(f, provider)) ? PLAIN_JSON_FIELD : null,
    scalarFields.some((f) => isPlainJson(f, provider) && f.isList) ? PLAIN_JSON_ARRAY_FIELD : null,
    scalarFields.some((f) => f.isUpdatedAt === true) ? AUTO_NOW_QUERY_SET : null,
  ].filter((c) => c !== null)
}

/** `{}`: an object, not an array, with no key. */
function isEmptyObject(value: unknown) {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0
  )
}

// What now() stamps, by the kind of value the column holds.
const NOW_DEFAULTS: { readonly [kind in 'date' | 'time' | 'datetime']: string } = {
  date: 'default=utc_today',
  time: 'default=utc_time',
  datetime: 'default=now_milliseconds',
}

// The default a nanoid() column is made by: nanoid_str, or a partial of it for
// nanoid(16), which a migration serializes as functools.partial.
function nanoidDefaultArg(length: number | null) {
  return length === null ? 'default=nanoid_str' : `default=partial(nanoid_str, size=${length})`
}

// The DEFAULT Prisma Migrate writes for now(): CURRENT_TIMESTAMP, or on MySQL CURRENT_TIMESTAMP(n)
// at the column's precision and none on a DATE or a TIME, as sea-orm's nowSql (MySQL requires both
// of the bare DEFAULT; Django writes it in parentheses, where keeping to them is still safe): 3 for
// a DateTime without a native type, and none for a bare @db.DateTime or @db.Timestamp, the column
// UtcDateTimeField makes. Null too for a field that is not now() or whose column takes no db_default.
function nowDbDefault(field: DMMF.Field, provider: string | undefined) {
  if (!isNowDefault(field) || field.isUpdatedAt === true || !takesDbDefault(field)) return null
  if (provider !== 'mysql') return 'CURRENT_TIMESTAMP'
  if (dateTimeKind(field) !== 'datetime') return null
  const precision =
    field.nativeType === undefined || field.nativeType === null ? '3' : precisionOf(field)
  return precision === undefined ? 'CURRENT_TIMESTAMP' : `CURRENT_TIMESTAMP(${precision})`
}

// The default of a field the server or a generator fills, or null for one
// whose default is a literal or nothing.
function generatedDefaultArgs(field: DMMF.Field, provider: string | undefined) {
  // Prisma's @updatedAt also sets the value on create, as auto_now does on every
  // save(). A bulk UPDATE is the model's AutoNowQuerySet's to stamp: auto_now
  // alone never fires there. auto_now is mutually exclusive with
  // default/db_default.
  if (field.isUpdatedAt === true) return ['auto_now=True']

  const generated = dbGeneratedExpr(field)
  // dbgenerated() is a raw DDL expression no client library can evaluate.
  if (generated !== null) return [`db_default=RawSQL(${toPythonString(generated)}, [])`]

  // Prisma Client fills now() itself, in UTC, and so does `default=`: with both set, Django 5 fills
  // the instance from `default=`, so the database's clock (in the session's zone) is never what a
  // save() writes, and MySQL, which has no RETURNING, is never left with the expression on the
  // instance. `db_default=` writes the DEFAULT clause Prisma Migrate creates, which fills what the
  // ORM does not: an insert from elsewhere, and the existing rows when a migration adds the column,
  // as with Prisma Migrate. Where Django reads the column back through RETURNING (PostgreSQL,
  // CockroachDB, SQLite, MariaDB 10.5+), the value goes through the field's from_db_value, which
  // UtcDateTimeField's takes as UTC.
  if (isNowDefault(field)) {
    const dbDefault = nowDbDefault(field, provider)
    const args = [NOW_DEFAULTS[dateTimeKind(field)]]
    return dbDefault === null
      ? args
      : [...args, `db_default=RawSQL(${toPythonString(dbDefault)}, [])`]
  }

  const uuidVersion = uuidDefaultVersion(field)
  if (uuidVersion !== null) {
    const isNativeUuid = field.nativeType?.[0] === 'Uuid'
    if (isNativeUuid) return [uuidVersion === 7 ? 'default=uuid6.uuid7' : 'default=uuid.uuid4']
    return [uuidVersion === 7 ? 'default=uuid7_str' : 'default=uuid4_str']
  }
  if (isUlidDefault(field)) return ['default=ulid_str']
  // cuid() is the cuid package's (version 1), cuid(2) cuid2's and nanoid() nanoid's, the ids
  // Prisma Client makes.
  const cuidVersion = cuidDefaultVersion(field)
  if (cuidVersion !== null) return [cuidVersion === 2 ? 'default=cuid2_str' : 'default=cuid_str']
  const nanoid = nanoidDefault(field)
  if (nanoid !== null) return [nanoidDefaultArg(nanoid.length)]
  return null
}

// DMMF carries BigInt defaults as digit strings, DateTime literals as ISO
// strings, and Json defaults as JSON text; each needs its Python shape,
// not a bare quoted string.
function stringDefaultArgs(model: DMMF.Model, field: DMMF.Field, def: string, names: Names) {
  if (field.type === 'BigInt') return tableDefault(field, def)
  if (field.type === 'Decimal') return tableDefault(field, `Decimal("${def}")`)
  if (field.type === 'DateTime') return [`default=${dateTimeLiteral(field, def)}`]
  // A Bytes default is base64 text; the column holds the bytes it encodes.
  if (field.type === 'Bytes') return [`default=${pythonBytesLiteral(def)}`]
  if (field.type === 'Json') {
    const parsed: unknown = JSON.parse(def)
    if (Array.isArray(parsed) && parsed.length === 0) return ['default=list']
    if (isEmptyObject(parsed)) return ['default=dict']
    return [`default=${helperNameOf(names, model, field)}`]
  }
  return tableDefault(field, toPythonString(def))
}

// Native types whose column is not read as a plain value, scalar or list alike: a money is selected
// as numeric, and what RETURNING hands back is money text in the server's lc_monetary, which
// MoneyField.from_db_value can only parse in a dot-decimal locale; psycopg has no array loader for
// citext, bit, varbit or xml. Bit also covers MySQL's `Boolean @db.Bit(1)` and `Bytes @db.Bit(n)`,
// which keep `default=` only.
const CUSTOM_READ_NATIVE_TYPES: ReadonlySet<string> = new Set([
  'Citext',
  'Bit',
  'VarBit',
  'Xml',
  'Money',
])

// Whether a field's column may carry a db_default. Django adds every field with one to
// INSERT ... RETURNING, which skips select_format, so the instance gets what the driver loads: the
// text of an enum list (which select_format casts to text[]), or of a column of a
// CUSTOM_READ_NATIVE_TYPES type. Those keep Python's `default=` only; plain columns (text, char,
// integers, float, numeric, boolean, enum) and their lists take both.
function takesDbDefault(field: DMMF.Field) {
  if (field.isList && field.kind === 'enum') return false
  const nativeName = field.nativeType?.[0]
  return nativeName === undefined || !CUSTOM_READ_NATIVE_TYPES.has(nativeName)
}

// A string, number, boolean, enum or empty-list default, which Prisma Migrate writes as the column's
// DEFAULT: `default=` fills the instance in Python, and `db_default=` (Django 5.0+) writes the DEFAULT
// clause, which `default=` alone leaves out of the table `migrate` creates. A column takesDbDefault
// refuses keeps `default=` only. DateTime, Bytes, Json and non-empty list literals are not routed
// here (each needs its own DEFAULT spelling), and neither is now(), whose DEFAULT is raw SQL.
function tableDefault(field: DMMF.Field, value: string, dbValue = value) {
  return takesDbDefault(field)
    ? [`default=${value}`, `db_default=${dbValue}`]
    : [`default=${value}`]
}

function formatDefaultArgs(
  model: DMMF.Model,
  field: DMMF.Field,
  names: Names,
  provider: string | undefined,
) {
  const generated = generatedDefaultArgs(field, provider)
  if (generated !== null) return generated

  const def = field.default
  if (def === undefined) return []
  // autoincrement() and sequence() are the database's to fill: no Python-side
  // default is emitted (an autoincrement key is the AutoField ctor).
  if (isFunctionDefault(def)) return []

  if (Array.isArray(def)) {
    if (def.length > 0) return [`default=${helperNameOf(names, model, field)}`]
    return tableDefault(field, 'list', '[]')
  }
  // An enum default arrives as the Prisma-level value name; the TextChoices
  // member carries the @map-ped database value.
  if (field.kind === 'enum' && typeof def === 'string') {
    return tableDefault(field, `${makePascalCase(field.type)}.${enumMemberName(def)}`)
  }
  if (typeof def === 'boolean') return tableDefault(field, def ? 'True' : 'False')
  if (typeof def === 'number') {
    return tableDefault(field, field.type === 'Decimal' ? `Decimal("${def}")` : `${def}`)
  }
  if (typeof def === 'string') return stringDefaultArgs(model, field, def, names)
  return []
}

function autoFieldCtor(field: DMMF.Field) {
  if (field.nativeType?.[0] === 'SmallInt') return 'SmallAutoField'
  return field.type === 'BigInt' ? 'BigAutoField' : 'AutoField'
}

function scalarFieldClass(field: DMMF.Field, provider: string, ctor: string) {
  const stamped = stampedFieldClass(field, provider)
  if (stamped !== null) return stamped
  if (holdsUtc(field, provider)) return 'UtcDateTimeField'
  if (isMoney(field, provider)) return 'MoneyField'
  if (isBitBoolean(field, provider)) return 'BitBooleanField'
  if (isPlainJson(field, provider)) return 'PlainJSONField'
  // A MySQL unsigned column is a Native class too, which leaves out Django's CHECK (col >= 0).
  const unchecked =
    provider === 'mysql' &&
    ctor.startsWith('Positive') &&
    field.kind === 'scalar' &&
    !(isAutoincrement(field) && field.isRequired)
  return columnTypeOf(field, provider) === null && !unchecked ? `models.${ctor}` : `Native${ctor}`
}

// The class a scalar column of a model is declared with: a non-key autoincrement column's own, or
// the one its type takes.
function columnFieldClass(field: DMMF.Field, isPk: boolean, provider: string, ctor: string) {
  if (isNativeAutoKey(field, isPk, provider)) return 'NativeAutoField'
  const unsignedKey = unsignedKeyBase(field, isPk, provider)
  if (unsignedKey !== null) return UNSIGNED_KEYS[unsignedKey]?.name ?? ctor
  return autoIncrementClass(field, isPk, provider) ?? scalarFieldClass(field, provider, ctor)
}

// The range of an integer column Django holds in a wider field: PostgreSQL's oid in a bigint, and
// MySQL's tinyint, mediumint and year (1901 to 2155; MySQL reads 1 to 99 as a year of this century or
// the last) in a smallint or an integer.
const INTEGER_RANGES: { readonly [nativeType: string]: readonly [number, number] } = {
  Oid: [0, 4_294_967_295],
  TinyInt: [-128, 127],
  UnsignedTinyInt: [0, 255],
  MediumInt: [-8_388_608, 8_388_607],
  UnsignedMediumInt: [0, 16_777_215],
  Year: [1901, 2155],
}

// What a field's class is given beyond Django's own arguments: the column Prisma makes, and for an
// integer Django holds in a wider field, the range it takes.
function columnTypeArgs(field: DMMF.Field, provider: string) {
  if (isIdentity(field, provider)) return ['identity=True']
  const columnType = columnTypeOf(field, provider) ?? mysqlAutoColumnType(field, provider)
  if (columnType === null) return []
  const range = INTEGER_RANGES[field.nativeType?.[0] ?? '']
  return [
    `db_column_type=${toPythonString(columnType)}`,
    ...(range === undefined
      ? []
      : [`validators=[MinValueValidator(${range[0]}), MaxValueValidator(${range[1]})]`]),
  ]
}

// The field class of a scalar column. Prisma makes a String with no native
// type VARCHAR(191) on MySQL: a TextField would be longtext there, which MySQL
// cannot use in a key, a unique constraint or an index without a key length.
function columnDjangoField(field: DMMF.Field, provider: string) {
  if (field.kind === 'enum') {
    return { ctor: 'TextField', typeArgs: [`choices=${makePascalCase(field.type)}.choices`] }
  }
  return provider === 'mysql' &&
    field.type === 'String' &&
    (field.nativeType === undefined || field.nativeType === null)
    ? { ctor: 'CharField', typeArgs: ['max_length=191'] }
    : resolveDjangoField(field)
}

// The declaration of a scalar list: the array field its element type takes, around `inner`.
function arrayFieldOf(
  field: DMMF.Field,
  provider: string,
  enumTypes: ReadonlyMap<string, string>,
  inner: string,
  outerArgs: readonly string[],
) {
  if (isEnumArray(field, provider)) {
    const sqlType = enumTypes.get(field.type) ?? quotedIdentifier(field.type)
    const dbEnum = `db_enum=${toPythonString(sqlType)}`
    return `EnumArrayField(${[inner, dbEnum, ...outerArgs].join(', ')})`
  }
  const arrayClass = isPlainJson(field, provider) ? 'PlainJSONArrayField' : 'ArrayField'
  return `${arrayClass}(${[inner, ...outerArgs].join(', ')})`
}

function generateScalarField(
  model: DMMF.Model,
  field: DMMF.Field,
  isPk: boolean,
  names: Names,
  provider: string,
  enumTypes: ReadonlyMap<string, string>,
) {
  const columnName = fieldColumnName(field)
  const attrName = attrNameOf(names, model, field)

  const resolved = columnDjangoField(field, provider)

  const ctorResolved =
    isPk && isAutoincrement(field)
      ? { ctor: autoFieldCtor(field), typeArgs: columnTypeArgs(field, provider) }
      : {
          ctor: resolved.ctor,
          typeArgs: [...resolved.typeArgs, ...columnTypeArgs(field, provider)],
        }

  const defaultArgs = formatDefaultArgs(model, field, names, provider)

  // Django fills an unset value of a string-backed field with "" rather than
  // None, and an empty-string primary key still counts as set: save() would
  // UPDATE the row that already holds "" instead of inserting. A primary key
  // the model gives no default is pinned to None so an unassigned one fails
  // loudly on INSERT.
  const emptyStringPk =
    isPk &&
    defaultArgs.length === 0 &&
    ['TextField', 'CharField', 'BinaryField'].includes(ctorResolved.ctor)

  const outerArgs = [
    isPk ? 'primary_key=True' : null,
    // A Prisma scalar list is never optional (an empty array, not NULL).
    !field.isList && !field.isRequired ? 'null=True' : null,
    // A primary key is unique already; a @unique standing in for a missing @id
    // would only say it twice.
    field.isUnique && !isPk ? 'unique=True' : null,
    attrName !== columnName ? `db_column=${toPythonString(columnName)}` : null,
    ...defaultArgs,
    emptyStringPk ? 'default=None' : null,
  ].filter((a) => a !== null)

  const fieldClass = columnFieldClass(field, isPk, provider, ctorResolved.ctor)
  if (field.isList) {
    const inner = `${fieldClass}(${ctorResolved.typeArgs.join(', ')})`
    return `    ${attrName} = ${arrayFieldOf(field, provider, enumTypes, inner, outerArgs)}`
  }
  return `    ${attrName} = ${fieldClass}(${[...ctorResolved.typeArgs, ...outerArgs].join(', ')})`
}

const ON_DELETE: { [k: string]: string } = {
  Cascade: 'models.CASCADE',
  SetNull: 'models.SET_NULL',
  Restrict: 'models.RESTRICT',
  NoAction: 'models.DO_NOTHING',
  SetDefault: 'models.SET_DEFAULT',
}

function onDeleteFor(relationField: DMMF.Field, scalarField: DMMF.Field) {
  const action = ON_DELETE[relationField.relationOnDelete ?? '']
  if (action !== undefined) return action
  // Prisma's implicit referential actions: SetNull where the key can be null,
  // Restrict where it cannot. Prisma reads that from the key, not from the `?`
  // on the relation, which can be optional over a required column.
  return scalarField.isRequired ? 'models.RESTRICT' : 'models.SET_NULL'
}

// to_field names a Django field on the target, so it uses the attribute that
// model resolved for it. The target's primary key is what a ForeignKey
// points at without one.
function toFieldArg(relationField: DMMF.Field, allModels: readonly DMMF.Model[], names: Names) {
  const targetModel = allModels.find((m) => m.name === relationField.type)
  const referencedName = relationField.relationToFields?.[0]
  const referencedField = targetModel?.fields.find((f) => f.name === referencedName)
  const targetPk = targetModel !== undefined ? primaryKeyFields(targetModel) : []
  return referencedField !== undefined &&
    targetModel !== undefined &&
    !(targetPk.length === 1 && targetPk[0] === referencedName)
    ? `to_field=${toPythonString(attrNameOf(names, targetModel, referencedField))}`
    : null
}

function generateForeignKeyField(
  model: DMMF.Model,
  relationField: DMMF.Field,
  scalarField: DMMF.Field,
  allModels: readonly DMMF.Model[],
  names: Names,
  isPk: boolean,
  views: ReadonlySet<string>,
  provider: string,
) {
  const attrName = attrNameOf(names, model, relationField)
  const columnName = fieldColumnName(scalarField)
  const backField = backRelation(relationField, model, allModels)
  const ctor = backField !== undefined && !backField.isList ? 'OneToOneField' : 'ForeignKey'
  const target =
    relationField.type === model.name ? '"self"' : `"${makePascalCase(relationField.type)}"`
  // The reverse accessor is read as an attribute on the target, so it goes
  // through the same folding a field name does.
  const relatedName =
    backField !== undefined ? toPythonString(djangoAttrName(makeSnakeCase(backField.name))) : '"+"'

  const args = [
    target,
    // A view's relation is no foreign key the database holds: Django must neither refuse a delete
    // over it nor cascade one into the view.
    `on_delete=${views.has(model.name) ? 'models.DO_NOTHING' : onDeleteFor(relationField, scalarField)}`,
    `related_name=${relatedName}`,
    toFieldArg(relationField, allModels, names),
    isPk ? 'primary_key=True' : null,
    columnName !== `${attrName}_id` ? `db_column=${toPythonString(columnName)}` : null,
    // The column is nullable as its scalar field is: a relation can be optional
    // (`PublicTypebot?`) over a required key, which a CompositePrimaryKey then
    // takes (models.E042 refuses a null=True field there).
    !scalarField.isRequired ? 'null=True' : null,
    // Django indexes every ForeignKey by default (plus a text_pattern_ops
    // companion on a text column); Prisma indexes none of them. Whatever the
    // schema actually declares arrives through Meta.indexes instead, so leaving
    // this on would add one or two indexes the database does not have.
    ctor === 'ForeignKey' ? 'db_index=False' : null,
    // Prisma Migrate makes no foreign key to or from a view, and the database could not hold one.
    views.has(relationField.type) || views.has(model.name) ? 'db_constraint=False' : null,
    ...formatDefaultArgs(model, scalarField, names, provider),
  ].filter((a) => a !== null)

  return `    ${attrName} = models.${ctor}(${args.join(', ')})`
}

// A through model is a class Prisma never named, so its name can land on one a
// model or enum already owns. Python would redefine the class and Django would
// keep only the last one, dropping the other model with a warning, so the
// through class steps aside instead.
function uniqueClassName(preferred: string, taken: ReadonlySet<string>) {
  if (!taken.has(preferred)) return preferred
  const suffixed = `${preferred}Through`
  if (!taken.has(suffixed)) return suffixed
  const nth = Array.from({ length: taken.size + 1 }, (_, i) => `${suffixed}${i + 2}`).find(
    (candidate) => !taken.has(candidate),
  )
  return nth ?? suffixed
}

export function collectManyToManyTables(
  allModels: readonly DMMF.Model[],
  enums?: readonly DMMF.DatamodelEnum[],
) {
  const candidates = allModels.flatMap((model) =>
    model.fields.flatMap((field) => {
      if (field.kind !== 'object' || !field.isList) return []
      const otherSide = backRelation(field, model, allModels)
      if (otherSide?.isList !== true) return []

      const [leftName, rightName] =
        model.name < field.type ? [model.name, field.type] : [field.type, model.name]

      // Prisma names the implicit join table `_<relationName>` (default
      // relationName is the two model names alphabetically joined by "To").
      const relationName = field.relationName ?? `${leftName}To${rightName}`
      return [
        {
          relationName,
          tableName: `_${relationName}`,
          preferredClassName: makePascalCase(relationName),
          leftModel: leftName,
          rightModel: rightName,
        },
      ]
    }),
  )

  const taken = new Set([
    ...allModels.map((m) => makePascalCase(m.name)),
    ...(enums ?? []).map((e) => makePascalCase(e.name)),
  ])
  const seen = new Set<string>()
  return candidates.flatMap((candidate) => {
    if (seen.has(candidate.relationName)) return []
    seen.add(candidate.relationName)
    const className = uniqueClassName(candidate.preferredClassName, taken)
    taken.add(className)
    return [
      {
        relationName: candidate.relationName,
        tableName: candidate.tableName,
        className,
        leftModel: candidate.leftModel,
        rightModel: candidate.rightModel,
      },
    ]
  })
}

// The Prisma-managed join table has exactly two columns "A"/"B" (no surrogate
// id), which an implicit Django ManyToManyField cannot reproduce — hence an
// explicit through model with a composite primary key.
export function generateThroughModel(info: {
  tableName: string
  className: string
  leftModel: string
  rightModel: string
}) {
  // Prisma indexes the join table's second column only — the first is already
  // the leading column of the composite primary key — so Django's per-foreign-key
  // index is turned off on both and the one that exists is declared in Meta.
  return [
    `class ${info.className}(models.Model):`,
    '    pk = models.CompositePrimaryKey("a_id", "b_id")',
    `    a = models.ForeignKey("${makePascalCase(info.leftModel)}", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)`,
    `    b = models.ForeignKey("${makePascalCase(info.rightModel)}", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)`,
    '',
    '    class Meta:',
    `        db_table = ${toPythonString(info.tableName)}`,
    '        indexes = [',
    '            models.Index(fields=["b"]),',
    '        ]',
  ].join('\n')
}

function generateManyToManyField(
  model: DMMF.Model,
  field: DMMF.Field,
  allModels: readonly DMMF.Model[],
  m2mTables: readonly {
    relationName: string
    className: string
    leftModel: string
    rightModel: string
  }[],
  names: Names,
) {
  const backField = backRelation(field, model, allModels)
  const table = m2mTables.find((t) => t.relationName === field.relationName)
  if (table === undefined) return null
  const attrName = attrNameOf(names, model, field)
  const relatedName =
    backField !== undefined ? toPythonString(djangoAttrName(makeSnakeCase(backField.name))) : '"+"'
  const targetClass = makePascalCase(field.type)
  const args = [
    // A self-referential many-to-many names its own class rather than "self":
    // Django reads "self" as symmetrical, which drops related_name and makes
    // the relation undirected, while Prisma's is directed.
    `"${targetClass}"`,
    `through="${table.className}"`,
    // A self-referential through table holds two FKs to the same model, so
    // Django needs through_fields to tell the two ends apart.
    table.leftModel === table.rightModel ? 'through_fields=("a", "b")' : null,
    `related_name=${relatedName}`,
  ].filter((a) => a !== null)
  // django-stubs cannot infer the [To, Through] type parameters from the
  // string references, so the annotation is spelled out; the string form is
  // never evaluated at runtime.
  const annotation = `"models.ManyToManyField[${targetClass}, ${table.className}]"`
  return `    ${attrName}: ${annotation} = models.ManyToManyField(${args.join(', ')})`
}

// The declaring side of a many-to-many mirrors the join table's column order:
// the model whose name sorts first is column "A" and declares the
// ManyToManyField; the other side gets the reverse accessor via related_name.
function isDeclaringM2MSide(
  model: DMMF.Model,
  field: DMMF.Field,
  m2mTables: readonly { relationName: string; leftModel: string; rightModel: string }[],
) {
  const table = m2mTables.find((t) => t.relationName === field.relationName)
  if (table === undefined) return false
  if (table.leftModel !== model.name) return false
  if (table.leftModel !== table.rightModel) return true
  // Self-referential: only the first field of the pair declares.
  const first = model.fields.find(
    (f) => f.kind === 'object' && f.relationName === field.relationName,
  )
  return first?.name === field.name
}

const POSTGRES_INDEX_CLASS: { [k: string]: string } = {
  BTree: 'BTreeIndex',
  Hash: 'HashIndex',
  Gist: 'GistIndex',
  Gin: 'GinIndex',
  SpGist: 'SpGistIndex',
  Brin: 'BrinIndex',
}

function postgresIndexClass(algorithm: string | undefined) {
  return algorithm === undefined ? null : (POSTGRES_INDEX_CLASS[algorithm] ?? null)
}

// The operator class of each field of an index, as PostgreSQL names it, for Index.opclasses: null
// where every field is on its type's default class, or on a database other than PostgreSQL. Django
// takes one class per field, and wraps an OpClass expression over a plain column in parentheses,
// which PostgreSQL refuses, so an index with only some fields on a class is written as before.
function indexOpclasses(model: DMMF.Model, idx: DMMF.Index, provider: string) {
  if (provider !== 'postgresql') return null
  const nativeTypes = new Map(model.fields.map((field) => [field.name, field.nativeType?.[0]]))
  const classes = idx.fields.flatMap((f) =>
    f.operatorClass === undefined
      ? []
      : [operatorClassName(f.operatorClass, nativeTypes.get(f.name))],
  )
  return classes.length === idx.fields.length ? classes : null
}

// An index name Django accepts (models.E033, E034): at most 30 characters, starting with a letter.
// A longer one keeps its start and a digest of the whole, so two names sharing a prefix differ.
function djangoIndexName(name: string) {
  // Django counts code points, and refuses only a leading underscore or digit.
  if (codePoints(name).length <= 30 && !/^[_\d]/u.test(name)) return name
  // sha256, which a Node.js in FIPS mode still has (unlike MD5).
  const digest = createHash('sha256').update(name).digest('hex').slice(0, 8)
  return `${codePoints(name.replace(/^[_\d]+/u, '') || 'idx')
    .slice(0, 21)
    .join('')}_${digest}`
}

// The name of an operator-class index whose own Django refuses, or that is the name Django gives its
// own _like index (which is not taken again). Prisma's name for the index is preferred where Django
// takes it as it is, so the name is one the database may have; the name made is kept clear of every
// other index of the model, and taken.
function madeIndexName(
  dbName: string | null | undefined,
  ownName: string,
  likeNames: ReadonlyMap<string, string>,
  taken: Set<string>,
) {
  const base = dbName === null || dbName === undefined || likeNames.has(dbName) ? ownName : dbName
  const name = freeName(
    djangoIndexName(ownName) === ownName ? ownName : djangoIndexName(base),
    taken,
  )
  taken.add(name)
  return name
}

// A name no other index of the model has: `_2`, `_3`, ... in place of its end, within Django's limit.
function freeName(name: string, taken: ReadonlySet<string>, n = 2): string {
  if (!taken.has(name)) return name
  const suffix = `_${n}`
  const next = `${codePoints(name)
    .slice(0, 30 - suffix.length)
    .join('')}${suffix}`
  return taken.has(next) ? freeName(name, taken, n + 1) : next
}

function codePoints(text: string) {
  return text.match(/./gsu) ?? []
}

function singleColumnBelongsTo(model: DMMF.Model) {
  return model.fields.filter(
    (f) =>
      f.kind === 'object' && f.relationFromFields?.length === 1 && f.relationToFields !== undefined,
  )
}

// The name each @@unique was given, keyed by its fields; the first of two over
// the same fields wins.
function declaredUniqueNames(uniqueIndexes: readonly DMMF.Index[]) {
  const names = new Map<string, string | undefined>()
  for (const idx of uniqueIndexes) {
    const key = idx.fields.map((f) => f.name).join(',')
    if (!names.has(key)) names.set(key, idx.dbName)
  }
  return names
}

// The name Django's schema editor gives the `_like` index of a column
// (`_create_index_name`): past PostgreSQL's 63 characters, the table and the
// column are cut to 24 each. A Node.js in FIPS mode has no MD5 to name it with.
function likeIndexName(tableName: string, column: string) {
  const suffix = (() => {
    try {
      const digest = createHash('md5').update(`${tableName}${column}`).digest('hex')
      return `${digest.slice(0, 8)}_like`
    } catch {
      return null
    }
  })()
  if (suffix === null) return null
  const full = `${tableName}_${column}_${suffix}`
  // Python counts and cuts by code point.
  if ([...full.matchAll(/./gsu)].length <= 63) return full
  const [table, col] = [tableName, column].map((text) => text.match(/^.{0,24}/su)?.[0] ?? '')
  const short = `${table}_${col}_${suffix}`
  return /^[_\d]/u.test(short) ? `D${short.slice(0, -1)}` : short
}

// On PostgreSQL Django gives every unique varchar or text column a second index
// of its own, for LIKE, named `<table>_<column>_<digest>_like`. A schema pulled
// from tables Django created lists it as an @@index under that name, which
// `migrate` would then create a second time.
function likeIndexNames(
  model: DMMF.Model,
  allModels: readonly DMMF.Model[],
  indexes: readonly DMMF.Index[],
  provider: string,
) {
  const named = indexes.some(
    (idx) => idx.model === model.name && idx.dbName?.endsWith('_like') === true,
  )
  if (provider !== 'postgresql' || !named) return new Map<string, string>()
  const tableName = model.dbName ?? model.name
  const pkFields = primaryKeyFields(model)
  const singlePk = pkFields.length === 1 ? pkFields[0] : undefined
  const ownerByScalarName = new Map(
    singleColumnBelongsTo(model).map((f) => [f.relationFromFields?.[0], f]),
  )
  const modelsByName = new Map(allModels.map((m) => [m.name, m]))
  const isText = (column: DMMF.Field | undefined) =>
    column !== undefined &&
    !column.isList &&
    ['CharField', 'TextField'].includes(columnDjangoField(column, provider).ctor)
  return new Map(
    model.fields
      .filter((field) => {
        if (field.kind === 'object') return false
        const isPk = field.name === singlePk
        const owner = ownerByScalarName.get(field.name)
        if (owner === undefined) return (isPk || field.isUnique) && isText(field)
        // A relation's column is of the type of the key it references.
        const back = backRelation(owner, model, allModels)
        const target = modelsByName.get(owner.type)
        const referenced = target?.fields.find((f) => f.name === owner.relationToFields?.[0])
        return (isPk || (back !== undefined && !back.isList)) && isText(referenced)
      })
      .flatMap((field): [string, string][] => {
        const name = likeIndexName(tableName, fieldColumnName(field))
        return name === null ? [] : [[name, field.name]]
      }),
  )
}

// The @@index entries Meta.indexes declares. One that lists an @ignore field is
// left out, and so is the index Django creates by itself.
function writtenIndexes(
  model: DMMF.Model,
  indexes: readonly DMMF.Index[],
  likeNames: ReadonlyMap<string, string>,
) {
  return indexes.filter(
    (idx) =>
      idx.model === model.name &&
      (idx.type === 'normal' || idx.type === 'fulltext') &&
      coversWrittenFields(
        model,
        idx.fields.map((f) => f.name),
      ) &&
      !(idx.fields.length === 1 && idx.fields[0]?.name === likeNames.get(idx.dbName ?? '')),
  )
}

/** A partial index (the `partialIndexes` preview feature) and its condition as SQL. */
export type PartialIndex = { readonly index: DMMF.Index; readonly where: string }

// A partial index is left out of Meta: Django's `condition=` takes a Q, which SQL does not turn
// into. It is named, by the name Prisma Migrate gives it, with its condition, so that a migration
// can create it.
function partialIndexComment(
  index: DMMF.Index,
  where: string,
  tableName: string,
  columnRef: (prismaFieldName: string) => string,
  provider: string,
) {
  const columns = index.fields.map((f) => columnRef(f.name))
  const suffix = index.type === 'unique' ? 'key' : 'idx'
  const name = index.dbName ?? constraintName(tableName, columns, suffix, provider)
  const kind = index.type === 'unique' ? 'unique index' : 'index'
  const on = columns.map((c) => quotedIdentifier(c)).join(', ')
  // A comment is one line: a raw condition that spans lines is read as one.
  const condition = where
    .split(/\r\n|\r|\n/u)
    .map((line) => line.trim())
    .join(' ')
  return [
    `        # The partial ${kind} ${quotedIdentifier(name)} on (${on}) WHERE ${condition} is left out:`,
    "        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).",
  ]
}

function generateMetaLines(
  model: DMMF.Model,
  allModels: readonly DMMF.Model[],
  indexes: readonly DMMF.Index[],
  names: Names,
  views: ReadonlySet<string>,
  provider: string,
  partials: readonly PartialIndex[],
) {
  const tableName = model.dbName ?? model.name

  // Meta constraints/indexes name Django *fields*: a column held by a
  // ForeignKey is reached through the relation attribute, not the raw column,
  // and both answer to the same resolved attribute.
  const fieldRef = (prismaFieldName: string) =>
    names.attr.get(nameKey(model.name, prismaFieldName)) ?? makeSnakeCase(prismaFieldName)
  const columnRef = (prismaFieldName: string) => {
    const fieldObj = model.fields.find((f) => f.name === prismaFieldName)
    return fieldObj !== undefined ? fieldColumnName(fieldObj) : prismaFieldName
  }

  // A @@unique carries its own name only when it was given one with map:;
  // otherwise the database name Prisma derives is reproduced.
  const declaredNames = declaredUniqueNames(
    indexes.filter(
      (idx) => idx.model === model.name && idx.type === 'unique' && !idx.isDefinedOnField,
    ),
  )
  const constraints = model.uniqueFields
    .filter((fields) => coversWrittenFields(model, fields))
    .map((fields) => {
      const fieldNames = fields.map((f) => toPythonString(fieldRef(f))).join(', ')
      const declared = declaredNames.get(fields.join(','))
      const name = declared ?? `${tableName}_${fields.map((f) => columnRef(f)).join('_')}_key`
      return `models.UniqueConstraint(fields=[${fieldNames}], name=${toPythonString(name)})`
    })

  const likeNames = likeIndexNames(model, allModels, indexes, provider)
  // An index with only some fields on an operator class cannot be declared (indexOpclasses), and
  // declared without the classes it may not even be created (an inet column has no default class
  // for GiST): it is left out, and named in a comment.
  const isMixed = (idx: DMMF.Index) =>
    provider === 'postgresql' &&
    idx.fields.some((f) => f.operatorClass !== undefined) &&
    indexOpclasses(model, idx, provider) === null
  const declaredIndexes = writtenIndexes(model, indexes, likeNames).filter((idx) => !isMixed(idx))
  // The names the indexes keep as they are, which a name made for an operator-class index must not
  // take again.
  const takenNames = new Set(
    declaredIndexes.flatMap((idx) =>
      idx.dbName !== undefined &&
      idx.dbName.length <= 30 &&
      /^[a-zA-Z]/u.test(idx.dbName) &&
      !likeNames.has(idx.dbName)
        ? [idx.dbName]
        : [],
    ),
  )
  const indexEntries = declaredIndexes.map((idx) => {
    // Prisma records a descending index column as a sort order; Django spells
    // the same thing as a "-" prefix on the field name.
    const fieldNames = idx.fields
      .map((f) => {
        const ref = fieldRef(f.name)
        return toPythonString(f.sortOrder === 'desc' ? `-${ref}` : ref)
      })
      .join(', ')
    // An explicit @@index(map:) name is carried over only when Django accepts
    // it verbatim: over 30 characters trips models.E034, and a leading
    // underscore or digit trips models.E033. Truncating instead would name
    // neither the database's index nor Django's, and two long names sharing a
    // prefix would collide into models.E029 — an unnamed index lets Django
    // derive a valid, unique one.
    const carriesName =
      idx.dbName !== undefined &&
      idx.dbName.length <= 30 &&
      /^[a-zA-Z]/u.test(idx.dbName) &&
      // An index over other columns that took the name of Django's own.
      !likeNames.has(idx.dbName)
    const name = carriesName ? `, name=${toPythonString(idx.dbName)}` : ''
    // An explicit index method has its own class in django.contrib.postgres;
    // an unrecognised one falls back to the plain btree Index rather than
    // naming a class that does not exist.
    const ctor = postgresIndexClass(idx.algorithm) ?? 'models.Index'
    const opclasses = indexOpclasses(model, idx, provider)
    if (opclasses === null) return `${ctor}(fields=[${fieldNames}]${name})`
    // An operator class (`ops:`, e.g. the varchar_pattern_ops twin Django makes for LIKE) needs a
    // name, so one Django refuses is made into one it takes.
    const opName = toPythonString(
      carriesName && idx.dbName
        ? idx.dbName
        : madeIndexName(
            idx.dbName,
            constraintName(
              tableName,
              idx.fields.map((f) => columnRef(f.name)),
              'idx',
              provider,
            ),
            likeNames,
            takenNames,
          ),
    )
    const list = opclasses.map((o) => toPythonString(o)).join(', ')
    return `${ctor}(fields=[${fieldNames}], name=${opName}, opclasses=[${list}])`
  })

  const operatorClassComments = writtenIndexes(model, indexes, likeNames)
    .filter((idx) => isMixed(idx))
    .flatMap((idx) => {
      const name =
        idx.dbName ??
        constraintName(
          tableName,
          idx.fields.map((f) => columnRef(f.name)),
          'idx',
          provider,
        )
      const on = idx.fields.map((f) => quotedIdentifier(columnRef(f.name))).join(', ')
      return [
        `        # The index ${quotedIdentifier(name)} on (${on}) is left out: only some of its fields have an operator class,`,
        '        # and Index.opclasses takes one per field, so it is left to a migration (e.g. RunSQL).',
      ]
    })

  const partialComments = (unique: boolean) =>
    partials
      .filter((p) => p.index.model === model.name && (p.index.type === 'unique') === unique)
      .flatMap((p) => partialIndexComment(p.index, p.where, tableName, columnRef, provider))

  return [
    '',
    '    class Meta:',
    `        db_table = ${toPythonString(tableName)}`,
    // A Prisma `view` is a database view whose SQL is written by hand: `migrate` leaves it alone.
    ...(views.has(model.name) ? ['        managed = False'] : []),
    ...(constraints.length > 0
      ? ['        constraints = [', ...constraints.map((c) => `            ${c},`), '        ]']
      : []),
    ...partialComments(true),
    // Two @@index over the same columns differ only in map:, which an index too
    // long for Django leaves out: Django would derive one name for both
    // (models.E029), so the index is written once.
    ...(indexEntries.length > 0
      ? [
          '        indexes = [',
          ...[...new Set(indexEntries)].map((i) => `            ${i},`),
          '        ]',
        ]
      : []),
    ...operatorClassComments,
    ...partialComments(false),
  ]
}

// A one-column key is the field's own primary_key=True: Django refuses a
// CompositePrimaryKey of fewer than two fields.
function compositePkLine(model: DMMF.Model, names: Names) {
  const pkFields = primaryKeyFields(model)
  if (pkFields.length < 2) return null
  const foreignKeys = new Set(singleColumnBelongsTo(model).map((f) => f.relationFromFields?.[0]))
  const attnames = pkFields.map((prismaFieldName) => {
    const attr = names.attr.get(nameKey(model.name, prismaFieldName)) ?? prismaFieldName
    // CompositePrimaryKey takes attnames: a ForeignKey contributes
    // `<attr>_id`, a scalar contributes its own attribute name.
    const isForeignKey = foreignKeys.has(prismaFieldName)
    return toPythonString(isForeignKey ? `${attr}_id` : attr)
  })
  return `    pk = models.CompositePrimaryKey(${attnames.join(', ')})`
}

// Two enum names can differ only in a way PascalCase erases (`UserRole` and
// `user_role`), and every field that names one would then reference the wrong
// class; the schema is reported rather than one of them silently dropped. A
// Python identifier that collides is stepped aside instead, because that one
// is losslessly renameable.
/**
 * What keeps Django's migrate from making the tables: on MySQL, an autoincrement column has to be a
 * key when the table is created, and Django creates a plain @@index only after it, so a non-key
 * autoincrement column covered by nothing more than an @@index cannot be made.
 *
 * @param models - The models of the datamodel.
 * @param provider - The datasource's provider.
 * @returns One message per such column.
 */
export function djangoProblems(models: readonly DMMF.Model[], provider: string | undefined) {
  if (provider !== 'mysql') return []
  return models.flatMap((model) => {
    const keyed = new Set([
      ...model.fields.filter((f) => f.isUnique || f.isId).map((f) => f.name),
      ...model.uniqueFields.map((fields) => fields[0]),
      ...(model.primaryKey === null ? [] : [model.primaryKey.fields[0]]),
    ])
    return autoIncrementColumns(model, provider)
      .filter((f) => !keyed.has(f.name))
      .map(
        (f) =>
          `model ${model.name}: ${f.name} is autoincrement and only @@index-ed, which MySQL refuses when Django creates the table before the index; make it @unique or lead a @@unique with it`,
      )
  })
}

export function findNameConflicts(enums?: readonly DMMF.DatamodelEnum[]) {
  // Two enums can only differ in a way PascalCase erases, and every field that
  // names one would then reference the wrong class.
  const byEnumClass = new Map<string, string[]>()
  for (const enumDef of enums ?? []) {
    const className = makePascalCase(enumDef.name)
    byEnumClass.set(className, [...(byEnumClass.get(className) ?? []), enumDef.name])
  }
  const enumConflicts = [...byEnumClass]
    .filter(([, owners]) => owners.length > 1)
    .map(
      ([className, owners]) =>
        `enums ${owners.join(' and ')} both produce the Python class ${className}. Rename one of them.`,
    )

  return enumConflicts
}

// An @@index or @@unique that lists an @ignore field is left out: the field is
// not in the DMMF model, so there is no attribute for the entry to name.
function coversWrittenFields(model: DMMF.Model, fieldNames: readonly string[]) {
  const written = new Set(model.fields.map((f) => f.name))
  return fieldNames.every((name) => written.has(name))
}

/** A class's docstring, with the blank line that parts it from the body. */
function classDocstring(prose: string | undefined) {
  const lines = pythonDocstringLines(prose, '    ')
  return lines.length > 0 ? [...lines, ''] : []
}

export function generateModelBody(
  model: DMMF.Model,
  allModels: readonly DMMF.Model[],
  indexes: readonly DMMF.Index[],
  m2mTables: readonly {
    relationName: string
    tableName: string
    className: string
    leftModel: string
    rightModel: string
  }[],
  names: Names,
  provider: string,
  enumTypes: ReadonlyMap<string, string> = new Map(),
  views: ReadonlySet<string> = new Set(),
  partials: readonly PartialIndex[] = [],
) {
  const pkFields = primaryKeyFields(model)
  if (pkFields.length === 0) return null
  const compositePk = compositePkLine(model, names)
  const singlePk = pkFields.length === 1 ? pkFields[0] : undefined

  const belongsTo = singleColumnBelongsTo(model)
  const fkByScalarName = new Map(belongsTo.map((f) => [f.relationFromFields?.[0], f]))

  // The composite-PK line owns the FK columns it names; a field emitted as a
  // ForeignKey stays where its scalar column sits so the DDL column order is
  // preserved.
  const fieldLines = model.fields.flatMap((field) => {
    if (field.kind === 'object') {
      if (field.isList && isDeclaringM2MSide(model, field, m2mTables)) {
        const line = generateManyToManyField(model, field, allModels, m2mTables, names)
        return line === null
          ? []
          : [line, ...pythonDocstringLines(stripAnnotations(field.documentation), '    ')]
      }
      return []
    }
    const isPk = field.name === singlePk
    const owner = fkByScalarName.get(field.name)
    if (owner !== undefined) {
      return [
        generateForeignKeyField(model, owner, field, allModels, names, isPk, views, provider),
        ...pythonDocstringLines(
          stripAnnotations(field.documentation) ?? stripAnnotations(owner.documentation),
          '    ',
        ),
      ]
    }
    return [
      generateScalarField(model, field, isPk, names, provider, enumTypes),
      ...pythonDocstringLines(stripAnnotations(field.documentation), '    '),
    ]
  })

  return [
    `class ${makePascalCase(model.name)}(models.Model):`,
    ...classDocstring(stripAnnotations(model.documentation)),
    ...(compositePk === null ? [] : [compositePk]),
    ...fieldLines,
    ...(model.fields.some((f) => f.isUpdatedAt === true)
      ? ['    objects = AutoNowQuerySet.as_manager()']
      : []),
    ...generateMetaLines(model, allModels, indexes, names, views, provider, partials),
  ].join('\n')
}

// The database stores the @map-ped value; TextChoices derives the
// human-readable label from the member name.
export function generateEnumClass(enumDef: DMMF.DatamodelEnum) {
  return [
    `class ${makePascalCase(enumDef.name)}(models.TextChoices):`,
    ...classDocstring(stripAnnotations(enumDef.documentation)),
    ...enumDef.values.map(
      (v) => `    ${enumMemberName(v.name)} = ${toPythonString(v.dbName ?? v.name)}`,
    ),
  ].join('\n')
}

// The django.contrib.postgres index classes the written indexes are declared with.
function indexClassesOf(
  models: readonly DMMF.Model[],
  allModels: readonly DMMF.Model[],
  indexes: readonly DMMF.Index[],
  provider: string,
) {
  return models
    .flatMap((model) =>
      writtenIndexes(model, indexes, likeIndexNames(model, allModels, indexes, provider)),
    )
    .map((idx) => postgresIndexClass(idx.algorithm))
    .filter((ctor) => ctor !== null)
}

function needsDecimalImport(scalarFields: readonly DMMF.Field[]) {
  return scalarFields.some(
    (f) =>
      f.type === 'Decimal' &&
      (typeof f.default === 'number' ||
        typeof f.default === 'string' ||
        (Array.isArray(f.default) && f.default.length > 0)),
  )
}

function needsAnyImport(scalarFields: readonly DMMF.Field[]) {
  return scalarFields.some((f) => {
    if (f.type !== 'Json') return false
    // A Json list default is annotated list[Any] from the element type.
    if (f.isList) return Array.isArray(f.default) && f.default.length > 0
    if (typeof f.default !== 'string') return false
    const parsed: unknown = JSON.parse(f.default)
    if (typeof parsed !== 'object' || parsed === null) return false
    return Array.isArray(parsed) ? parsed.length > 0 : Object.keys(parsed).length > 0
  })
}

type ImportNeeds = {
  readonly uuid: boolean
  readonly uuid6: boolean
  readonly ulid: boolean
  readonly cuid: boolean
  readonly cuid2: boolean
  readonly nanoid: boolean
  readonly partial: boolean
  readonly array: boolean
  readonly rawSql: boolean
  readonly utcField: boolean
  readonly enumArray: boolean
  readonly plainJson: boolean
  readonly columnTypes: boolean
  readonly autoIncrement: boolean
  readonly validators: boolean
  readonly databaseWrapper: boolean
  readonly autoNow: boolean
  readonly decimal: boolean
  readonly any: boolean
  readonly fromDatetime: readonly string[]
  readonly nowHelpers: boolean
  readonly nowDatetime: boolean
  readonly indexClasses: readonly string[]
}

function stdlibImports(needs: ImportNeeds) {
  const fromTyping = [
    // Every field class that takes a connection is annotated with Any as well.
    needs.any || needs.autoNow || needs.databaseWrapper ? 'Any' : null,
    needs.autoNow ? 'TypeVar' : null,
  ].filter((name) => name !== null)
  return [
    needs.plainJson ? 'import json' : null,
    needs.uuid ? 'import uuid' : null,
    needs.fromDatetime.length > 0 ? `from datetime import ${needs.fromDatetime.join(', ')}` : null,
    needs.utcField || needs.nowHelpers ? 'from datetime import timezone as dt_timezone' : null,
    needs.decimal ? 'from decimal import Decimal' : null,
    needs.partial ? 'from functools import partial' : null,
    fromTyping.length > 0 ? `from typing import ${fromTyping.join(', ')}` : null,
  ].filter((l) => l !== null)
}

// The imports from django.conf, django.contrib and django.core, in the order isort sorts them.
function djangoImports(needs: ImportNeeds) {
  return [
    needs.utcField ? 'from django.conf import settings' : null,
    needs.array ? 'from django.contrib.postgres.fields import ArrayField' : null,
    needs.indexClasses.length > 0
      ? `from django.contrib.postgres.indexes import ${needs.indexClasses.join(', ')}`
      : null,
    needs.plainJson ? 'from django.core.exceptions import FieldError' : null,
    needs.validators
      ? 'from django.core.validators import MaxValueValidator, MinValueValidator'
      : null,
    'from django.db import models',
  ].filter((l) => l !== null)
}

function expressionsImport(needs: ImportNeeds) {
  const names = [needs.autoIncrement ? 'DatabaseDefault' : null, needs.rawSql ? 'RawSQL' : null]
  const imported = names.filter((name) => name !== null)
  return imported.length > 0
    ? `from django.db.models.expressions import ${imported.join(', ')}`
    : null
}

function thirdPartyImports(needs: ImportNeeds) {
  return [
    // cuid ships no types, nor does typeshed have any; nanoid's are typeshed's types-nanoid.
    // unused-ignore: a project with ignore_missing_imports has nothing for it to silence.
    needs.cuid ? 'import cuid  # type: ignore[import-untyped, unused-ignore]' : null,
    needs.cuid2 ? 'import cuid2' : null,
    needs.nanoid ? 'import nanoid' : null,
    needs.uuid6 ? 'import uuid6' : null,
    ...djangoImports(needs),
    needs.databaseWrapper ? 'from django.db.backends.base.base import BaseDatabaseWrapper' : null,
    // Under a name of its own: the module holds a class for each model, and one may be named Cast.
    needs.plainJson ? 'from django.db.models import functions as db_functions' : null,
    expressionsImport(needs),
    needs.utcField || needs.autoNow || needs.nowDatetime
      ? 'from django.utils import timezone'
      : null,
    needs.ulid ? 'from ulid import ULID' : null,
  ].filter((l) => l !== null)
}

export function collectGlobalImports(
  models: readonly DMMF.Model[],
  indexes: readonly DMMF.Index[],
  provider: string,
  allModels: readonly DMMF.Model[] = models,
) {
  const scalarFields = models.flatMap((m) => m.fields.filter((f) => f.kind !== 'object'))
  const needsUtcField = scalarFields.some((f) => holdsUtc(f, provider))
  const columnFields = ownColumnFields(models)
  const autoIncrement = autoIncrementBases(models, provider).length > 0
  const columnTypes =
    nativeClassesOf(columnFields, provider).size > 0 ||
    columnFields.some((f) => isMoney(f, provider) || isBitBoolean(f, provider)) ||
    unsignedKeyBases(models, provider).length > 0 ||
    nativeAutoKeys(models, provider)
  const literalKinds = scalarFields
    .filter(
      (f) =>
        f.type === 'DateTime' &&
        (typeof f.default === 'string' ||
          (Array.isArray(f.default) && f.default.some((v) => typeof v === 'string'))),
    )
    .map((f) => dateTimeKind(f))
  const nowKinds = scalarFields
    .filter((f) => isNowDefault(f) || f.isUpdatedAt === true)
    .map((f) => dateTimeKind(f))
  // utc_today() and utc_time() read the clock through datetime, as
  // UtcDateTimeField checks a value against it and now_milliseconds() returns one.
  const nowHelperKinds = nowKinds.filter((kind) => kind !== 'datetime')
  const kinds = new Set([
    ...literalKinds,
    ...nowKinds,
    ...(needsUtcField || nowHelperKinds.length > 0 ? ['datetime'] : []),
  ])
  const needs: ImportNeeds = {
    uuid: scalarFields.some((f) => uuidDefaultVersion(f) === 4),
    uuid6: scalarFields.some((f) => uuidDefaultVersion(f) === 7),
    ulid: scalarFields.some((f) => isUlidDefault(f)),
    cuid: scalarFields.some((f) => cuidDefaultVersion(f) === 1),
    cuid2: scalarFields.some((f) => cuidDefaultVersion(f) === 2),
    nanoid: scalarFields.some((f) => nanoidDefault(f) !== null),
    partial: scalarFields.some((f) => (nanoidDefault(f)?.length ?? null) !== null),
    array: scalarFields.some((f) => f.isList),
    rawSql: scalarFields.some(
      (f) => dbGeneratedExpr(f) !== null || nowDbDefault(f, provider) !== null,
    ),
    utcField: needsUtcField,
    enumArray: scalarFields.some((f) => isEnumArray(f, provider)),
    plainJson: scalarFields.some((f) => isPlainJson(f, provider)),
    columnTypes,
    autoIncrement,
    validators: columnFields.some((f) =>
      columnTypeArgs(f, provider).some((arg) => arg.startsWith('validators=')),
    ),
    // The field classes that take a connection: UtcDateTimeField, EnumArrayField, PlainJSONField,
    // MoneyField and the Native ones.
    databaseWrapper:
      needsUtcField ||
      columnTypes ||
      autoIncrement ||
      scalarFields.some((f) => isEnumArray(f, provider) || isPlainJson(f, provider)),
    autoNow: scalarFields.some((f) => f.isUpdatedAt === true),
    // MoneyField reads a value as a Decimal.
    decimal: needsDecimalImport(scalarFields) || columnFields.some((f) => isMoney(f, provider)),
    any: needsAnyImport(scalarFields),
    fromDatetime: ['date', 'datetime', 'time'].filter((kind) => kinds.has(kind)),
    nowHelpers: nowHelperKinds.length > 0,
    nowDatetime: nowKinds.includes('datetime'),
    indexClasses: [...new Set(indexClassesOf(models, allModels, indexes, provider))].toSorted(),
  }
  const stdlib = stdlibImports(needs)
  const thirdParty = thirdPartyImports(needs)
  return stdlib.length > 0 ? [...stdlib, '', ...thirdParty] : thirdParty
}
