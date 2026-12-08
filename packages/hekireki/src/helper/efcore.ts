import type { DMMF } from '@prisma/generator-helper'

import { stripAnnotations } from '../annotation/index.js'
import { exprRef, typeRef } from '../literal/placeholder.js'
import { indexPrefix } from '../naming/case.js'
import { pluralize } from '../naming/humanizer.js'
import { allocate, pascalCase } from '../naming/index.js'
import {
  backRelation,
  columnName,
  isFunctionDefault,
  isListDefault,
  lengthArg,
  manyToManyRelations,
  scalarFields,
  tableName,
} from '../prisma/model.js'
import type { ManyToMany } from '../prisma/model.js'
import { partialIndexWhere } from '../prisma/partial-index.js'
import {
  entityKey,
  fieldNames,
  INDEX_METHODS,
  indexName,
  isSameFieldSet,
  modelIndexes,
  operatorClassName,
  parseDateTimeDefault,
  prismaConstraintName,
  shift,
  sqlArray,
  sqlString,
  sqlTimestamp,
} from '../prisma/postgres.js'
import type { IndexInfo } from '../prisma/postgres.js'
import { prismaBlocks, relationMaps, viewNames } from '../prisma/schema-text.js'

// Generated C# names a framework type through a placeholder, `\0T|System.DateTime\0` in a type
// position or `\0E|...\0` in an expression. Only once a whole file is assembled is it known which
// simple names that file's own types and members take, so the placeholders are resolved last: to
// the simple name plus a `using`, or to a `global::` name where the simple one would bind to a
// model, an enum or a member instead. NUL never survives into emitted text otherwise — string
// literals escape it — so a placeholder cannot collide with user data.

const CS = {
  BigInteger: 'System.Numerics.BigInteger',
  BitArray: 'System.Collections.BitArray',
  BufferRequirements: 'Npgsql.Internal.BufferRequirements',
  CancellationToken: 'System.Threading.CancellationToken',
  Convert: 'System.Convert',
  CultureInfo: 'System.Globalization.CultureInfo',
  Cuid: 'Visus.Cuid.Cuid',
  Cuid2: 'Visus.Cuid.Cuid2',
  DataFormat: 'Npgsql.Internal.DataFormat',
  DataTypeName: 'Npgsql.Internal.Postgres.DataTypeName',
  DateOnly: 'System.DateOnly',
  DateTime: 'System.DateTime',
  DateTimeKind: 'System.DateTimeKind',
  DateTimeOffset: 'System.DateTimeOffset',
  DateTimeStyles: 'System.Globalization.DateTimeStyles',
  DbContext: 'Microsoft.EntityFrameworkCore.DbContext',
  DbContextOptions: 'Microsoft.EntityFrameworkCore.DbContextOptions',
  DbSet: 'Microsoft.EntityFrameworkCore.DbSet',
  DeleteBehavior: 'Microsoft.EntityFrameworkCore.DeleteBehavior',
  Dictionary: 'System.Collections.Generic.Dictionary',
  Enum: 'System.Enum',
  EntityEntry: 'Microsoft.EntityFrameworkCore.ChangeTracking.EntityEntry',
  EntityState: 'Microsoft.EntityFrameworkCore.EntityState',
  ForeignKeyIndexConvention:
    'Microsoft.EntityFrameworkCore.Metadata.Conventions.ForeignKeyIndexConvention',
  Guid: 'System.Guid',
  HashCode: 'System.HashCode',
  ICollection: 'System.Collections.Generic.ICollection',
  IPgTypeInfoResolver: 'Npgsql.Internal.IPgTypeInfoResolver',
  IRelationalDbContextOptionsBuilderInfrastructure:
    'Microsoft.EntityFrameworkCore.Infrastructure.IRelationalDbContextOptionsBuilderInfrastructure',
  InvalidCastException: 'System.InvalidCastException',
  List: 'System.Collections.Generic.List',
  Math: 'System.Math',
  ModelBuilder: 'Microsoft.EntityFrameworkCore.ModelBuilder',
  ModelConfigurationBuilder: 'Microsoft.EntityFrameworkCore.ModelConfigurationBuilder',
  NpgsqlDataSourceBuilder: 'Npgsql.NpgsqlDataSourceBuilder',
  NpgsqlDbContextOptionsBuilder:
    'Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure.NpgsqlDbContextOptionsBuilder',
  NpgsqlInet: 'NpgsqlTypes.NpgsqlInet',
  NpgsqlValueGenerationStrategy:
    'Npgsql.EntityFrameworkCore.PostgreSQL.Metadata.NpgsqlValueGenerationStrategy',
  OverflowException: 'System.OverflowException',
  PgBufferedConverter: 'Npgsql.Internal.PgBufferedConverter',
  PgName: 'NpgsqlTypes.PgName',
  PgReader: 'Npgsql.Internal.PgReader',
  PgSerializerOptions: 'Npgsql.Internal.PgSerializerOptions',
  PgTypeInfo: 'Npgsql.Internal.PgTypeInfo',
  PgTypeInfoResolverFactory: 'Npgsql.Internal.PgTypeInfoResolverFactory',
  PgWriter: 'Npgsql.Internal.PgWriter',
  RandomNumberGenerator: 'System.Security.Cryptography.RandomNumberGenerator',
  RelationalOptionsExtension:
    'Microsoft.EntityFrameworkCore.Infrastructure.RelationalOptionsExtension',
  Size: 'Npgsql.Internal.Size',
  SizeContext: 'Npgsql.Internal.SizeContext',
  Span: 'System.Span',
  Task: 'System.Threading.Tasks.Task',
  TimeOnly: 'System.TimeOnly',
  TimeSpan: 'System.TimeSpan',
  Type: 'System.Type',
  TypeInfoMappingCollection: 'Npgsql.Internal.TypeInfoMappingCollection',
  Ulid: 'System.Ulid',
  ValueComparer: 'Microsoft.EntityFrameworkCore.ChangeTracking.ValueComparer',
  ValueConverter: 'Microsoft.EntityFrameworkCore.Storage.ValueConversion.ValueConverter',
  ValueGenerator: 'Microsoft.EntityFrameworkCore.ValueGeneration.ValueGenerator',
} as const

const CSHARP_KEYWORDS = new Set([
  'abstract',
  'as',
  'base',
  'bool',
  'break',
  'byte',
  'case',
  'catch',
  'char',
  'checked',
  'class',
  'const',
  'continue',
  'decimal',
  'default',
  'delegate',
  'do',
  'double',
  'else',
  'enum',
  'event',
  'explicit',
  'extern',
  'false',
  'finally',
  'fixed',
  'float',
  'for',
  'foreach',
  'goto',
  'if',
  'implicit',
  'in',
  'int',
  'interface',
  'internal',
  'is',
  'lock',
  'long',
  'namespace',
  'new',
  'null',
  'object',
  'operator',
  'out',
  'override',
  'params',
  'private',
  'protected',
  'public',
  'readonly',
  'ref',
  'return',
  'sbyte',
  'sealed',
  'short',
  'sizeof',
  'stackalloc',
  'static',
  'string',
  'struct',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'uint',
  'ulong',
  'unchecked',
  'unsafe',
  'ushort',
  'using',
  'virtual',
  'void',
  'volatile',
  'while',
])

/**
 * Checks a name written in the generator block — one segment of a namespace, or a class name.
 *
 * @param name - The name as written.
 * @returns Whether it is an ASCII C# identifier that is not a keyword.
 */
export function isCSharpIdentifier(name: string) {
  return /^[A-Z_a-z]\w*$/u.test(name) && !CSHARP_KEYWORDS.has(name)
}

/**
 * Checks a class name written in the generator block: an identifier C# accepts as the name of a
 * type without a warning — it warns on one in lower-case letters only (CS8981), which also covers
 * the contextual keywords it forbids as type names (`record`, `file`, `required`, `scoped`).
 *
 * @param name - The name as written.
 * @returns Whether it can name the DbContext.
 */
export function isCSharpTypeName(name: string) {
  return isCSharpIdentifier(name) && !/^[a-z]+$/u.test(name)
}

// The UTF-16 code units of a string; a surrogate pair passes through as its two halves.
function codeUnits(value: string) {
  return Array.from({ length: value.length }, (_, index) => value.charAt(index))
}

function csharpString(value: string) {
  const escaped = codeUnits(value)
    .map((char) => {
      const code = char.codePointAt(0) ?? 0
      if (char === '\\') return '\\\\'
      if (char === '"') return '\\"'
      if (char === '\n') return '\\n'
      if (char === '\r') return '\\r'
      if (char === '\t') return '\\t'
      if (char === '\0') return '\\0'
      // C0 and C1 controls and the Unicode line terminators cannot stand raw in a string literal.
      if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x20_28 || code === 0x20_29) {
        return `\\u${code.toString(16).toUpperCase().padStart(4, '0')}`
      }
      return char
    })
    .join('')
  return `"${escaped}"`
}

/** An index, with the condition of a partial one (`where`, as SQL in parentheses). */
type EfIndex = IndexInfo & { readonly where?: string }

// A partial unique index holds only some rows unique, so it keys nothing: not the entity, and not
// the principal end of a relation.
function keyIndexes(indexes: readonly EfIndex[]) {
  return indexes.filter((index) => index.where === undefined)
}

function partialIndex(index: IndexInfo, where: string): EfIndex {
  return {
    type: index.type,
    fields: index.fields,
    ...(index.dbName === undefined ? {} : { dbName: index.dbName }),
    ...(index.algorithm === undefined ? {} : { algorithm: index.algorithm }),
    where,
  }
}

type ForeignKey = {
  readonly dependent: DMMF.Model
  readonly navigation: DMMF.Field
  readonly principal: DMMF.Model
  readonly inverse: DMMF.Field | undefined
  /** FK columns paired with the columns they reference, in the order of the referenced key. */
  readonly pairs: readonly { readonly from: string; readonly to: string }[]
  /** The unique criterion the FK references, when that is not the principal's key. */
  readonly alternateKey: IndexInfo | null
}

function foreignKeys(
  models: readonly DMMF.Model[],
  indexesOf: (model: DMMF.Model) => readonly EfIndex[],
) {
  const modelByName = new Map(models.map((m) => [m.name, m]))
  return models.flatMap((dependent) =>
    dependent.fields
      .filter((f) => f.kind === 'object' && (f.relationFromFields ?? []).length > 0)
      .flatMap((navigation): ForeignKey[] => {
        const principal = modelByName.get(navigation.type)
        if (principal === undefined) return []
        const from = navigation.relationFromFields ?? []
        const to = navigation.relationToFields ?? []
        const sourceOf = new Map(to.map((target, index) => [target, from[index]]))
        const principalIndexes = keyIndexes(indexesOf(principal))
        const referenced = principalIndexes.find(
          (index) =>
            (index.type === 'id' || index.type === 'unique') &&
            isSameFieldSet(fieldNames(index), to),
        )
        // EF Core matches a foreign key to a key by position, so the pairs follow the order of the
        // key they reference rather than the order `references` lists them in.
        const pairs = (referenced === undefined ? to : fieldNames(referenced)).flatMap((target) => {
          const source = sourceOf.get(target)
          return source === undefined ? [] : [{ from: source, to: target }]
        })
        const isKey =
          referenced !== undefined && referenced === entityKey(principal, principalIndexes)
        return [
          {
            dependent,
            navigation,
            principal,
            inverse: backRelation(navigation, dependent, models),
            pairs,
            alternateKey: isKey
              ? null
              : (referenced ?? { type: 'unique', fields: to.map((name) => ({ name })) }),
          },
        ]
      }),
  )
}

const OBJECT_MEMBERS = [
  'Equals',
  'Finalize',
  'GetHashCode',
  'GetType',
  'MemberwiseClone',
  'ReferenceEquals',
  'ToString',
]

const DB_CONTEXT_MEMBERS = [
  ...OBJECT_MEMBERS,
  'Add',
  'AddAsync',
  'AddRange',
  'AddRangeAsync',
  'Attach',
  'AttachRange',
  'ChangeTracker',
  'ConfigureConventions',
  'ContextId',
  'Database',
  'Dispose',
  'DisposeAsync',
  'Entry',
  'Find',
  'FindAsync',
  'FromExpression',
  'Model',
  'OnConfiguring',
  'OnModelCreating',
  'Remove',
  'RemoveRange',
  'SaveChanges',
  'SaveChangesAsync',
  'SaveChangesFailed',
  'SavedChanges',
  'SavingChanges',
  'Set',
  'Update',
  'UpdateRange',
]

const GENERATED_CONTEXT_MEMBERS = [
  'ConfigureConventionsPartial',
  'MapEnums',
  'OnModelCreatingPartial',
  'StampUpdatedAt',
]

type Names = {
  readonly namespace: string
  readonly context: string
  readonly classes: ReadonlyMap<string, string>
  readonly enums: ReadonlyMap<string, string>
  readonly properties: ReadonlyMap<string, ReadonlyMap<string, string>>
  readonly enumMembers: ReadonlyMap<string, ReadonlyMap<string, string>>
  readonly dbSets: ReadonlyMap<string, string>
  /** The `file` classes of the context file: value generators, converters and comparers. */
  readonly fileClasses: ReadonlyMap<string, string>
}

function planNames(
  models: readonly DMMF.Model[],
  enums: readonly DMMF.DatamodelEnum[],
  fileClasses: readonly { readonly key: string; readonly candidate: string }[],
  options: { readonly namespace: string; readonly context: string },
): Names {
  // Each type is written to `<Name>.cs` beside the others, so type names are unique regardless of
  // case: two files that differ only in case are one file on macOS and Windows.
  const types = allocate(
    [
      ...models.map((m) => ({ key: `model:${m.name}`, candidate: pascalCase(m.name) })),
      ...enums.map((e) => ({ key: `enum:${e.name}`, candidate: pascalCase(e.name) })),
      ...fileClasses.map(({ key, candidate }) => ({ key: `file:${key}`, candidate })),
    ],
    [options.context],
    (name) => name.toLowerCase(),
  )
  const typeName = (key: string) => types.get(key) ?? key
  const classes = new Map(models.map((m) => [m.name, typeName(`model:${m.name}`)]))
  return {
    namespace: options.namespace,
    context: options.context,
    classes,
    enums: new Map(enums.map((e) => [e.name, typeName(`enum:${e.name}`)])),
    fileClasses: new Map(fileClasses.map(({ key }) => [key, typeName(`file:${key}`)])),
    // A member cannot share its class's name, and one named like a member of object would hide it.
    properties: new Map(
      models.map((model) => [
        model.name,
        allocate(
          model.fields.map((f) => ({ key: f.name, candidate: pascalCase(f.name) })),
          [classes.get(model.name) ?? model.name, ...OBJECT_MEMBERS],
          (name) => name,
        ),
      ]),
    ),
    enumMembers: new Map(
      enums.map((e) => [
        e.name,
        allocate(
          e.values.map((v) => ({ key: v.name, candidate: pascalCase(v.name) })),
          [],
          (name) => name,
        ),
      ]),
    ),
    dbSets: allocate(
      models.map((m) => ({ key: m.name, candidate: pluralize(classes.get(m.name) ?? m.name) })),
      [options.context, ...DB_CONTEXT_MEMBERS, ...GENERATED_CONTEXT_MEMBERS],
      (name) => name,
    ),
  }
}

function className(names: Names, model: DMMF.Model) {
  return names.classes.get(model.name) ?? model.name
}

function enumName(names: Names, name: string) {
  return names.enums.get(name) ?? name
}

function propertyName(names: Names, model: DMMF.Model, fieldName: string) {
  return names.properties.get(model.name)?.get(fieldName) ?? fieldName
}

function generatedRef(names: Names, name: string) {
  return `${names.namespace}.${name}`
}

function modelType(names: Names, model: DMMF.Model) {
  return typeRef(generatedRef(names, className(names, model)))
}

type TemporalKind = 'timestamp' | 'timestamptz' | 'date' | 'time' | 'timetz'

type ClrMapping = {
  /** The C# type of one value — of each element, for a list. */
  readonly clr: string
  readonly isValueType: boolean
  /** Fluent calls that describe the column of a scalar field. */
  readonly facets: readonly string[]
  /** The element's store type, for a list column that needs `HasColumnType("<type>[]")`. */
  readonly elementStoreType: string | null
  readonly temporal: TemporalKind | null
  /** A list held in an array rather than a `List<T>`, which EF Core can compare in a unique index. */
  readonly isArray?: boolean
}

function mapping(
  clr: string,
  isValueType: boolean,
  facets: readonly string[] = [],
  elementStoreType: string | null = null,
  temporal: TemporalKind | null = null,
): ClrMapping {
  return { clr, isValueType, facets, elementStoreType, temporal }
}

function columnType(storeType: string) {
  return `.HasColumnType(${csharpString(storeType)})`
}

/** The datasource providers the generated DbContext is written for. */
export type Provider = 'postgresql' | 'mysql' | 'sqlite'

function fieldMapping(field: DMMF.Field, names: Names, provider: Provider) {
  if (field.kind === 'enum') {
    return mapping(typeRef(generatedRef(names, enumName(names, field.type))), true)
  }
  const native = field.nativeType ?? null
  if (provider === 'postgresql') {
    return (
      (native === null ? null : postgresNativeMapping(...native)) ??
      postgresScalarMapping(field.type)
    )
  }
  if (provider === 'mysql') {
    return (
      (native === null
        ? null
        : (mysqlNumericMapping(field.type, ...native) ?? mysqlNativeMapping(...native))) ??
      mysqlScalarMapping(field.type)
    )
  }
  return sqliteMapping(field.type)
}

const POSTGRES_NATIVE: {
  readonly [name: string]: (length: string | null, args: readonly string[]) => ClrMapping
} = {
  Text: () => mapping('string', false),
  VarChar: (length) =>
    length === null
      ? mapping('string', false, [columnType('character varying')], 'character varying')
      : mapping('string', false, [`.HasMaxLength(${length})`], `character varying(${length})`),
  Char: (length) =>
    mapping(
      'string',
      false,
      [`.HasMaxLength(${length ?? '1'})`, '.IsFixedLength()'],
      `character(${length ?? '1'})`,
    ),
  Citext: () => mapping('string', false, [columnType('citext')], 'citext'),
  Xml: () => mapping('string', false, [columnType('xml')], 'xml'),
  Uuid: () => mapping(typeRef(CS.Guid), true),
  // IPAddress would drop the netmask an inet column can hold; NpgsqlInet keeps it.
  Inet: () => mapping(typeRef(CS.NpgsqlInet), true),
  Bit: (length) => {
    const storeType = `bit(${length ?? '1'})`
    return mapping(typeRef(CS.BitArray), false, [columnType(storeType)], storeType)
  },
  VarBit: (length) =>
    length === null
      ? mapping(typeRef(CS.BitArray), false)
      : mapping(
          typeRef(CS.BitArray),
          false,
          [`.HasMaxLength(${length})`],
          `bit varying(${length})`,
        ),
  SmallInt: () => mapping('short', true),
  Integer: () => mapping('int', true),
  Oid: () => mapping('uint', true, [columnType('oid')], 'oid'),
  BigInt: () => mapping('long', true),
  Real: () => mapping('float', true),
  DoublePrecision: () => mapping('double', true),
  Money: () => mapping('decimal', true, [columnType('money')], 'money'),
  Decimal: (_length, args) => {
    const [precision, scale] = args
    return precision !== undefined && scale !== undefined
      ? mapping(
          'decimal',
          true,
          [`.HasPrecision(${precision}, ${scale})`],
          `numeric(${precision},${scale})`,
        )
      : mapping('decimal', true)
  },
  Timestamp: (length) => {
    const storeType =
      length === null ? 'timestamp without time zone' : `timestamp(${length}) without time zone`
    return mapping(typeRef(CS.DateTime), true, [columnType(storeType)], storeType, 'timestamp')
  },
  Timestamptz: (length) =>
    length === null
      ? mapping(typeRef(CS.DateTime), true, [], null, 'timestamptz')
      : mapping(
          typeRef(CS.DateTime),
          true,
          [`.HasPrecision(${length})`],
          `timestamp(${length}) with time zone`,
          'timestamptz',
        ),
  Date: () => mapping(typeRef(CS.DateOnly), true, [], null, 'date'),
  Time: (length) =>
    length === null
      ? mapping(typeRef(CS.TimeOnly), true, [], null, 'time')
      : mapping(
          typeRef(CS.TimeOnly),
          true,
          [`.HasPrecision(${length})`],
          `time(${length}) without time zone`,
          'time',
        ),
  Timetz: (length) => {
    const storeType = length === null ? 'time with time zone' : `time(${length}) with time zone`
    return mapping(typeRef(CS.DateTimeOffset), true, [columnType(storeType)], storeType, 'timetz')
  },
  Json: () => mapping('string', false, [columnType('json')], 'json'),
  JsonB: () => mapping('string', false, [columnType('jsonb')], 'jsonb'),
  ByteA: () => mapping('byte[]', false),
  Boolean: () => mapping('bool', true),
}

// The column of each Prisma type, described as `dotnet ef dbcontext scaffold` describes the same
// column with Npgsql: nothing where Npgsql maps the CLR type to that column already, a facet (max
// length, precision) where that is enough, the store type otherwise.
function postgresNativeMapping(nativeName: string, args: readonly string[]) {
  const make = POSTGRES_NATIVE[nativeName]
  return make === undefined ? null : make(lengthArg(args), args)
}

function postgresScalarMapping(type: string) {
  switch (type) {
    case 'Int':
      return mapping('int', true)
    case 'BigInt':
      return mapping('long', true)
    case 'Float':
      return mapping('double', true)
    case 'Decimal':
      return mapping('decimal', true, ['.HasPrecision(65, 30)'], 'numeric(65,30)')
    case 'Boolean':
      return mapping('bool', true)
    case 'DateTime':
      return mapping(
        typeRef(CS.DateTime),
        true,
        [columnType('timestamp(3) without time zone')],
        'timestamp(3) without time zone',
        'timestamp',
      )
    case 'Json':
      return mapping('string', false, [columnType('jsonb')], 'jsonb')
    case 'Bytes':
      return mapping('byte[]', false)
    default:
      return mapping('string', false)
  }
}

// The MySQL columns of a string, a byte array or a decimal that Pomelo's defaults (`longtext`,
// `longblob`, `decimal(65,30)`) are not: a length where Pomelo makes the column of it, the store
// type otherwise. Each keeps the CLR type Prisma's type reads into.
const MYSQL_NATIVE: {
  readonly [name: string]: (length: string | null, args: readonly string[]) => ClrMapping
} = {
  VarChar: (length) => mapping('string', false, [`.HasMaxLength(${length ?? '191'})`]),
  Char: (length) =>
    mapping('string', false, [`.HasMaxLength(${length ?? '1'})`, '.IsFixedLength()']),
  TinyText: () => mapping('string', false, [columnType('tinytext')]),
  Text: () => mapping('string', false, [columnType('text')]),
  MediumText: () => mapping('string', false, [columnType('mediumtext')]),
  LongText: () => mapping('string', false, [columnType('longtext')]),
  Decimal: (_length, args) => {
    const [precision, scale] = args
    return mapping('decimal', true, [`.HasPrecision(${precision ?? '10'}, ${scale ?? '0'})`])
  },
  VarBinary: (length) => mapping('byte[]', false, [`.HasMaxLength(${length ?? '1'})`]),
  Binary: (length) =>
    mapping('byte[]', false, [`.HasMaxLength(${length ?? '1'})`, '.IsFixedLength()']),
  TinyBlob: () => mapping('byte[]', false, [columnType('tinyblob')]),
  Blob: () => mapping('byte[]', false, [columnType('blob')]),
  MediumBlob: () => mapping('byte[]', false, [columnType('mediumblob')]),
  LongBlob: () => mapping('byte[]', false, [columnType('longblob')]),
}

// The MySQL integer and float columns Prisma makes of a native type, each in the CLR type Pomelo
// maps the column to, so EF Core neither casts a value nor alters the column: an unchecked cast
// would write an out-of-range value as another number, where the database refuses it. A store type
// is given where Pomelo maps the CLR type to another column (`int` to `int`, `short` to `smallint`).
// Each is for one Prisma type: a `Boolean @db.TinyInt` stays a bool, and a `Boolean @db.Bit(1)` is a
// bool too, given the bit(1) store type Prisma makes.
const MYSQL_NUMERIC: {
  readonly [name: string]: { readonly type: string; readonly make: () => ClrMapping }
} = {
  TinyInt: { type: 'Int', make: () => mapping('sbyte', true) },
  SmallInt: { type: 'Int', make: () => mapping('short', true) },
  MediumInt: { type: 'Int', make: () => mapping('int', true, [columnType('mediumint')]) },
  UnsignedTinyInt: { type: 'Int', make: () => mapping('byte', true) },
  UnsignedSmallInt: { type: 'Int', make: () => mapping('ushort', true) },
  UnsignedMediumInt: {
    type: 'Int',
    make: () => mapping('uint', true, [columnType('mediumint unsigned')]),
  },
  UnsignedInt: { type: 'Int', make: () => mapping('uint', true) },
  Year: { type: 'Int', make: () => mapping('short', true, [columnType('year')]) },
  UnsignedBigInt: { type: 'BigInt', make: () => mapping('ulong', true) },
  Float: { type: 'Float', make: () => mapping('float', true) },
  // Prisma's BIT(1), which both MySQL providers map a bool to through their bit converter; without
  // the store type they make a tinyint(1).
  Bit: { type: 'Boolean', make: () => mapping('bool', true, [columnType('bit(1)')]) },
}

// A `Bytes @db.Bit(n)`, which both MySQL providers map to a ulong, as they map any bit(n); a byte
// array would be their longblob, which MySQL cannot index without a prefix.
function mysqlBitBytesMapping(length: string | null) {
  return mapping('ulong', true, [columnType(`bit(${length ?? '1'})`)])
}

function mysqlNumericMapping(type: string, nativeName: string, args: readonly string[]) {
  if (type === 'Bytes' && nativeName === 'Bit') return mysqlBitBytesMapping(lengthArg(args))
  const numeric = MYSQL_NUMERIC[nativeName]
  return numeric?.type === type ? numeric.make() : null
}

// The temporal types keep their store type, which is what decides a DateTime's precision; the
// others take the CLR type Prisma's type reads into, which MySQL converts to and from the column.
function mysqlNativeMapping(nativeName: string, args: readonly string[]) {
  const precision = lengthArg(args) ?? '0'
  const make = MYSQL_NATIVE[nativeName]
  if (make !== undefined) return make(lengthArg(args), args)
  switch (nativeName) {
    case 'DateTime':
      return mapping(
        typeRef(CS.DateTime),
        true,
        [columnType(`datetime(${precision})`)],
        null,
        'timestamp',
      )
    case 'Timestamp':
      return mapping(
        typeRef(CS.DateTime),
        true,
        [columnType(`timestamp(${precision})`)],
        null,
        'timestamp',
      )
    case 'Date':
      return mapping(typeRef(CS.DateOnly), true, [columnType('date')], null, 'date')
    case 'Time':
      return mapping(typeRef(CS.TimeOnly), true, [columnType(`time(${precision})`)], null, 'time')
    default:
      return null
  }
}

function mysqlScalarMapping(type: string) {
  switch (type) {
    case 'Decimal':
      return mapping('decimal', true, ['.HasPrecision(65, 30)'])
    case 'DateTime':
      return mapping(typeRef(CS.DateTime), true, [columnType('datetime(3)')], null, 'timestamp')
    case 'Json':
      return mapping('string', false, [columnType('json')])
    // Prisma's VARCHAR(191), which Pomelo makes a longtext (a varchar(255) as a key).
    case 'String':
      return mapping('string', false, ['.HasMaxLength(191)'])
    case 'Bytes':
      return mapping('byte[]', false, [columnType('longblob')])
    default:
      return sqliteMapping(type)
  }
}

function sqliteMapping(type: string) {
  switch (type) {
    case 'Int':
      return mapping('int', true)
    case 'BigInt':
      return mapping('long', true)
    case 'Float':
      return mapping('double', true)
    case 'Decimal':
      return mapping('decimal', true)
    case 'Boolean':
      return mapping('bool', true)
    case 'DateTime':
      return mapping(typeRef(CS.DateTime), true, [], null, 'timestamp')
    case 'Bytes':
      return mapping('byte[]', false)
    default:
      return mapping('string', false)
  }
}

/**
 * The value converter a property of this kind is stored through, so that it holds what Prisma
 * Client writes whatever `DateTimeKind` the caller's value has: the UTC instant — a local
 * `DateTime` converted, any other taken as UTC — and read back marked `Utc`. The context file
 * writes each one as a `file` class of this name.
 *
 * - `UtcClockConverter`: a column without a time zone (PostgreSQL `timestamp`, MySQL `datetime` and
 *   `timestamp`) holds the UTC clock, written `Unspecified` since Npgsql refuses a `Utc` value there.
 * - `UtcConverter`: a PostgreSQL `timestamptz`, which Npgsql writes only from a `Utc` value.
 * - `UtcTextConverter`: SQLite keeps the text Prisma writes, `2030-01-02T03:04:05.678+00:00`, which
 *   compares and sorts as text beside Prisma's own rows.
 * - `UtcClockListConverter` / `UtcListConverter`: a `DateTime[]`, converted as a whole list, since
 *   Npgsql does not apply an element's converter to an array.
 * - `DateOnlyDateTimeConverter` / `TimeOnlyTimeSpanConverter`: MySQL's provider binds `DateOnly` and
 *   `TimeOnly` to nothing, and a `date` or `time` column as `DateTime` or `TimeSpan`.
 *
 * @param clr - The property's mapping.
 * @param isList - Whether the property is a list.
 * @param provider - The datasource provider.
 * @returns The converter's class key, or null for a property stored as it is.
 */
function dateConverter(clr: ClrMapping, isList: boolean, provider: Provider) {
  if (clr.temporal === 'timestamp') {
    if (provider === 'sqlite') return 'UtcTextConverter'
    return isList ? 'UtcClockListConverter' : 'UtcClockConverter'
  }
  if (clr.temporal === 'timestamptz') return isList ? 'UtcListConverter' : 'UtcConverter'
  if (provider !== 'mysql') return null
  if (clr.temporal === 'date') return 'DateOnlyDateTimeConverter'
  return clr.temporal === 'time' ? 'TimeOnlyTimeSpanConverter' : null
}

type ValueGeneratorKind =
  | { readonly kind: 'uuid'; readonly version: 4 | 7; readonly clr: 'string' | 'Guid' }
  | { readonly kind: 'ulid' }
  | { readonly kind: 'cuid'; readonly version: 1 | 2 }
  | { readonly kind: 'nanoid'; readonly size: number }
  | { readonly kind: 'now'; readonly clr: 'DateTime' | 'DateOnly' | 'TimeOnly' }

const NOW_GENERATOR = {
  DateTime: 'UtcNowGenerator',
  DateOnly: 'UtcTodayGenerator',
  TimeOnly: 'UtcTimeOfDayGenerator',
} as const

function generatorKey(generator: ValueGeneratorKind) {
  if (generator.kind === 'uuid') {
    return `UuidV${generator.version}${generator.clr === 'Guid' ? 'Guid' : 'String'}Generator`
  }
  if (generator.kind === 'ulid') return 'UlidGenerator'
  if (generator.kind === 'cuid') return generator.version === 2 ? 'Cuid2Generator' : 'CuidGenerator'
  if (generator.kind === 'now') return NOW_GENERATOR[generator.clr]
  return `Nanoid${generator.size}Generator`
}

// Prisma Client sends now() itself, the instant of the query in UTC; the DEFAULT the database
// has would take the session's time zone for a column without one.
function nowGenerator(clr: ClrMapping): ValueGeneratorKind | null {
  if (clr.temporal === 'timestamp' || clr.temporal === 'timestamptz') {
    return { kind: 'now', clr: 'DateTime' }
  }
  if (clr.temporal === 'date') return { kind: 'now', clr: 'DateOnly' }
  return clr.temporal === 'time' ? { kind: 'now', clr: 'TimeOnly' } : null
}

function uuidGenerator(
  arg: string | number | undefined,
  clr: ClrMapping,
): ValueGeneratorKind | null {
  const isGuid = clr.clr === typeRef(CS.Guid)
  return isGuid || clr.clr === 'string'
    ? { kind: 'uuid', version: arg === 7 ? 7 : 4, clr: isGuid ? 'Guid' : 'string' }
    : null
}

// The generators of a string property's ulid(), cuid() and nanoid().
function stringGenerator(
  name: string,
  arg: string | number | undefined,
): ValueGeneratorKind | null {
  switch (name) {
    case 'ulid':
      return { kind: 'ulid' }
    case 'cuid':
      return { kind: 'cuid', version: arg === 2 ? 2 : 1 }
    case 'nanoid':
      return { kind: 'nanoid', size: typeof arg === 'number' && arg > 0 ? arg : 21 }
    default:
      return null
  }
}

function valueGeneratorOf(field: DMMF.Field, clr: ClrMapping): ValueGeneratorKind | null {
  if (!isFunctionDefault(field.default) || field.isList) return null
  const { name, args } = field.default
  if (name === 'now') return nowGenerator(clr)
  if (name === 'uuid') return uuidGenerator(args[0], clr)
  return clr.clr === 'string' ? stringGenerator(name, args[0]) : null
}

function integerLiteral(value: string | number | boolean) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : null
}

function doubleLiteral(value: number) {
  const text = String(value)
  return /^-?\d+$/u.test(text) ? `${text}.0` : text
}

// Prisma Client holds a DateTime as a JavaScript Date, which keeps milliseconds: a literal's
// microseconds never reach the row it writes.
function clockArgs(moment: ReturnType<typeof shift>) {
  return [moment.hour, moment.minute, moment.second, Math.trunc(moment.microsecond / 1000)]
}

// A timestamp default as the value Prisma Client writes for it: the instant the literal names, in
// UTC — the UTC date in a date column, the UTC clock in a time column. (The DEFAULT Prisma Migrate
// writes is the literal itself, which PostgreSQL reads with the offset dropped for a column
// without a time zone; see `defaultPlan`.)
function temporalLiteral(value: string, temporal: TemporalKind) {
  const parsed = parseDateTimeDefault(value)
  if (parsed === null || temporal === 'timetz') return null
  const moment = shift(parsed, parsed.offsetMinutes)
  if (moment.year > 9999) return null
  if (temporal === 'date') {
    return `new ${typeRef(CS.DateOnly)}(${moment.year}, ${moment.month}, ${moment.day})`
  }
  if (temporal === 'time') return `new ${typeRef(CS.TimeOnly)}(${clockArgs(moment).join(', ')})`
  return `new ${typeRef(CS.DateTime)}(${[moment.year, moment.month, moment.day, ...clockArgs(moment)].join(', ')}, ${exprRef(CS.DateTimeKind)}.Utc)`
}

// The values each integer type C# has no literal for holds; a constant outside them does not
// compile (CS0221).
const CAST_RANGES: { readonly [clr: string]: readonly [number, number] } = {
  sbyte: [-128, 127],
  short: [-32_768, 32_767],
  byte: [0, 255],
  ushort: [0, 65_535],
}

// An integer default of a type C# has no literal for, as a cast of the int literal, or null where
// the value is outside the type (left to the column's DEFAULT).
function castLiteral(clr: string, value: string | number | boolean) {
  const text = integerLiteral(value)
  const [min, max] = CAST_RANGES[clr] ?? [0, 0]
  return text === null || Number(text) < min || Number(text) > max ? null : `(${clr})${text}`
}

// The largest finite float; a literal past it does not compile (CS0594).
const FLOAT_MAX = 3.4028234663852886e38

// Each C# type's spelling of a default, or null where the value has none.
const CLR_LITERAL: { readonly [clr: string]: (value: string | number | boolean) => string | null } =
  {
    string: (value) => (typeof value === 'string' ? csharpString(value) : null),
    bool: (value) => (typeof value === 'boolean' ? String(value) : null),
    int: integerLiteral,
    sbyte: (value) => castLiteral('sbyte', value),
    short: (value) => castLiteral('short', value),
    byte: (value) => castLiteral('byte', value),
    ushort: (value) => castLiteral('ushort', value),
    uint: (value) => {
      const text = integerLiteral(value)
      return text === null || text.startsWith('-') ? null : `${text}u`
    },
    // DMMF carries a BigInt default as a string of digits when it is past 2^53.
    long: (value) => (/^-?\d+$/u.test(String(value)) ? `${value}L` : null),
    ulong: (value) => (/^\d+$/u.test(String(value)) ? `${value}UL` : null),
    double: (value) => (typeof value === 'number' ? doubleLiteral(value) : null),
    float: (value) =>
      typeof value === 'number' && Math.abs(value) <= FLOAT_MAX ? `${value}f` : null,
    decimal: (value) =>
      /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(String(value)) ? `${value}m` : null,
    // A Bytes default is the base64 of the bytes.
    'byte[]': (value) =>
      typeof value === 'string'
        ? `${exprRef(CS.Convert)}.FromBase64String(${csharpString(value)})`
        : null,
  }

// A Bytes default (the base64 of the bytes) for a MySQL bit(n) held in a ulong: the big-endian number
// of the bytes, as MySQL reads a byte string into a bit column. Null past what a ulong holds.
function bitBytesLiteral(value: string | number | boolean) {
  if (typeof value !== 'string') return null
  const hex = Buffer.from(value, 'base64').toString('hex').replace(/^0+/u, '')
  return hex.length > 16 ? null : `${BigInt(`0x${hex || '0'}`)}UL`
}

function enumLiteral(
  value: string | number | boolean,
  field: DMMF.Field,
  names: Names,
  enums: readonly DMMF.DatamodelEnum[],
) {
  const isKnown = enums.find((e) => e.name === field.type)?.values.some((v) => v.name === value)
  const member = names.enumMembers.get(field.type)?.get(String(value))
  return isKnown === true && member !== undefined
    ? `${exprRef(generatedRef(names, enumName(names, field.type)))}.${member}`
    : null
}

// A default as a C# expression of the property's type, or null when the value has no spelling
// here that is sure to mean what the column's default means.
function literal(
  value: string | number | boolean,
  field: DMMF.Field,
  clr: ClrMapping,
  names: Names,
  enums: readonly DMMF.DatamodelEnum[],
) {
  if (field.kind === 'enum') return enumLiteral(value, field, names, enums)
  if (clr.temporal !== null) {
    return typeof value === 'string' ? temporalLiteral(value, clr.temporal) : null
  }
  if (field.type === 'Bytes' && clr.clr === 'ulong') return bitBytesLiteral(value)
  const spell = CLR_LITERAL[clr.clr]
  if (spell !== undefined) return spell(value)
  if (clr.clr === typeRef(CS.Guid) && typeof value === 'string') {
    return `new ${typeRef(CS.Guid)}(${csharpString(value)})`
  }
  return null
}

type DefaultPlan =
  /** A value the property starts out with; the column's DEFAULT is `sql` when it is given. */
  | { readonly kind: 'literal'; readonly expr: string; readonly sql: string | null }
  | { readonly kind: 'sql'; readonly sql: string }
  | { readonly kind: 'generated' }
  | { readonly kind: 'autoincrement' }
  /** A value generated on insert; the column's DEFAULT is `sql` when it is given. */
  | {
      readonly kind: 'generator'
      readonly generator: ValueGeneratorKind
      readonly sql: string | null
    }
  /** A generated value the property starts out with; the column's DEFAULT is `sql` when given. */
  | {
      readonly kind: 'initializer'
      readonly generator: ValueGeneratorKind
      readonly sql: string | null
    }

// The DEFAULT Prisma Migrate writes for now(). MySQL takes CURRENT_TIMESTAMP as the default of a
// DATETIME(n) or TIMESTAMP(n) column only with the column's own precision — 3 for a DateTime with
// no native type — and refuses the bare form for any n but 0.
function nowSql(field: DMMF.Field, clr: ClrMapping, provider: Provider) {
  if (provider !== 'mysql' || clr.temporal !== 'timestamp') return 'CURRENT_TIMESTAMP'
  const precision =
    field.nativeType === undefined || field.nativeType === null
      ? '3'
      : (lengthArg(field.nativeType[1]) ?? '0')
  return precision === '0' ? 'CURRENT_TIMESTAMP' : `CURRENT_TIMESTAMP(${precision})`
}

function functionDefaultPlan(
  def: { readonly name: string; readonly args: readonly (string | number)[] },
  field: DMMF.Field,
  clr: ClrMapping,
  provider: Provider,
): DefaultPlan | null {
  const [arg] = def.args
  if (def.name === 'autoincrement') return { kind: 'autoincrement' }
  if (def.name === 'dbgenerated') {
    return typeof arg === 'string' && arg.length > 0
      ? { kind: 'sql', sql: arg }
      : { kind: 'generated' }
  }
  // now() keeps the DEFAULT Prisma Migrate writes, for a row inserted some other way.
  const sql = def.name === 'now' ? nowSql(field, clr, provider) : null
  const generator = valueGeneratorOf(field, clr)
  if (generator === null) return sql === null ? null : { kind: 'sql', sql }
  // A value generator fires for a property left null. That is what leaving a required field out
  // means, but an optional field can be set to null on purpose, which Prisma stores as NULL; so an
  // optional field starts out with its generated value instead, and null stays NULL.
  return field.isRequired
    ? { kind: 'generator', generator, sql }
    : { kind: 'initializer', generator, sql }
}

function listDefaultPlan(
  def: readonly (string | number | boolean)[],
  field: DMMF.Field,
  clr: ClrMapping,
  names: Names,
  enums: readonly DMMF.DatamodelEnum[],
): DefaultPlan {
  const isTemporal = clr.temporal !== null
  const elements = def.map((value) => literal(value, field, clr, names, enums))
  const sqlValues = def.map((value) => (isTemporal ? sqlTimestamp(value) : String(value)))
  if (!elements.every((element) => element !== null)) {
    return { kind: 'sql', sql: sqlArray(sqlValues) }
  }
  const listType = clr.isArray === true ? `${clr.clr}[]` : `${typeRef(CS.List)}<${clr.clr}>`
  const empty = clr.isArray === true ? `new ${clr.clr}[0]` : `new ${listType}()`
  return {
    kind: 'literal',
    expr: elements.length === 0 ? empty : `new ${listType} { ${elements.join(', ')} }`,
    sql: isTemporal ? sqlArray(sqlValues) : null,
  }
}

function defaultPlan(
  field: DMMF.Field,
  clr: ClrMapping,
  names: Names,
  enums: readonly DMMF.DatamodelEnum[],
  provider: Provider,
): DefaultPlan | null {
  const def = field.default
  if (def === undefined) return null
  if (isFunctionDefault(def)) return functionDefaultPlan(def, field, clr, provider)
  // A timestamp literal means one thing to Prisma Client and another to the DEFAULT clause Prisma
  // Migrate writes for it, so the column keeps the literal verbatim while the property holds what
  // Prisma Client would write.
  const isTemporal = clr.temporal !== null
  if (isListDefault(def)) return listDefaultPlan(def, field, clr, names, enums)
  const expr = literal(def, field, clr, names, enums)
  if (expr !== null) {
    return { kind: 'literal', expr, sql: isTemporal ? sqlString(sqlTimestamp(def)) : null }
  }
  // Prisma Migrate writes no DEFAULT for a bit(n) Bytes, and its base64 is no bit value.
  if (field.type === 'Bytes' && clr.clr === 'ulong') return null
  // A value with no trusted C# spelling (a bit string, a time with a time zone) stays a database
  // default: EF Core then leaves the column out of an INSERT for a new entity.
  const text = isTemporal ? sqlTimestamp(def) : String(def)
  return { kind: 'sql', sql: typeof def === 'string' ? sqlString(text) : text }
}

function isSystemNamespace(name: string) {
  return name === 'System' || name.startsWith('System.')
}

// `dotnet format`'s order: System namespaces first, then the rest, each alphabetically.
function compareUsings(left: string, right: string) {
  if (isSystemNamespace(left) !== isSystemNamespace(right)) return isSystemNamespace(left) ? -1 : 1
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/**
 * Resolves the type placeholders of an assembled file and puts its header on.
 *
 * @param body - The file below its `namespace` line.
 * @param scope - The namespace, the simple names of the generated types (which a same-named
 *   framework type would lose to) and, per offset, the members an expression there sees.
 * @returns The finished file.
 */
function renderFile(
  body: string,
  scope: {
    readonly namespace: string
    readonly types: ReadonlySet<string>
    readonly usings?: readonly string[]
    readonly membersAt: (offset: number) => ReadonlyMap<string, string | null>
  },
) {
  const matches = [...body.matchAll(/\0([TE])\|([^\0]+)\0/gu)]
  const resolved = matches.map((match) => {
    const [, kind, fullName = ''] = match
    const dot = fullName.lastIndexOf('.')
    const simple = fullName.slice(dot + 1)
    const namespace = fullName.slice(0, dot)
    const isGenerated = namespace === scope.namespace
    const members = scope.membersAt(match.index)
    // A member named like the type binds instead of it in an expression — unless the member is of
    // that very type, where C# lets `Status.Active` still mean the type ("Color Color").
    const isShadowedByMember =
      kind === 'E' && members.has(simple) && members.get(simple) !== fullName
    const isShadowed = isShadowedByMember || (!isGenerated && scope.types.has(simple))
    return {
      text: isShadowed ? `global::${fullName}` : simple,
      using: isShadowed || isGenerated ? null : namespace,
    }
  })
  const assembled = matches.reduce(
    (acc, match, index) => ({
      text: `${acc.text}${body.slice(acc.cursor, match.index)}${resolved[index]?.text ?? ''}`,
      cursor: match.index + match[0].length,
    }),
    { text: '', cursor: 0 },
  )
  const usings = [
    ...new Set([
      ...(scope.usings ?? []),
      ...resolved.map((r) => r.using).filter((u) => u !== null),
    ]),
  ].toSorted(compareUsings)
  return [
    '#nullable enable',
    '',
    ...(usings.length > 0 ? [...usings.map((u) => `using ${u};`), ''] : []),
    `namespace ${scope.namespace};`,
    '',
    `${assembled.text}${body.slice(assembled.cursor)}`,
  ].join('\n')
}

function chain(head: string, calls: readonly string[], indent: string) {
  if (calls.length <= 1) return [`${indent}${head}${calls.join('')};`]
  return [
    `${indent}${head}`,
    ...calls.map((call, index) => `${indent}    ${call}${index === calls.length - 1 ? ';' : ''}`),
  ]
}

function keyLambda(parameter: string, properties: readonly string[]) {
  return properties.length === 1
    ? `${parameter} => ${parameter}.${properties[0]}`
    : `${parameter} => new { ${properties.map((p) => `${parameter}.${p}`).join(', ')} }`
}

function joinBlocks(blocks: readonly (readonly string[])[]) {
  return (
    blocks
      .filter((block) => block.length > 0)
      // oxlint-disable-next-line oxc/no-map-spread -- one blank separator per block, not an accumulator
      .flatMap((block, index) => (index === 0 ? block : ['', ...block]))
  )
}

/** Everything the files are written from: the schema, what it implies, and the C# names. */
type EfCorePlan = {
  readonly provider: Provider
  readonly names: Names
  readonly models: readonly DMMF.Model[]
  readonly enums: readonly DMMF.DatamodelEnum[]
  /** The names of the models that are a `view` in the schema. */
  readonly views: ReadonlySet<string>
  readonly indexesOf: (model: DMMF.Model) => readonly EfIndex[]
  readonly foreignKeys: readonly ForeignKey[]
  /** The name `@relation(map: "...")` gives a foreign key, by `Model.field` of the dependent. */
  readonly foreignKeyNames: ReadonlyMap<string, string>
  readonly manyToMany: readonly ManyToMany[]
}

// The `///` prose of the schema as an XML doc comment. The text is XML, so `&`, `<` and `>` are
// escaped; a blank line stays a bare `///`.
function summaryLines(text: string | undefined, indent: string) {
  if (text === undefined) return []
  const body = text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .split('\n')
    .map((line) => (line === '' ? `${indent}///` : `${indent}/// ${line}`))
  return [`${indent}/// <summary>`, ...body, `${indent}/// </summary>`]
}

const INTEGER_CLR_TYPES = new Set([
  'sbyte',
  'byte',
  'short',
  'ushort',
  'int',
  'uint',
  'long',
  'ulong',
])

// The field a scalar foreign key references, through the first relation it is a column of.
function referencedField(plan: EfCorePlan, field: DMMF.Field) {
  const fk = plan.foreignKeys.find(
    (candidate) =>
      candidate.dependent.fields.includes(field) &&
      candidate.pairs.some((pair) => pair.from === field.name),
  )
  const to = fk?.pairs.find((pair) => pair.from === field.name)?.to
  return fk?.principal.fields.find((f) => f.name === to)
}

// EF Core refuses a foreign key whose CLR type is not its key's (a short key from @db.SmallInt and
// an int foreign key): an integer foreign key takes the type of the key it references, followed
// through a key that is itself a foreign key, and converts to the type of its own column both ways
// checked, so a value the other type cannot hold throws where an unchecked cast would wrap it.
function keyTypedMapping(
  plan: EfCorePlan,
  field: DMMF.Field,
  own: ClrMapping,
  seen: ReadonlySet<DMMF.Field>,
): ClrMapping {
  const referenced = field.isList ? undefined : referencedField(plan, field)
  if (!INTEGER_CLR_TYPES.has(own.clr) || referenced === undefined || seen.has(referenced)) {
    return own
  }
  const target = keyTypedMapping(
    plan,
    referenced,
    fieldMapping(referenced, plan.names, plan.provider),
    new Set([...seen, field]),
  )
  if (target.clr === own.clr || !INTEGER_CLR_TYPES.has(target.clr)) return own
  return mapping(
    target.clr,
    true,
    [
      `.HasConversion<${own.clr}>(v => checked((${own.clr})v), v => checked((${target.clr})v))`,
      ...own.facets,
    ],
    own.elementStoreType,
    own.temporal,
  )
}

// Whether a field is in a key or a unique index, or is the foreign key of one, where EF Core
// compares its values and refuses a CLR type that cannot be compared.
function isComparedKeyPart(
  plan: EfCorePlan,
  field: DMMF.Field,
  seen: ReadonlySet<DMMF.Field> = new Set(),
): boolean {
  const model = plan.models.find((m) => m.fields.includes(field))
  const inKey =
    model !== undefined &&
    plan
      .indexesOf(model)
      .some(
        (index) =>
          (index.type === 'id' || index.type === 'unique') &&
          fieldNames(index).includes(field.name),
      )
  const referenced = inKey || field.isList ? undefined : referencedField(plan, field)
  return (
    inKey ||
    (referenced !== undefined &&
      !seen.has(referenced) &&
      isComparedKeyPart(plan, referenced, new Set([...seen, field])))
  )
}

// NpgsqlInet and a List<T> are not comparable: in a key or a unique index an inet is the text of
// the address, converted to the NpgsqlInet the column takes and compared as that address (so
// `10.0.0.1` is `10.0.0.1/32`), and a list of strings or of comparable values is an array, which
// is. A list of DateTime (held through its list converters), of inet or of bits is left as it is.
function comparableMapping(plan: EfCorePlan, field: DMMF.Field, clr: ClrMapping): ClrMapping {
  if (plan.provider !== 'postgresql' || !isComparedKeyPart(plan, field)) return clr
  const inet = typeRef(CS.NpgsqlInet)
  if (field.isList) {
    const isComparable =
      clr.temporal === null && ((clr.isValueType && clr.clr !== inet) || clr.clr === 'string')
    return isComparable ? { ...clr, isArray: true } : clr
  }
  if (clr.clr !== inet) return clr
  const comparer = `new ${typeRef(CS.ValueComparer)}<string>((a, b) => a == null ? b == null : b != null && new ${inet}(a).Equals(new ${inet}(b)), v => v == null ? 0 : new ${inet}(v).GetHashCode())`
  return mapping('string', false, [
    `.HasConversion(v => new ${inet}(v), v => v.ToString(), ${comparer})`,
    ...clr.facets,
  ])
}

// `column` is the mapping of the field's own column, which a foreign key converts its key's type to.
function fieldPlan(plan: EfCorePlan, field: DMMF.Field) {
  const column = fieldMapping(field, plan.names, plan.provider)
  const clr = comparableMapping(plan, field, keyTypedMapping(plan, field, column, new Set([field])))
  return { clr, column, def: defaultPlan(field, clr, plan.names, plan.enums, plan.provider) }
}

function valueGenerators(plan: EfCorePlan) {
  return [
    ...new Map(
      plan.models.flatMap((model) =>
        scalarFields(model).flatMap((field) => {
          const { def } = fieldPlan(plan, field)
          return def?.kind === 'generator'
            ? [[generatorKey(def.generator), def.generator] as const]
            : []
        }),
      ),
    ).entries(),
  ]
}

function dateConverters(plan: EfCorePlan) {
  return [
    ...new Set(
      plan.models.flatMap((model) =>
        scalarFields(model).flatMap((field) => {
          const converter = dateConverter(fieldPlan(plan, field).clr, field.isList, plan.provider)
          return converter === null ? [] : [converter]
        }),
      ),
    ),
  ]
}

/**
 * Whether a field is a PostgreSQL `numeric` of more decimal places than `System.Decimal` has (28):
 * Prisma's default Decimal, `numeric(65,30)`, or a `@db.Decimal(p, s)` with `s` past 28. PostgreSQL
 * sends every value of such a column with the column's scale, and Npgsql refuses to read a scale
 * past 28 into a `decimal` — a 0 included — while it has no other type to read a fraction into.
 *
 * @param field - The field.
 * @param provider - The datasource provider.
 * @returns Whether reading the column takes the context's own numeric converter.
 */
function isWideNumeric(field: DMMF.Field, provider: Provider) {
  if (provider !== 'postgresql' || field.kind !== 'scalar' || field.type !== 'Decimal') return false
  if (field.nativeType === undefined || field.nativeType === null) return true
  const [name, args] = field.nativeType
  return name === 'Decimal' && Number(args[1] ?? '0') > 28
}

function hasWideNumeric(plan: Pick<EfCorePlan, 'models' | 'provider'>) {
  return plan.models.some((model) =>
    scalarFields(model).some((field) => isWideNumeric(field, plan.provider)),
  )
}

/**
 * The `file` classes that let Npgsql read a `numeric` of more than 28 decimal places into a
 * `decimal`: a type info resolver factory, which `MapEnums` adds to the data source, and the
 * converter it resolves `numeric` to. The converter reads what `System.Decimal` can hold of the
 * value — the decimal places past 28 rounded off, and further ones when the digits before them
 * leave less room — and fails as Npgsql's own does on a value too large, NaN or an infinity; it
 * writes a `decimal` digit for digit. `Npgsql.Internal` is the API Npgsql's own plugins are written
 * against, marked experimental (NPG9001).
 *
 * @param factory - The class name of the resolver factory.
 * @param converter - The class name of the converter.
 * @returns The two classes, each as its lines.
 */
function wideNumericClasses(factory: string, converter: string) {
  const bigInteger = exprRef(CS.BigInteger)
  const resolver = typeRef(CS.IPgTypeInfoResolver)
  const mappings = typeRef(CS.TypeInfoMappingCollection)
  return [
    [
      '#pragma warning disable NPG9001',
      `file sealed class ${factory} : ${typeRef(CS.PgTypeInfoResolverFactory)}`,
      '{',
      `    public override ${resolver} CreateResolver() => new Resolver(false);`,
      '',
      `    public override ${resolver} CreateArrayResolver() => new Resolver(true);`,
      '',
      `    private sealed class Resolver : ${resolver}`,
      '    {',
      `        private readonly ${mappings} _mappings = new();`,
      '',
      '        public Resolver(bool arrays)',
      '        {',
      `            _mappings.AddStructType<decimal>("pg_catalog.numeric", static (options, mapping, _) => mapping.CreateInfo(options, new ${converter}()), isDefault: true);`,
      '            if (arrays)',
      '            {',
      '                _mappings.AddStructArrayType<decimal>("pg_catalog.numeric");',
      '            }',
      '        }',
      '',
      `        public ${typeRef(CS.PgTypeInfo)}? GetTypeInfo(${typeRef(CS.Type)}? type, ${typeRef(CS.DataTypeName)}? dataTypeName, ${typeRef(CS.PgSerializerOptions)} options) => _mappings.Find(type, dataTypeName, options);`,
      '    }',
      '}',
    ],
    [
      `file sealed class ${converter} : ${typeRef(CS.PgBufferedConverter)}<decimal>`,
      '{',
      '    // The largest 96-bit integer, which is what a decimal holds its digits in.',
      `    private static readonly ${typeRef(CS.BigInteger)} MaxMantissa = (${bigInteger}.One << 96) - 1;`,
      '',
      `    public override bool CanConvert(${typeRef(CS.DataFormat)} format, out ${typeRef(CS.BufferRequirements)} bufferRequirements)`,
      '    {',
      `        bufferRequirements = ${exprRef(CS.BufferRequirements)}.Value;`,
      `        return format is ${exprRef(CS.DataFormat)}.Binary;`,
      '    }',
      '',
      `    public override ${typeRef(CS.Size)} GetSize(${typeRef(CS.SizeContext)} context, decimal value, ref object? writeState) => 8 + (2 * Digits(value, out _).Count);`,
      '',
      '    // A numeric on the wire: the number of base-10000 digits, the weight of the first of them, the',
      '    // sign, the number of decimal places the value is shown with, and the digits.',
      `    protected override decimal ReadCore(${typeRef(CS.PgReader)} reader)`,
      '    {',
      '        var count = reader.ReadInt16();',
      '        var weight = reader.ReadInt16();',
      '        var sign = reader.ReadUInt16();',
      `        var scale = ${exprRef(CS.Math)}.Min((int)reader.ReadInt16(), 28);`,
      '        if (sign is not (0x0000 or 0x4000))',
      '        {',
      `            throw new ${typeRef(CS.InvalidCastException)}("Numeric NaN and Infinity are not supported by System.Decimal");`,
      '        }',
      '',
      `        var mantissa = ${bigInteger}.Zero;`,
      '        for (var i = 0; i < count; i++)',
      '        {',
      '            mantissa = (mantissa * 10000) + reader.ReadInt16();',
      '        }',
      '',
      '        // The value as an integer of that many decimal places, rounded half up where it has more.',
      '        var shift = ((weight + 1 - count) * 4) + scale;',
      `        mantissa = shift >= 0 ? mantissa * ${bigInteger}.Pow(10, shift) : Rounded(mantissa, ${bigInteger}.Pow(10, -shift));`,
      '        while (mantissa > MaxMantissa && scale > 0)',
      '        {',
      '            mantissa = Rounded(mantissa, 10);',
      '            scale--;',
      '        }',
      '',
      '        if (mantissa > MaxMantissa)',
      '        {',
      `            throw new ${typeRef(CS.OverflowException)}("Numeric value does not fit in a System.Decimal");`,
      '        }',
      '',
      '        return new decimal((int)(uint)(mantissa & uint.MaxValue), (int)(uint)((mantissa >> 32) & uint.MaxValue), (int)(uint)(mantissa >> 64), sign == 0x4000, (byte)scale);',
      '    }',
      '',
      `    protected override void WriteCore(${typeRef(CS.PgWriter)} writer, decimal value)`,
      '    {',
      '        var digits = Digits(value, out var weight);',
      '        writer.WriteInt16((short)digits.Count);',
      '        writer.WriteInt16(weight);',
      '        writer.WriteInt16((short)(value < 0 ? 0x4000 : 0x0000));',
      '        writer.WriteInt16((short)value.Scale);',
      '        foreach (var digit in digits)',
      '        {',
      '            writer.WriteInt16(digit);',
      '        }',
      '    }',
      '',
      `    private static ${typeRef(CS.BigInteger)} Rounded(${typeRef(CS.BigInteger)} value, ${typeRef(CS.BigInteger)} divisor)`,
      '    {',
      `        var quotient = ${bigInteger}.DivRem(value, divisor, out var remainder);`,
      '        return remainder * 2 >= divisor ? quotient + 1 : quotient;',
      '    }',
      '',
      '    // The base-10000 digits of a decimal, the first one first, without the zeros that end them.',
      `    private static ${typeRef(CS.List)}<short> Digits(decimal value, out short weight)`,
      '    {',
      `        ${typeRef(CS.Span)}<int> bits = stackalloc int[4];`,
      '        decimal.GetBits(value, bits);',
      '        var padding = (4 - (value.Scale % 4)) % 4;',
      `        var mantissa = ((((${typeRef(CS.BigInteger)})(uint)bits[2]) << 64) | (((${typeRef(CS.BigInteger)})(uint)bits[1]) << 32) | (uint)bits[0]) * ${bigInteger}.Pow(10, padding);`,
      `        var digits = new ${typeRef(CS.List)}<short>();`,
      '        while (!mantissa.IsZero)',
      '        {',
      `            mantissa = ${bigInteger}.DivRem(mantissa, 10000, out var digit);`,
      '            digits.Add((short)digit);',
      '        }',
      '',
      '        weight = (short)(digits.Count == 0 ? 0 : digits.Count - ((value.Scale + padding) / 4) - 1);',
      '        var zeros = 0;',
      '        while (zeros < digits.Count && digits[zeros] == 0)',
      '        {',
      '            zeros++;',
      '        }',
      '',
      '        digits.RemoveRange(0, zeros);',
      '        digits.Reverse();',
      '        return digits;',
      '    }',
      '}',
      '#pragma warning restore NPG9001',
    ],
  ]
}

// Npgsql maps an enum to the PostgreSQL enum type; MySQL and SQLite hold its label as text, which
// EF Core reads and writes through a converter of each enum.
function enumConverters(plan: EfCorePlan) {
  return plan.provider === 'postgresql' ? [] : plan.enums
}

/**
 * Reads the schema into what the files are written from.
 *
 * @param datamodel - The DMMF datamodel.
 * @param options - The namespace, the DbContext class name, the datasource provider and the
 *   schema as written, which is where a `view` can be told from a `model`.
 * @returns The plan the file writers take.
 */
export function planEfCore(
  datamodel: {
    readonly models: readonly DMMF.Model[]
    readonly enums: readonly DMMF.DatamodelEnum[]
    readonly indexes?: readonly DMMF.Index[]
  },
  options: {
    readonly namespace: string
    readonly context: string
    readonly provider: Provider
    readonly source?: string
  },
): EfCorePlan {
  // The `where` of a partial index is not in DMMF; it is read off the schema's text.
  const blocks = prismaBlocks(options.source ?? '')
  const whereOf = partialIndexWhere(blocks, options.provider)
  // DMMF leaves an `@ignore` field out of the model, but not out of an index that lists it: the
  // entity has no property for such an index to name, so it is left out with the field.
  const planIndexes = (model: DMMF.Model): readonly EfIndex[] => {
    const fieldNamesOf = new Set(model.fields.map((field) => field.name))
    return modelIndexes(model, datamodel.indexes ?? [])
      .filter((index) => index.fields.every((f) => fieldNamesOf.has(f.name)))
      .map((index) => {
        const where = whereOf(model, index)
        return where === undefined ? index : partialIndex(index, where)
      })
  }
  // Computed once per model: the indexes are told apart by identity.
  const indexes = new Map(datamodel.models.map((m) => [m.name, planIndexes(m)]))
  const indexesOf = (model: DMMF.Model) => indexes.get(model.name) ?? planIndexes(model)
  const schema = {
    provider: options.provider,
    models: datamodel.models,
    enums: datamodel.enums,
    views: viewNames(blocks),
    indexesOf,
    foreignKeys: foreignKeys(datamodel.models, indexesOf),
    // DMMF drops `@relation(map: "...")`, so the names it gives are read off the schema's text.
    foreignKeyNames: relationMaps(blocks),
    manyToMany: manyToManyRelations(datamodel.models),
  }
  // The value generators and converters become classes of their own, so their names join the other
  // type names — and which of them the schema needs is only known once its fields have been read.
  const preliminary = {
    ...schema,
    names: planNames(datamodel.models, datamodel.enums, [], options),
  }
  const converters = dateConverters(preliminary)
  const fileClasses = [
    ...valueGenerators(preliminary).map(([key]) => key),
    ...converters,
    ...(converters.some((key) => key.endsWith('ListConverter')) ? ['DateTimeListComparer'] : []),
    ...(hasWideNumeric(preliminary) ? ['WideNumericResolverFactory', 'WideNumericConverter'] : []),
  ].map((key) => ({ key, candidate: key }))
  const enumClasses = enumConverters(preliminary).map((e) => ({
    key: `enum:${e.name}`,
    candidate: `${pascalCase(e.name)}Converter`,
  }))
  return {
    ...schema,
    names: planNames(datamodel.models, datamodel.enums, [...fileClasses, ...enumClasses], options),
  }
}

function generatedTypes(plan: EfCorePlan) {
  return new Set([
    plan.names.context,
    ...plan.names.classes.values(),
    ...plan.names.enums.values(),
    ...plan.names.fileClasses.values(),
  ])
}

// The type a property holds when that is exactly one named type: not nullable, not a collection.
function memberType(plan: EfCorePlan, field: DMMF.Field) {
  if (field.isList || !field.isRequired) return null
  if (field.kind === 'object') {
    const target = plan.models.find((m) => m.name === field.type)
    return target === undefined ? null : generatedRef(plan.names, className(plan.names, target))
  }
  const match = /^\0T\|([^\0]+)\0$/u.exec(fieldPlan(plan, field).clr.clr)
  return match?.[1] ?? null
}

function scalarPropertyType(field: DMMF.Field, clr: ClrMapping) {
  if (field.isList) {
    return clr.isArray === true ? `${clr.clr}[]?` : `${typeRef(CS.List)}<${clr.clr}>?`
  }
  return field.isRequired ? clr.clr : `${clr.clr}?`
}

function propertyInitializer(field: DMMF.Field, clr: ClrMapping, def: DefaultPlan | null) {
  if (def?.kind === 'literal') return ` = ${def.expr};`
  if (def?.kind === 'initializer') return ` = ${nextValue(def.generator)};`
  return !field.isList && field.isRequired && !clr.isValueType ? ' = null!;' : ''
}

function entityProperty(plan: EfCorePlan, model: DMMF.Model, field: DMMF.Field) {
  const name = propertyName(plan.names, model, field.name)
  const summary = summaryLines(stripAnnotations(field.documentation), '    ')
  if (field.kind === 'object') {
    const target = plan.models.find((m) => m.name === field.type)
    const targetType =
      target === undefined
        ? typeRef(generatedRef(plan.names, field.type))
        : modelType(plan.names, target)
    if (field.isList) {
      return [
        ...summary,
        `    public virtual ${typeRef(CS.ICollection)}<${targetType}> ${name} { get; set; } = new ${typeRef(CS.List)}<${targetType}>();`,
      ]
    }
    return [
      ...summary,
      field.isRequired
        ? `    public virtual ${targetType} ${name} { get; set; } = null!;`
        : `    public virtual ${targetType}? ${name} { get; set; }`,
    ]
  }
  const { clr, def } = fieldPlan(plan, field)
  const type = scalarPropertyType(field, clr)
  const initializer = propertyInitializer(field, clr, def)
  const lines = [...summary, `    public ${type} ${name} { get; set; }${initializer}`]
  return def?.kind === 'initializer' ? withCuidV1(def.generator, lines) : lines
}

/**
 * The entity class of a model.
 *
 * @param plan - The plan.
 * @param model - The model.
 * @returns The file, as `{ fileName, code }`.
 */
export function entityFile(plan: EfCorePlan, model: DMMF.Model) {
  const name = className(plan.names, model)
  const fields = model.fields.filter((f) => f.kind !== 'unsupported')
  const body = [
    ...summaryLines(stripAnnotations(model.documentation), ''),
    `public partial class ${name}`,
    '{',
    ...joinBlocks(fields.map((f) => entityProperty(plan, model, f))),
    '}',
    '',
  ].join('\n')
  const members = new Map(
    fields.map((f) => [propertyName(plan.names, model, f.name), memberType(plan, f)]),
  )
  return {
    fileName: `${name}.cs`,
    code: renderFile(body, {
      namespace: plan.names.namespace,
      types: generatedTypes(plan),
      membersAt: () => members,
    }),
  }
}

/**
 * The C# enum of a Prisma enum. On PostgreSQL each member names its label through `[PgName]`, which
 * is how Npgsql maps it — the label is the value's `@map`, or its name; on MySQL and SQLite the
 * context file's converter of the enum holds the labels.
 *
 * @param plan - The plan.
 * @param e - The enum.
 * @returns The file, as `{ fileName, code }`.
 */
export function enumFile(plan: EfCorePlan, e: DMMF.DatamodelEnum) {
  const name = enumName(plan.names, e.name)
  const members = e.values.map((value) => [
    ...(plan.provider === 'postgresql'
      ? [`    [${typeRef(CS.PgName)}(${csharpString(value.dbName ?? value.name)})]`]
      : []),
    `    ${plan.names.enumMembers.get(e.name)?.get(value.name) ?? value.name},`,
  ])
  const body = [
    ...summaryLines(stripAnnotations(e.documentation), ''),
    `public enum ${name}`,
    '{',
    ...joinBlocks(members),
    '}',
    '',
  ].join('\n')
  return {
    fileName: `${name}.cs`,
    code: renderFile(body, {
      namespace: plan.names.namespace,
      types: generatedTypes(plan),
      membersAt: () => new Map(),
    }),
  }
}

function valueGenerationCalls(
  plan: EfCorePlan,
  def: DefaultPlan | null,
  isConventionallyGenerated: boolean,
  isShared: boolean,
) {
  if (def === null) return isConventionallyGenerated ? ['.ValueGeneratedNever()'] : []
  if (def.kind === 'autoincrement') {
    return [
      // A shared key is left to EF Core, which copies the principal's key into it.
      ...(isConventionallyGenerated || isShared ? [] : ['.ValueGeneratedOnAdd()']),
      ...(plan.provider === 'postgresql' ? ['.UseSerialColumn()'] : []),
    ]
  }
  if (def.kind === 'generated') return ['.ValueGeneratedOnAdd()']
  if (def.kind === 'generator') {
    return [`.HasValueGenerator<${plan.names.fileClasses.get(generatorKey(def.generator))}>()`]
  }
  // The property starts out holding its default, so EF Core writes whatever it holds — an explicit
  // 0 or false included — instead of leaving a CLR default to the database.
  if (def.kind === 'literal' || (def.kind === 'initializer' && def.sql !== null)) {
    return ['.ValueGeneratedNever()']
  }
  return []
}

// A lone key that is also a foreign key: a one-to-one that shares the principal's key.
function isSharedKey(
  plan: EfCorePlan,
  model: DMMF.Model,
  field: DMMF.Field,
  key: readonly string[],
) {
  return (
    key.length === 1 &&
    key[0] === field.name &&
    plan.foreignKeys.some(
      (fk) => fk.dependent === model && fk.pairs.some((pair) => pair.from === field.name),
    )
  )
}

// EF Core generates a value on insert for a lone numeric or Guid key by convention, unless the key
// is shared, which its ValueGenerationConvention leaves out.
function isGeneratedByConvention(
  field: DMMF.Field,
  clr: ClrMapping,
  key: readonly string[],
  isShared: boolean,
) {
  return (
    key.length === 1 &&
    key[0] === field.name &&
    !field.isList &&
    !isShared &&
    // A byte key is not: EF Core makes no byte column AUTO_INCREMENT.
    ['int', 'long', 'short', 'uint', 'sbyte', 'ushort', 'ulong', typeRef(CS.Guid)].includes(clr.clr)
  )
}

function columnFacets(field: DMMF.Field, clr: ClrMapping) {
  if (!field.isList) return clr.facets
  return clr.elementStoreType === null ? [] : [columnType(`${clr.elementStoreType}[]`)]
}

// Npgsql makes an integer property that is generated on insert an identity column; one the
// database fills some other way (a trigger, say) is left as the column Prisma creates.
function isTriggerFilledInteger(
  plan: EfCorePlan,
  field: DMMF.Field,
  clr: ClrMapping,
  def: DefaultPlan | null,
) {
  return (
    plan.provider === 'postgresql' &&
    def?.kind === 'generated' &&
    !field.isList &&
    ['int', 'long', 'short'].includes(clr.clr)
  )
}

function defaultValueCalls(def: DefaultPlan | null) {
  return [
    ...(def?.kind === 'literal' && def.sql === null ? [`.HasDefaultValue(${def.expr})`] : []),
    ...(def !== null && 'sql' in def && def.sql !== null
      ? [`.HasDefaultValueSql(${csharpString(def.sql)})`]
      : []),
  ]
}

function conversionCalls(plan: EfCorePlan, field: DMMF.Field, clr: ClrMapping) {
  const dateKey = dateConverter(clr, field.isList, plan.provider)
  const converter =
    dateKey ??
    (field.kind === 'enum' && plan.provider !== 'postgresql' ? `enum:${field.type}` : null)
  if (converter === null) return []
  const comparer =
    dateKey?.endsWith('ListConverter') === true
      ? `, ${plan.names.fileClasses.get('DateTimeListComparer')}`
      : ''
  return [`.HasConversion<${plan.names.fileClasses.get(converter)}${comparer}>()`]
}

function propertyConfig(
  plan: EfCorePlan,
  model: DMMF.Model,
  field: DMMF.Field,
  key: readonly string[],
) {
  const { clr, column: columnClr, def } = fieldPlan(plan, field)
  const name = propertyName(plan.names, model, field.name)
  const isShared = isSharedKey(plan, model, field, key)
  const valueGeneration = valueGenerationCalls(
    plan,
    def,
    isGeneratedByConvention(field, clr, key, isShared),
    isShared,
  )
  const facets = columnFacets(field, clr)
  const column = columnName(field)
  const calls = [
    ...valueGeneration,
    ...facets.filter((f) => !f.startsWith('.HasColumnType')),
    ...defaultValueCalls(def),
    ...conversionCalls(plan, field, clr),
    ...facets.filter((f) => f.startsWith('.HasColumnType')),
    ...(column === name ? [] : [`.HasColumnName(${csharpString(column)})`]),
    // Npgsql decides on an identity column by the type the property is stored as.
    ...(isTriggerFilledInteger(plan, field, columnClr, def)
      ? [`.Metadata.SetValueGenerationStrategy(${exprRef(CS.NpgsqlValueGenerationStrategy)}.None)`]
      : []),
  ]
  return calls.length === 0 ? [] : chain(`entity.Property(e => e.${name})`, calls, '            ')
}

/**
 * Prisma's `onDelete` as the EF Core `DeleteBehavior` that behaves the same.
 *
 * Without `onDelete`, Prisma restricts the delete of a required relation and sets an optional one
 * to null. `Restrict` and `NoAction` keep EF Core's `Restrict` / `NoAction` on a required relation,
 * where EF Core refuses the delete as the database would; on an optional relation those two have EF
 * Core set the foreign keys of the dependents it tracks to null and delete the principal anyway, so
 * `ClientNoAction` leaves the decision to the database instead — as for `SetDefault`, which EF Core
 * cannot express.
 *
 * @param onDelete - The referential action, as DMMF carries it.
 * @param isRequired - Whether the foreign key is required.
 * @returns A member of `DeleteBehavior`.
 */
export function deleteBehavior(onDelete: string | undefined, isRequired: boolean) {
  const action = onDelete ?? (isRequired ? 'Restrict' : 'SetNull')
  if (action === 'Cascade' || action === 'SetNull') return action
  if (isRequired && (action === 'Restrict' || action === 'NoAction')) return action
  return 'ClientNoAction'
}

function relationConfig(plan: EfCorePlan, fk: ForeignKey) {
  const names = plan.names
  const dependentProperty = (field: string) => propertyName(names, fk.dependent, field)
  const isOneToOne = fk.inverse !== undefined && !fk.inverse.isList
  const withCall = `.With${isOneToOne ? 'One' : 'Many'}(${
    fk.inverse === undefined ? '' : `p => p.${propertyName(names, fk.principal, fk.inverse.name)}`
  })`
  const dependentFields = new Map(fk.dependent.fields.map((f) => [f.name, f]))
  const isRequired = fk.pairs.every((pair) => dependentFields.get(pair.from)?.isRequired === true)
  const principalKey =
    fk.alternateKey === null
      ? []
      : [
          `.HasPrincipalKey${isOneToOne ? `<${modelType(names, fk.principal)}>` : ''}(${keyLambda(
            'p',
            fk.pairs.map((pair) => propertyName(names, fk.principal, pair.to)),
          )})`,
        ]
  // `@relation(map: "...")` names the constraint; without it, Prisma names it after the columns in
  // the order `fields` lists them.
  const constraint =
    plan.foreignKeyNames.get(`${fk.dependent.name}.${fk.navigation.name}`) ??
    prismaConstraintName(
      [
        tableName(fk.dependent),
        ...(fk.navigation.relationFromFields ?? []).map((from) => {
          const field = dependentFields.get(from)
          return field === undefined ? from : columnName(field)
        }),
      ].join('_'),
      '_fkey',
    )
  const calls = [
    ...principalKey,
    `.HasForeignKey${isOneToOne ? `<${modelType(names, fk.dependent)}>` : ''}(${keyLambda(
      'd',
      fk.pairs.map((pair) => dependentProperty(pair.from)),
    )})`,
    `.OnDelete(${exprRef(CS.DeleteBehavior)}.${deleteBehavior(fk.navigation.relationOnDelete, isRequired)})`,
    `.HasConstraintName(${csharpString(constraint)})`,
  ]
  return [
    `            entity.HasOne(d => d.${dependentProperty(fk.navigation.name)})${withCall}`,
    ...calls.map(
      (call, index) => `                ${call}${index === calls.length - 1 ? ';' : ''}`,
    ),
  ]
}

function manyToManyConfig(plan: EfCorePlan, m2m: ManyToMany) {
  const names = plan.names
  const table = prismaConstraintName(`_${m2m.relationName}`, '')
  const joinName = (suffix: string) => csharpString(prismaConstraintName(table, suffix))
  const cascade = `${exprRef(CS.DeleteBehavior)}.Cascade`
  const toTable =
    m2m.a.model.schema !== null
      ? `j.ToTable(${csharpString(table)}, ${csharpString(m2m.a.model.schema)});`
      : `j.ToTable(${csharpString(table)});`
  return [
    `            entity.HasMany(d => d.${propertyName(names, m2m.a.model, m2m.a.field.name)}).WithMany(p => p.${propertyName(names, m2m.b.model, m2m.b.field.name)})`,
    `                .UsingEntity<${typeRef(CS.Dictionary)}<string, object>>(`,
    `                    ${csharpString(table)},`,
    `                    r => r.HasOne<${modelType(names, m2m.b.model)}>().WithMany()`,
    '                        .HasForeignKey("B")',
    `                        .OnDelete(${cascade})`,
    `                        .HasConstraintName(${joinName('_B_fkey')}),`,
    `                    l => l.HasOne<${modelType(names, m2m.a.model)}>().WithMany()`,
    '                        .HasForeignKey("A")',
    `                        .OnDelete(${cascade})`,
    `                        .HasConstraintName(${joinName('_A_fkey')}),`,
    '                    j =>',
    '                    {',
    `                        j.HasKey("A", "B").HasName(${joinName('_AB_pkey')});`,
    `                        ${toTable}`,
    `                        j.HasIndex(new[] { "B" }, ${joinName('_B_index')});`,
    '                    });',
  ]
}

// MySQL indexes a TEXT or BLOB column, and a column given a `length:`, by a prefix of it, which
// Pomelo's HasPrefixLength (and its EF Core 10+ fork Microting's) writes: one length a column, 0 for
// the whole of one. A `length:` that covers the whole column writes none (indexPrefix).
function prefixLengthCalls(plan: EfCorePlan, model: DMMF.Model, index: IndexInfo) {
  if (plan.provider !== 'mysql') return []
  const lengths = index.fields.map((f) => indexPrefix(model, f) ?? 0)
  return lengths.some((length) => length > 0) ? [`.HasPrefixLength(${lengths.join(', ')})`] : []
}

function indexConfig(plan: EfCorePlan, model: DMMF.Model, index: EfIndex, isAlternateKey: boolean) {
  const properties = fieldNames(index).map((f) => propertyName(plan.names, model, f))
  const name = csharpString(indexName(model, index))
  if (isAlternateKey) {
    return chain(
      `entity.HasAlternateKey(${keyLambda('e', properties)})`,
      [`.HasName(${name})`, ...prefixLengthCalls(plan, model, index)],
      '            ',
    )
  }
  const descending = index.fields.map((f) => f.sortOrder === 'desc')
  // An index method and operator classes are Npgsql's; Prisma takes them only on PostgreSQL.
  const isPostgres = plan.provider === 'postgresql'
  const method =
    index.algorithm === undefined || !isPostgres ? undefined : INDEX_METHODS[index.algorithm]
  // Npgsql writes no operator class for a column given an empty one: that column keeps the default.
  const fieldByName = new Map(model.fields.map((mf) => [mf.name, mf]))
  const operators = index.fields.map((f) =>
    f.operatorClass === undefined || !isPostgres
      ? ''
      : operatorClassName(f.operatorClass, fieldByName.get(f.name)?.nativeType?.[0]),
  )
  const calls = [
    ...(index.type === 'unique' ? ['.IsUnique()'] : []),
    ...(descending.includes(true) ? [`.IsDescending(${descending.join(', ')})`] : []),
    ...prefixLengthCalls(plan, model, index),
    ...(method === undefined ? [] : [`.HasMethod(${csharpString(method)})`]),
    ...(operators.some((operator) => operator !== '')
      ? [`.HasOperators(${operators.map((operator) => csharpString(operator)).join(', ')})`]
      : []),
    // A partial index: EF Core writes the filter after WHERE as given.
    ...(index.where === undefined ? [] : [`.HasFilter(${csharpString(index.where)})`]),
  ]
  return chain(`entity.HasIndex(${keyLambda('e', properties)}, ${name})`, calls, '            ')
}

// The same key for the same set of fields, whatever order they are listed in.
function fieldSetKey(fields: readonly string[]) {
  return fields.toSorted().join('\0')
}

function entityConfig(plan: EfCorePlan, model: DMMF.Model) {
  const names = plan.names
  const indexes = plan.indexesOf(model)
  const key = entityKey(model, keyIndexes(indexes))
  const keyFields = key === null ? [] : fieldNames(key)
  const keyLine =
    key === null
      ? ['            entity.HasNoKey();']
      : chain(
          `entity.HasKey(${keyLambda(
            'e',
            keyFields.map((f) => propertyName(names, model, f)),
          )})`,
          [
            `.HasName(${csharpString(indexName(model, key))})`,
            ...prefixLengthCalls(plan, model, key),
          ],
          '            ',
        )
  // A view is the database's own: mapped with ToView, the entity has no table for EnsureCreated or
  // a migration to create.
  const mapTo = plan.views.has(model.name) ? 'ToView' : 'ToTable'
  const table =
    model.schema !== null
      ? `            entity.${mapTo}(${csharpString(tableName(model))}, ${csharpString(model.schema)});`
      : `            entity.${mapTo}(${csharpString(tableName(model))});`
  // A unique criterion another model's foreign key references is an alternate key to EF Core,
  // which enforces it with a unique constraint of that name in place of the unique index.
  const referencedKeys = new Set(
    plan.foreignKeys.flatMap((fk) =>
      fk.principal === model && fk.alternateKey !== null
        ? [fieldSetKey(fieldNames(fk.alternateKey))]
        : [],
    ),
  )
  const indexBlocks = indexes
    .filter((index) => (index.type === 'unique' || index.type === 'normal') && index !== key)
    .map((index) =>
      indexConfig(
        plan,
        model,
        index,
        index.type === 'unique' &&
          index.where === undefined &&
          referencedKeys.has(fieldSetKey(fieldNames(index))),
      ),
    )
  return [
    `        modelBuilder.Entity<${modelType(names, model)}>(entity =>`,
    '        {',
    ...joinBlocks([
      keyLine,
      [table],
      ...indexBlocks,
      scalarFields(model).flatMap((field) => propertyConfig(plan, model, field, keyFields)),
      ...plan.foreignKeys
        .filter((fk) => fk.dependent === model)
        .map((fk) => relationConfig(plan, fk)),
      ...plan.manyToMany
        .filter((m2m) => m2m.a.model === model)
        .map((m2m) => manyToManyConfig(plan, m2m)),
    ]),
    '        });',
  ]
}

// A DateTime is written through its column's converter, which takes the UTC instant as it is.
function updatedAtValue(clr: ClrMapping) {
  if (clr.temporal === 'date') return `${exprRef(CS.DateOnly)}.FromDateTime(now)`
  if (clr.temporal === 'time') return `${exprRef(CS.TimeOnly)}.FromDateTime(now)`
  if (clr.temporal === 'timetz') return `new ${typeRef(CS.DateTimeOffset)}(now)`
  return 'now'
}

// Prisma sets an @updatedAt field on every write of the row, unless the write sets it.
function stampUpdatedAt(plan: EfCorePlan) {
  const state = exprRef(CS.EntityState)
  const blocks = plan.models.flatMap((model) => {
    const fields = scalarFields(model).filter((field) => field.isUpdatedAt === true)
    if (fields.length === 0) return []
    const stamps = fields.map((field) => {
      const name = propertyName(plan.names, model, field.name)
      return [
        `            if ((entry.State == ${state}.Added && entry.Entity.${name} == default)`,
        `                || (entry.State == ${state}.Modified && !entry.Property(e => e.${name}).IsModified))`,
        '            {',
        `                entry.Entity.${name} = ${updatedAtValue(fieldPlan(plan, field).clr)};`,
        '            }',
      ]
    })
    return [
      [
        `        foreach (var entry in ChangeTracker.Entries<${modelType(plan.names, model)}>())`,
        '        {',
        ...joinBlocks(stamps),
        '        }',
      ],
    ]
  })
  if (blocks.length === 0) return []
  return [
    '    public override int SaveChanges(bool acceptAllChangesOnSuccess)',
    '    {',
    '        StampUpdatedAt();',
    '        return base.SaveChanges(acceptAllChangesOnSuccess);',
    '    }',
    '',
    `    public override ${typeRef(CS.Task)}<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, ${typeRef(CS.CancellationToken)} cancellationToken = default)`,
    '    {',
    '        StampUpdatedAt();',
    '        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);',
    '    }',
    '',
    '    private void StampUpdatedAt()',
    '    {',
    `        var now = ${exprRef(CS.DateTime)}.UtcNow;`,
    ...joinBlocks(blocks),
    '    }',
  ]
}

function nextValue(generator: ValueGeneratorKind) {
  if (generator.kind === 'uuid') {
    const guid = `${exprRef(CS.Guid)}.${generator.version === 7 ? 'CreateVersion7' : 'NewGuid'}()`
    return generator.clr === 'Guid' ? guid : `${guid}.ToString()`
  }
  if (generator.kind === 'ulid') return `${exprRef(CS.Ulid)}.NewUlid().ToString()`
  if (generator.kind === 'cuid') {
    return generator.version === 2
      ? `new ${typeRef(CS.Cuid2)}().ToString()`
      : `${exprRef(CS.Cuid)}.NewCuid().ToString()`
  }
  if (generator.kind === 'now') {
    const now = `${exprRef(CS.DateTime)}.UtcNow`
    return generator.clr === 'DateTime' ? now : `${exprRef(CS[generator.clr])}.FromDateTime(${now})`
  }
  // Nano ID's alphabet: the 64 URL-safe characters, drawn from a cryptographic source.
  return `${exprRef(CS.RandomNumberGenerator)}.GetString("_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", ${generator.size})`
}

// Prisma's cuid() is CUID v1, which cuid.net marks obsolete in favour of CUID2.
function withCuidV1(generator: ValueGeneratorKind, lines: readonly string[]) {
  return generator.kind === 'cuid' && generator.version === 1
    ? ['#pragma warning disable VISLIB0001', ...lines, '#pragma warning restore VISLIB0001']
    : lines
}

function generatorValueType(generator: ValueGeneratorKind) {
  if (generator.kind === 'now') return typeRef(CS[generator.clr])
  return generator.kind === 'uuid' && generator.clr === 'Guid' ? typeRef(CS.Guid) : 'string'
}

function generatorClass(name: string, generator: ValueGeneratorKind) {
  const valueType = generatorValueType(generator)
  const next = nextValue(generator)
  const nextLine = `    public override ${valueType} Next(${typeRef(CS.EntityEntry)} entry) => ${next};`
  return [
    `file sealed class ${name} : ${typeRef(CS.ValueGenerator)}<${valueType}>`,
    '{',
    '    public override bool GeneratesTemporaryValues => false;',
    '',
    ...withCuidV1(generator, [nextLine]),
    '}',
  ]
}

// A DateTime as the instant it names in UTC: a local one converted, any other taken as UTC.
function localToUtc(value: string) {
  return `${value}.Kind == ${exprRef(CS.DateTimeKind)}.Local ? ${value}.ToUniversalTime() : ${value}`
}

// The value's type, the column's, and each direction of a `dateConverter` class.
function dateConversion(key: string) {
  const dateTime = exprRef(CS.DateTime)
  const kind = exprRef(CS.DateTimeKind)
  const dateTimeList = `${typeRef(CS.List)}<${typeRef(CS.DateTime)}>`
  switch (key) {
    case 'UtcClockConverter':
      return [
        typeRef(CS.DateTime),
        typeRef(CS.DateTime),
        `v => ${dateTime}.SpecifyKind(${localToUtc('v')}, ${kind}.Unspecified)`,
        `v => ${dateTime}.SpecifyKind(v, ${kind}.Utc)`,
      ] as const
    case 'UtcConverter':
      return [
        typeRef(CS.DateTime),
        typeRef(CS.DateTime),
        `v => ${dateTime}.SpecifyKind(${localToUtc('v')}, ${kind}.Utc)`,
        'v => v',
      ] as const
    case 'UtcTextConverter': {
      const culture = `${exprRef(CS.CultureInfo)}.InvariantCulture`
      const styles = exprRef(CS.DateTimeStyles)
      return [
        typeRef(CS.DateTime),
        'string',
        `v => (${localToUtc('v')}).ToString(${csharpString("yyyy-MM-dd'T'HH:mm:ss.fff'+00:00'")}, ${culture})`,
        `v => ${dateTime}.Parse(v, ${culture}, ${styles}.AdjustToUniversal | ${styles}.AssumeUniversal)`,
      ] as const
    }
    case 'UtcClockListConverter':
      return [
        dateTimeList,
        dateTimeList,
        `v => v.Select(d => ${dateTime}.SpecifyKind(${localToUtc('d')}, ${kind}.Unspecified)).ToList()`,
        `v => v.Select(d => ${dateTime}.SpecifyKind(d, ${kind}.Utc)).ToList()`,
      ] as const
    case 'UtcListConverter':
      return [
        dateTimeList,
        dateTimeList,
        `v => v.Select(d => ${dateTime}.SpecifyKind(${localToUtc('d')}, ${kind}.Utc)).ToList()`,
        'v => v',
      ] as const
    case 'DateOnlyDateTimeConverter':
      return [
        typeRef(CS.DateOnly),
        typeRef(CS.DateTime),
        `v => v.ToDateTime(${exprRef(CS.TimeOnly)}.MinValue)`,
        `v => ${exprRef(CS.DateOnly)}.FromDateTime(v)`,
      ] as const
    default:
      return [
        typeRef(CS.TimeOnly),
        typeRef(CS.TimeSpan),
        'v => v.ToTimeSpan()',
        `v => ${exprRef(CS.TimeOnly)}.FromTimeSpan(v)`,
      ] as const
  }
}

// A class that only hands its base the expressions it is built from.
function fileClass(name: string, base: string, args: readonly string[]) {
  return [
    `file sealed class ${name} : ${base}`,
    '{',
    `    public ${name}()`,
    `        : base(${args.join(', ')})`,
    '    {',
    '    }',
    '}',
  ]
}

// An enum as the label Prisma stores, the value's `@map` or its name; any other text is left to
// Enum.Parse, which fails on one that names no member.
function enumConverter(plan: EfCorePlan, name: string, e: DMMF.DatamodelEnum) {
  const enumType = generatedRef(plan.names, enumName(plan.names, e.name))
  const members = e.values.map((value) => ({
    member: `${exprRef(enumType)}.${plan.names.enumMembers.get(e.name)?.get(value.name) ?? value.name}`,
    label: csharpString(value.dbName ?? value.name),
  }))
  const toLabel = members.map(({ member, label }) => `v == ${member} ? ${label} : `).join('')
  const fromLabel = members.map(({ member, label }) => `v == ${label} ? ${member} : `).join('')
  return fileClass(name, `${typeRef(CS.ValueConverter)}<${typeRef(enumType)}, string>`, [
    `v => ${toLabel}v.ToString()`,
    `v => ${fromLabel}${exprRef(CS.Enum)}.Parse<${typeRef(enumType)}>(v)`,
  ])
}

/**
 * The DbContext: a DbSet per model, the Fluent API mapping of every model onto the tables Prisma
 * Migrate creates, the enum mappings Npgsql needs (converters to the labels on MySQL and SQLite),
 * `@updatedAt`, the value generators of `uuid()`, `ulid()`, `cuid()`, `nanoid()` and `now()`, and
 * the converters that store a date or time as Prisma Client does.
 *
 * @param plan - The plan.
 * @returns The file, as `{ fileName, code }`.
 */
export function contextFile(plan: EfCorePlan) {
  const names = plan.names
  const context = names.context
  const enumType = (e: DMMF.DatamodelEnum) => typeRef(generatedRef(names, enumName(names, e.name)))
  // EF Core rejects an OnConfiguring that changes the options of a pooled context
  // (AddDbContextPool), so the enum mappings Npgsql needs are handed to the code that configures it.
  const fileClassName = (key: string) => names.fileClasses.get(key) ?? key
  // The same two methods hand Npgsql the converter of a numeric System.Decimal cannot hold as it
  // is (see `wideNumericClasses`), so the code that already passes MapEnums reads such a column.
  const wideNumeric = hasWideNumeric(plan)
  const mapEnums = (parameter: string, type: string, numeric: readonly string[]) => [
    `    public static void MapEnums(${typeRef(type)} ${parameter})`,
    '    {',
    ...plan.enums.map(
      (e) => `        ${parameter}.MapEnum<${enumType(e)}>(${csharpString(e.dbName ?? e.name)});`,
    ),
    ...(wideNumeric ? numeric : []),
    '    }',
  ]
  const addResolver = (indent: string) => [
    '#pragma warning disable NPG9001',
    `${indent}dataSource.AddTypeInfoResolverFactory(new ${fileClassName('WideNumericResolverFactory')}());`,
    '#pragma warning restore NPG9001',
  ]
  const numericComment =
    '        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.'
  const isPostgres = plan.provider === 'postgresql'
  const enumMappings = isPostgres
    ? [
        // EF Core builds the data source itself only from a connection string, and refuses
        // ConfigureDataSource beside an NpgsqlDataSource the caller built — that one is configured
        // with the other MapEnums.
        ...mapEnums('npgsql', CS.NpgsqlDbContextOptionsBuilder, [
          numericComment,
          '        // An NpgsqlDataSource passed to UseNpgsql is given the converter by the other MapEnums.',
          `        foreach (var extension in ((${typeRef(CS.IRelationalDbContextOptionsBuilderInfrastructure)})npgsql).OptionsBuilder.Options.Extensions)`,
          '        {',
          `            if (extension is ${typeRef(CS.RelationalOptionsExtension)} { ConnectionString: not null })`,
          '            {',
          '                npgsql.ConfigureDataSource(dataSource =>',
          '                {',
          ...addResolver('                    '),
          '                });',
          '            }',
          '        }',
        ]),
        '',
        ...mapEnums('dataSource', CS.NpgsqlDataSourceBuilder, [
          numericComment,
          ...addResolver('        '),
        ]),
        '',
      ]
    : []
  const updatedAt = stampUpdatedAt(plan)
  const classBody = [
    `public partial class ${context} : ${typeRef(CS.DbContext)}`,
    '{',
    `    public ${context}(${typeRef(CS.DbContextOptions)}<${context}> options)`,
    '        : base(options)',
    '    {',
    '    }',
    '',
    ...plan.models.flatMap((model) => [
      `    public virtual ${typeRef(CS.DbSet)}<${modelType(names, model)}> ${names.dbSets.get(model.name) ?? model.name} { get; set; }`,
      '',
    ]),
    ...enumMappings,
    // Prisma creates no index for a foreign key of its own accord; the indexes the schema declares
    // are mapped below.
    `    protected override void ConfigureConventions(${typeRef(CS.ModelConfigurationBuilder)} configurationBuilder)`,
    '    {',
    `        configurationBuilder.Conventions.Remove<${typeRef(CS.ForeignKeyIndexConvention)}>();`,
    '        ConfigureConventionsPartial(configurationBuilder);',
    '    }',
    '',
    `    partial void ConfigureConventionsPartial(${typeRef(CS.ModelConfigurationBuilder)} configurationBuilder);`,
    '',
    `    protected override void OnModelCreating(${typeRef(CS.ModelBuilder)} modelBuilder)`,
    '    {',
    ...joinBlocks([
      // MapEnum alone creates each type with its labels sorted, while PostgreSQL orders enum values
      // as they are declared; this states Prisma's declaration order.
      isPostgres
        ? plan.enums.map(
            (e) =>
              `        modelBuilder.HasPostgresEnum<${enumType(e)}>(name: ${csharpString(e.dbName ?? e.name)});`,
          )
        : [],
      ...plan.models.map((model) => entityConfig(plan, model)),
      ['        OnModelCreatingPartial(modelBuilder);'],
    ]),
    '    }',
    '',
    `    partial void OnModelCreatingPartial(${typeRef(CS.ModelBuilder)} modelBuilder);`,
    ...(updatedAt.length > 0 ? ['', ...updatedAt] : []),
    '}',
    '',
  ].join('\n')
  const converters = dateConverters(plan)
  const lists = converters.some((key) => key.endsWith('ListConverter'))
  const fileClasses = [
    ...valueGenerators(plan).map(([key, generator]) =>
      generatorClass(fileClassName(key), generator),
    ),
    ...converters.map((key) => {
      const [value, column, toColumn, fromColumn] = dateConversion(key)
      return fileClass(fileClassName(key), `${typeRef(CS.ValueConverter)}<${value}, ${column}>`, [
        toColumn,
        fromColumn,
      ])
    }),
    // A list of DateTime compared, hashed and copied element by element, as EF Core does a list
    // it converts nothing of.
    ...(lists
      ? [
          fileClass(
            fileClassName('DateTimeListComparer'),
            `${typeRef(CS.ValueComparer)}<${typeRef(CS.List)}<${typeRef(CS.DateTime)}>>`,
            [
              '(l, r) => l == null ? r == null : r != null && l.SequenceEqual(r)',
              `v => v.Aggregate(0, (h, d) => ${exprRef(CS.HashCode)}.Combine(h, d))`,
              'v => v.ToList()',
            ],
          ),
        ]
      : []),
    ...(wideNumeric
      ? wideNumericClasses(
          fileClassName('WideNumericResolverFactory'),
          fileClassName('WideNumericConverter'),
        )
      : []),
    ...enumConverters(plan).map((e) => enumConverter(plan, fileClassName(`enum:${e.name}`), e)),
  ].map((lines) => lines.join('\n'))
  const body = fileClasses.length > 0 ? `${classBody}\n${fileClasses.join('\n\n')}\n` : classBody
  const contextMembers = new Map(
    [...names.dbSets.values(), ...DB_CONTEXT_MEMBERS, ...GENERATED_CONTEXT_MEMBERS].map(
      (member) => [member, null] as const,
    ),
  )
  return {
    fileName: `${context}.cs`,
    code: renderFile(body, {
      namespace: names.namespace,
      types: generatedTypes(plan),
      // The extension methods — UseNpgsql, HasPostgresEnum, ToTable, HasColumnType, ... — live in
      // this namespace, whether or not a type from it is named here.
      // Select, ToList and the rest of LINQ, for a converter of a list.
      // CreateInfo, which the numeric resolver calls, is an extension method of Npgsql.Internal.
      usings: [
        'Microsoft.EntityFrameworkCore',
        ...(lists ? ['System.Linq'] : []),
        ...(wideNumeric ? ['Npgsql.Internal'] : []),
      ],
      membersAt: (offset) => (offset < classBody.length ? contextMembers : new Map()),
    }),
  }
}
