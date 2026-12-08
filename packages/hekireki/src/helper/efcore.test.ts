import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  contextFile,
  deleteBehavior,
  entityFile,
  enumFile,
  isCSharpIdentifier,
  isCSharpTypeName,
  planEfCore,
} from './efcore.js'

const DEFAULT_OPTIONS: Parameters<typeof planEfCore>[1] = {
  namespace: 'Models',
  context: 'AppDbContext',
  provider: 'postgresql',
}

function fixture(schema: string, options = DEFAULT_OPTIONS) {
  const result = getDMMF({ datamodel: [['schema.prisma', schema]] })
  if ('type' in result) throw new Error(result.error.message)
  return { datamodel: result.datamodel, plan: planEfCore(result.datamodel, options) }
}

function model(datamodel: DMMF.Datamodel, name: string) {
  const found = datamodel.models.find((m) => m.name === name)
  if (found === undefined) throw new Error(`no model ${name}`)
  return found
}

function enumOf(datamodel: DMMF.Datamodel, name: string) {
  const found = datamodel.enums.find((e) => e.name === name)
  if (found === undefined) throw new Error(`no enum ${name}`)
  return found
}

// The classes the context file ends with when a column is a numeric of more than 28 decimal
// places: the resolver factory MapEnums hands Npgsql, and its converter.
const WIDE_NUMERIC_CLASSES = `#pragma warning disable NPG9001
file sealed class WideNumericResolverFactory : PgTypeInfoResolverFactory
{
    public override IPgTypeInfoResolver CreateResolver() => new Resolver(false);

    public override IPgTypeInfoResolver CreateArrayResolver() => new Resolver(true);

    private sealed class Resolver : IPgTypeInfoResolver
    {
        private readonly TypeInfoMappingCollection _mappings = new();

        public Resolver(bool arrays)
        {
            _mappings.AddStructType<decimal>("pg_catalog.numeric", static (options, mapping, _) => mapping.CreateInfo(options, new WideNumericConverter()), isDefault: true);
            if (arrays)
            {
                _mappings.AddStructArrayType<decimal>("pg_catalog.numeric");
            }
        }

        public PgTypeInfo? GetTypeInfo(Type? type, DataTypeName? dataTypeName, PgSerializerOptions options) => _mappings.Find(type, dataTypeName, options);
    }
}

file sealed class WideNumericConverter : PgBufferedConverter<decimal>
{
    // The largest 96-bit integer, which is what a decimal holds its digits in.
    private static readonly BigInteger MaxMantissa = (BigInteger.One << 96) - 1;

    public override bool CanConvert(DataFormat format, out BufferRequirements bufferRequirements)
    {
        bufferRequirements = BufferRequirements.Value;
        return format is DataFormat.Binary;
    }

    public override Size GetSize(SizeContext context, decimal value, ref object? writeState) => 8 + (2 * Digits(value, out _).Count);

    // A numeric on the wire: the number of base-10000 digits, the weight of the first of them, the
    // sign, the number of decimal places the value is shown with, and the digits.
    protected override decimal ReadCore(PgReader reader)
    {
        var count = reader.ReadInt16();
        var weight = reader.ReadInt16();
        var sign = reader.ReadUInt16();
        var scale = Math.Min((int)reader.ReadInt16(), 28);
        if (sign is not (0x0000 or 0x4000))
        {
            throw new InvalidCastException("Numeric NaN and Infinity are not supported by System.Decimal");
        }

        var mantissa = BigInteger.Zero;
        for (var i = 0; i < count; i++)
        {
            mantissa = (mantissa * 10000) + reader.ReadInt16();
        }

        // The value as an integer of that many decimal places, rounded half up where it has more.
        var shift = ((weight + 1 - count) * 4) + scale;
        mantissa = shift >= 0 ? mantissa * BigInteger.Pow(10, shift) : Rounded(mantissa, BigInteger.Pow(10, -shift));
        while (mantissa > MaxMantissa && scale > 0)
        {
            mantissa = Rounded(mantissa, 10);
            scale--;
        }

        if (mantissa > MaxMantissa)
        {
            throw new OverflowException("Numeric value does not fit in a System.Decimal");
        }

        return new decimal((int)(uint)(mantissa & uint.MaxValue), (int)(uint)((mantissa >> 32) & uint.MaxValue), (int)(uint)(mantissa >> 64), sign == 0x4000, (byte)scale);
    }

    protected override void WriteCore(PgWriter writer, decimal value)
    {
        var digits = Digits(value, out var weight);
        writer.WriteInt16((short)digits.Count);
        writer.WriteInt16(weight);
        writer.WriteInt16((short)(value < 0 ? 0x4000 : 0x0000));
        writer.WriteInt16((short)value.Scale);
        foreach (var digit in digits)
        {
            writer.WriteInt16(digit);
        }
    }

    private static BigInteger Rounded(BigInteger value, BigInteger divisor)
    {
        var quotient = BigInteger.DivRem(value, divisor, out var remainder);
        return remainder * 2 >= divisor ? quotient + 1 : quotient;
    }

    // The base-10000 digits of a decimal, the first one first, without the zeros that end them.
    private static List<short> Digits(decimal value, out short weight)
    {
        Span<int> bits = stackalloc int[4];
        decimal.GetBits(value, bits);
        var padding = (4 - (value.Scale % 4)) % 4;
        var mantissa = ((((BigInteger)(uint)bits[2]) << 64) | (((BigInteger)(uint)bits[1]) << 32) | (uint)bits[0]) * BigInteger.Pow(10, padding);
        var digits = new List<short>();
        while (!mantissa.IsZero)
        {
            mantissa = BigInteger.DivRem(mantissa, 10000, out var digit);
            digits.Add((short)digit);
        }

        weight = (short)(digits.Count == 0 ? 0 : digits.Count - ((value.Scale + padding) / 4) - 1);
        var zeros = 0;
        while (zeros < digits.Count && digits[zeros] == 0)
        {
            zeros++;
        }

        digits.RemoveRange(0, zeros);
        digits.Reverse();
        return digits;
    }
}
#pragma warning restore NPG9001`

describe('isCSharpIdentifier', () => {
  it.each(['Models', 'My', '_private', 'App1', 'AppDbContext'])('accepts %s', (name) => {
    expect(isCSharpIdentifier(name)).toBe(true)
  })

  it.each(['', '1App', 'My-App', 'My.App', 'class', 'namespace', 'Café', 'a b'])(
    'rejects %j',
    (name) => {
      expect(isCSharpIdentifier(name)).toBe(false)
    },
  )
})

describe('isCSharpTypeName', () => {
  it.each(['AppDbContext', 'Db', 'db1', 'd_b'])('accepts %s', (name) => {
    expect(isCSharpTypeName(name)).toBe(true)
  })

  it.each(['db', 'record', 'file', 'required', 'scoped', 'class', 'App Context'])(
    'rejects %j',
    (name) => {
      expect(isCSharpTypeName(name)).toBe(false)
    },
  )
})

describe('deleteBehavior', () => {
  it.each([
    ['Cascade', true, 'Cascade'],
    ['Cascade', false, 'Cascade'],
    ['SetNull', false, 'SetNull'],
    ['Restrict', true, 'Restrict'],
    ['Restrict', false, 'ClientNoAction'],
    ['NoAction', true, 'NoAction'],
    ['NoAction', false, 'ClientNoAction'],
    ['SetDefault', true, 'ClientNoAction'],
    ['SetDefault', false, 'ClientNoAction'],
    [undefined, true, 'Restrict'],
    [undefined, false, 'SetNull'],
  ] as const)(
    'maps onDelete %s on a required=%s relation to %s',
    (onDelete, isRequired, expected) => {
      expect(deleteBehavior(onDelete, isRequired)).toBe(expected)
    },
  )
})

// Every expected name is what Prisma Migrate writes for the operator class in the index DDL.
const TYPES = `datasource db {
  provider = "postgresql"
}

model Scalars {
  id       String    @id
  int      Int
  bigInt   BigInt
  float    Float
  decimal  Decimal
  boolean  Boolean
  dateTime DateTime
  json     Json
  bytes    Bytes
  maybe    String?
  count    Int?
  list     String[]
  when     DateTime[]
  amounts  Decimal[]
  docs     Json[]
}

model Natives {
  id        String   @id @db.Uuid
  text      String   @db.Text
  citext    String   @db.Citext
  varchar   String   @db.VarChar(32)
  anyLength String   @db.VarChar
  char      String   @db.Char(3)
  oneChar   String   @db.Char
  xml       String   @db.Xml
  inet      String?  @db.Inet
  bit       String   @db.Bit(8)
  bit1      String   @db.Bit
  varbit    String   @db.VarBit(16)
  varbitAny String   @db.VarBit
  small     Int      @db.SmallInt
  integer   Int      @db.Integer
  oid       Int      @db.Oid
  big       BigInt   @db.BigInt
  real      Float    @db.Real
  double    Float    @db.DoublePrecision
  money     Decimal  @db.Money
  exact     Decimal  @db.Decimal(10, 2)
  numeric   Decimal  @db.Decimal
  stamp     DateTime @db.Timestamp(0)
  stampAny  DateTime @db.Timestamp
  zoned     DateTime @db.Timestamptz(6)
  zonedAny  DateTime @db.Timestamptz
  day       DateTime @db.Date
  clock     DateTime @db.Time(3)
  clockAny  DateTime @db.Time
  clockTz   DateTime @db.Timetz(3)
  clockTzAny DateTime? @db.Timetz
  json      Json     @db.Json
  jsonb     Json     @db.JsonB
  bytea     Bytes    @db.ByteA
  bool      Boolean  @db.Boolean
  names     String[] @db.VarChar(20)
  ids       String[] @db.Uuid
  days      DateTime[] @db.Date
}
`

const DEFAULTS = `datasource db {
  provider = "postgresql"
}

model Literal {
  id       Int      @id @default(autoincrement())
  text     String   @default("say \\"hi\\"\\n\\tC:\\\\path")
  int      Int      @default(-7)
  small    Int      @default(-1) @db.SmallInt
  oid      Int      @default(7) @db.Oid
  big      BigInt   @default(9007199254740993)
  float    Float    @default(1)
  real     Float    @default(2.5) @db.Real
  decimal  Decimal  @default(0.1)
  boolean  Boolean  @default(true)
  json     Json     @default("{\\"a\\":[1]}")
  bytes    Bytes    @default("aGk=")
  guid     String   @default("8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c") @db.Uuid
  maybe    String?  @default("x")
  tags     String[] @default(["a", "b"])
  none     Int[]    @default([])
  stamp    DateTime @default("2020-01-01T12:34:56.123456+09:00")
  zoned    DateTime @default("2020-01-01T12:34:56.123456+09:00") @db.Timestamptz(6)
  day      DateTime @default("2020-01-01T23:00:00-05:00") @db.Date
  clock    DateTime @default("2020-01-01T08:09:10.5Z") @db.Time(3)
  clockTz  DateTime @default("2020-01-01T08:09:10Z") @db.Timetz
  stamps   DateTime[] @default(["2020-01-01T00:00:00+09:00"])
  bits     String   @default("101") @db.VarBit
}

model Generated {
  id      String   @id @default(uuid(7))
  v4      String   @default(uuid())
  guid    String   @default(uuid()) @db.Uuid
  guid7   String   @default(uuid(7)) @db.Uuid
  ulid    String   @default(ulid())
  cuid    String   @default(cuid())
  cuid2   String?  @default(cuid(2))
  nano    String   @default(nanoid())
  nano8   String   @default(nanoid(8))
  created DateTime @default(now())
  sql     String   @default(dbgenerated("md5(random()::text)"))
  trigger Int?     @default(dbgenerated())
  label   String?  @default(dbgenerated())
  serial  Int      @default(autoincrement())
}

model Counter {
  seq  Int    @default(autoincrement())
  book String

  @@id([book, seq])
}

model Plain {
  id   Int    @id
  guid String @unique @db.Uuid
}
`

const ENUMS = `datasource db {
  provider = "postgresql"
}

enum Status {
  ACTIVE
  PENDING_REVIEW
}

enum Level {
  FOO_BAR
  FooBar  @map("foo-bar")

  @@map("level")
}

model Ticket {
  id       Int      @id
  status   Status   @default(PENDING_REVIEW)
  level    Level?   @default(FooBar)
  levels   Level[]  @default([FOO_BAR])
}

model Shadow {
  id     Int    @id
  status Level  @default(FOO_BAR)
  mood   Status @default(ACTIVE)
}
`

const UPDATED_AT = `datasource db {
  provider = "postgresql"
}

model Stamped {
  id      Int       @id
  plain   DateTime  @updatedAt
  zoned   DateTime  @updatedAt @db.Timestamptz(3)
  day     DateTime? @updatedAt @db.Date
  clock   DateTime  @updatedAt @db.Time
  clockTz DateTime  @updatedAt @db.Timetz
}

model Other {
  id        Int      @id
  updatedAt DateTime @updatedAt @map("updated_at")
}
`

const RELATIONS = `datasource db {
  provider = "postgresql"
}

model User {
  id      Int      @id
  email   String   @unique
  handle  String   @unique
  profile Profile?
  badges  Badge[]
}

model Profile {
  id     Int    @id
  email  String @unique
  user   User   @relation(fields: [email], references: [email], onDelete: Cascade)
}

model Badge {
  id     Int     @id
  handle String?
  user   User?   @relation(fields: [handle], references: [handle], onDelete: Restrict)
}

model Cell {
  x    Int
  y    Int
  pins Pin[]

  @@id([x, y])
}

model Pin {
  id   Int  @id
  b    Int
  a    Int
  cell Cell @relation(fields: [b, a], references: [y, x], onDelete: NoAction)
}

model Node {
  id       Int     @id
  parentId Int?
  parent   Node?   @relation("tree", fields: [parentId], references: [id], onDelete: NoAction)
  children Node[]  @relation("tree")
  nextId   Int?    @unique
  next     Node?   @relation("chain", fields: [nextId], references: [id], onDelete: SetDefault)
  previous Node?   @relation("chain")
}
`

const MANY_TO_MANY = `datasource db {
  provider = "postgresql"
  schemas  = ["public", "audit"]
}

model Tag {
  id    String @id @db.VarChar(12)
  posts Post[]

  @@schema("audit")
}

model Post {
  id     Int    @id
  tags   Tag[]
  actors Person[] @relation("cast")

  @@schema("public")
}

model Person {
  id       Int      @id
  films    Post[]   @relation("cast")
  friends  Person[] @relation("friendship")
  friendOf Person[] @relation("friendship")
  others   AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit[]

  @@schema("audit")
}

model AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit {
  id     Int      @id
  people Person[]

  @@schema("public")
}
`

const NAMES = `datasource db {
  provider = "postgresql"
}

model order_item {
  id Int @id
}

model OrderItem {
  id Int @id
}

model Orderitem {
  id Int @id
}

model AppDbContext {
  id Int @id
}

model Person {
  id Int @id
}

model People {
  id Int @id
}

model Task {
  id        Int      @id
  task      String
  userId    Int
  UserId    Int
  user_id   Int
  toString  String
  updatedAt DateTime @updatedAt
}

model DeleteBehavior {
  id    Int    @id
  items List[]
}

model List {
  id      Int            @id
  ownerId Int
  owner   DeleteBehavior @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  convert Bytes          @default("aGk=")
}
`

const KEYS = `datasource db {
  provider = "postgresql"
}

model Keyed {
  a    Int
  b    String
  tags String[]
  doc  Json
  at   DateTime
  geo  String
  n    Int
  addr String @db.Inet
  u    String @db.Uuid

  @@id([b, a], map: "keyed_pk")
  @@unique([a(sort: Desc), b], map: "keyed_ab_key")
  @@index([tags], type: Gin)
  @@index([doc], type: Gin)
  @@index([at(sort: Desc)])
  @@index([geo], type: SpGist)
  @@index([n], type: Brin)
  @@index([b], type: BTree)
  @@index([a], type: Hash, map: "keyed_a_hash")
  @@index([addr(ops: InetOps)], type: Gist)
  @@index([n, u(ops: UuidMinMaxMultiOps)], type: Brin, map: "keyed_n_u_brin")
  @@index([b(ops: raw("text_pattern_ops"))], map: "keyed_b_pattern")
}

model Unkeyed {
  code  String  @unique
  alt   Int?    @unique
  label String

  @@unique([label, code])
}
`

const COMMENTS = `datasource db {
  provider = "postgresql"
}

/// Mood of a <b>user</b> & friends.
enum Mood {
  HAPPY
}

/// A user.
/// Second line with "quotes".
/// @z.object({})
model User {
  /// Primary key
  /// @z.uuid()
  id    String @id @default(uuid())
  /// @v.pipe(v.string(), v.email())
  email String
  mood  Mood   @default(HAPPY)
}
`

// Each fixture's output was read line by line against what `dotnet ef dbcontext scaffold` writes for
// the same database, and the shapes it covers are compiled and run against PostgreSQL by
// test/harness/efcore.

describe('entityFile, enumFile and contextFile', () => {
  it('maps every Prisma scalar and PostgreSQL native type as the scaffolder does', () => {
    const { datamodel, plan } = fixture(TYPES)
    expect(entityFile(plan, model(datamodel, 'Scalars'))).toStrictEqual({
      fileName: 'Scalars.cs',
      code: `#nullable enable

using System;
using System.Collections.Generic;

namespace Models;

public partial class Scalars
{
    public string Id { get; set; } = null!;

    public int Int { get; set; }

    public long BigInt { get; set; }

    public double Float { get; set; }

    public decimal Decimal { get; set; }

    public bool Boolean { get; set; }

    public DateTime DateTime { get; set; }

    public string Json { get; set; } = null!;

    public byte[] Bytes { get; set; } = null!;

    public string? Maybe { get; set; }

    public int? Count { get; set; }

    public List<string>? List { get; set; }

    public List<DateTime>? When { get; set; }

    public List<decimal>? Amounts { get; set; }

    public List<string>? Docs { get; set; }
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Natives'))).toStrictEqual({
      fileName: 'Natives.cs',
      code: `#nullable enable

using System;
using System.Collections;
using System.Collections.Generic;
using NpgsqlTypes;

namespace Models;

public partial class Natives
{
    public Guid Id { get; set; }

    public string Text { get; set; } = null!;

    public string Citext { get; set; } = null!;

    public string Varchar { get; set; } = null!;

    public string AnyLength { get; set; } = null!;

    public string Char { get; set; } = null!;

    public string OneChar { get; set; } = null!;

    public string Xml { get; set; } = null!;

    public NpgsqlInet? Inet { get; set; }

    public BitArray Bit { get; set; } = null!;

    public BitArray Bit1 { get; set; } = null!;

    public BitArray Varbit { get; set; } = null!;

    public BitArray VarbitAny { get; set; } = null!;

    public short Small { get; set; }

    public int Integer { get; set; }

    public uint Oid { get; set; }

    public long Big { get; set; }

    public float Real { get; set; }

    public double Double { get; set; }

    public decimal Money { get; set; }

    public decimal Exact { get; set; }

    public decimal Numeric { get; set; }

    public DateTime Stamp { get; set; }

    public DateTime StampAny { get; set; }

    public DateTime Zoned { get; set; }

    public DateTime ZonedAny { get; set; }

    public DateOnly Day { get; set; }

    public TimeOnly Clock { get; set; }

    public TimeOnly ClockAny { get; set; }

    public DateTimeOffset ClockTz { get; set; }

    public DateTimeOffset? ClockTzAny { get; set; }

    public string Json { get; set; } = null!;

    public string Jsonb { get; set; } = null!;

    public byte[] Bytea { get; set; } = null!;

    public bool Bool { get; set; }

    public List<string>? Names { get; set; }

    public List<Guid>? Ids { get; set; }

    public List<DateOnly>? Days { get; set; }
}
`,
    })
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;
using Npgsql.Internal;
using Npgsql.Internal.Postgres;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Scalars> Scalars { get; set; }

    public virtual DbSet<Natives> Natives { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
        // An NpgsqlDataSource passed to UseNpgsql is given the converter by the other MapEnums.
        foreach (var extension in ((IRelationalDbContextOptionsBuilderInfrastructure)npgsql).OptionsBuilder.Options.Extensions)
        {
            if (extension is RelationalOptionsExtension { ConnectionString: not null })
            {
                npgsql.ConfigureDataSource(dataSource =>
                {
#pragma warning disable NPG9001
                    dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
                });
            }
        }
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
#pragma warning disable NPG9001
        dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Scalars>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Scalars_pkey");

            entity.ToTable("Scalars");

            entity.Property(e => e.Id).HasColumnName("id");
            entity.Property(e => e.Int).HasColumnName("int");
            entity.Property(e => e.BigInt).HasColumnName("bigInt");
            entity.Property(e => e.Float).HasColumnName("float");
            entity.Property(e => e.Decimal)
                .HasPrecision(65, 30)
                .HasColumnName("decimal");
            entity.Property(e => e.Boolean).HasColumnName("boolean");
            entity.Property(e => e.DateTime)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("dateTime");
            entity.Property(e => e.Json)
                .HasColumnType("jsonb")
                .HasColumnName("json");
            entity.Property(e => e.Bytes).HasColumnName("bytes");
            entity.Property(e => e.Maybe).HasColumnName("maybe");
            entity.Property(e => e.Count).HasColumnName("count");
            entity.Property(e => e.List).HasColumnName("list");
            entity.Property(e => e.When)
                .HasConversion<UtcClockListConverter, DateTimeListComparer>()
                .HasColumnType("timestamp(3) without time zone[]")
                .HasColumnName("when");
            entity.Property(e => e.Amounts)
                .HasColumnType("numeric(65,30)[]")
                .HasColumnName("amounts");
            entity.Property(e => e.Docs)
                .HasColumnType("jsonb[]")
                .HasColumnName("docs");
        });

        modelBuilder.Entity<Natives>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Natives_pkey");

            entity.ToTable("Natives");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Text).HasColumnName("text");
            entity.Property(e => e.Citext)
                .HasColumnType("citext")
                .HasColumnName("citext");
            entity.Property(e => e.Varchar)
                .HasMaxLength(32)
                .HasColumnName("varchar");
            entity.Property(e => e.AnyLength)
                .HasColumnType("character varying")
                .HasColumnName("anyLength");
            entity.Property(e => e.Char)
                .HasMaxLength(3)
                .IsFixedLength()
                .HasColumnName("char");
            entity.Property(e => e.OneChar)
                .HasMaxLength(1)
                .IsFixedLength()
                .HasColumnName("oneChar");
            entity.Property(e => e.Xml)
                .HasColumnType("xml")
                .HasColumnName("xml");
            entity.Property(e => e.Inet).HasColumnName("inet");
            entity.Property(e => e.Bit)
                .HasColumnType("bit(8)")
                .HasColumnName("bit");
            entity.Property(e => e.Bit1)
                .HasColumnType("bit(1)")
                .HasColumnName("bit1");
            entity.Property(e => e.Varbit)
                .HasMaxLength(16)
                .HasColumnName("varbit");
            entity.Property(e => e.VarbitAny).HasColumnName("varbitAny");
            entity.Property(e => e.Small).HasColumnName("small");
            entity.Property(e => e.Integer).HasColumnName("integer");
            entity.Property(e => e.Oid)
                .HasColumnType("oid")
                .HasColumnName("oid");
            entity.Property(e => e.Big).HasColumnName("big");
            entity.Property(e => e.Real).HasColumnName("real");
            entity.Property(e => e.Double).HasColumnName("double");
            entity.Property(e => e.Money)
                .HasColumnType("money")
                .HasColumnName("money");
            entity.Property(e => e.Exact)
                .HasPrecision(10, 2)
                .HasColumnName("exact");
            entity.Property(e => e.Numeric).HasColumnName("numeric");
            entity.Property(e => e.Stamp)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("stamp");
            entity.Property(e => e.StampAny)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp without time zone")
                .HasColumnName("stampAny");
            entity.Property(e => e.Zoned)
                .HasPrecision(6)
                .HasConversion<UtcConverter>()
                .HasColumnName("zoned");
            entity.Property(e => e.ZonedAny)
                .HasConversion<UtcConverter>()
                .HasColumnName("zonedAny");
            entity.Property(e => e.Day).HasColumnName("day");
            entity.Property(e => e.Clock)
                .HasPrecision(3)
                .HasColumnName("clock");
            entity.Property(e => e.ClockAny).HasColumnName("clockAny");
            entity.Property(e => e.ClockTz)
                .HasColumnType("time(3) with time zone")
                .HasColumnName("clockTz");
            entity.Property(e => e.ClockTzAny)
                .HasColumnType("time with time zone")
                .HasColumnName("clockTzAny");
            entity.Property(e => e.Json)
                .HasColumnType("json")
                .HasColumnName("json");
            entity.Property(e => e.Jsonb)
                .HasColumnType("jsonb")
                .HasColumnName("jsonb");
            entity.Property(e => e.Bytea).HasColumnName("bytea");
            entity.Property(e => e.Bool).HasColumnName("bool");
            entity.Property(e => e.Names)
                .HasColumnType("character varying(20)[]")
                .HasColumnName("names");
            entity.Property(e => e.Ids).HasColumnName("ids");
            entity.Property(e => e.Days).HasColumnName("days");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}

file sealed class UtcClockListConverter : ValueConverter<List<DateTime>, List<DateTime>>
{
    public UtcClockListConverter()
        : base(v => v.Select(d => DateTime.SpecifyKind(d.Kind == DateTimeKind.Local ? d.ToUniversalTime() : d, DateTimeKind.Unspecified)).ToList(), v => v.Select(d => DateTime.SpecifyKind(d, DateTimeKind.Utc)).ToList())
    {
    }
}

file sealed class UtcConverter : ValueConverter<DateTime, DateTime>
{
    public UtcConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Utc), v => v)
    {
    }
}

file sealed class DateTimeListComparer : ValueComparer<List<DateTime>>
{
    public DateTimeListComparer()
        : base((l, r) => l == null ? r == null : r != null && l.SequenceEqual(r), v => v.Aggregate(0, (h, d) => HashCode.Combine(h, d)), v => v.ToList())
    {
    }
}

${WIDE_NUMERIC_CLASSES}
`,
    })
  })

  it('gives each default the value Prisma Client writes, and the column the DEFAULT Prisma Migrate writes', () => {
    const { datamodel, plan } = fixture(DEFAULTS)
    expect(entityFile(plan, model(datamodel, 'Literal'))).toStrictEqual({
      fileName: 'Literal.cs',
      code: `#nullable enable

using System;
using System.Collections;
using System.Collections.Generic;

namespace Models;

public partial class Literal
{
    public int Id { get; set; }

    public string Text { get; set; } = "say \\"hi\\"\\n\\tC:\\\\path";

    public int Int { get; set; } = -7;

    public short Small { get; set; } = (short)-1;

    public uint Oid { get; set; } = 7u;

    public long Big { get; set; } = 9007199254740993L;

    public double Float { get; set; } = 1.0;

    public float Real { get; set; } = 2.5f;

    public decimal Decimal { get; set; } = 0.1m;

    public bool Boolean { get; set; } = true;

    public string Json { get; set; } = "{\\"a\\":[1]}";

    public byte[] Bytes { get; set; } = Convert.FromBase64String("aGk=");

    public Guid Guid { get; set; } = new Guid("8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c");

    public string? Maybe { get; set; } = "x";

    public List<string>? Tags { get; set; } = new List<string> { "a", "b" };

    public List<int>? None { get; set; } = new List<int>();

    public DateTime Stamp { get; set; } = new DateTime(2020, 1, 1, 3, 34, 56, 123, DateTimeKind.Utc);

    public DateTime Zoned { get; set; } = new DateTime(2020, 1, 1, 3, 34, 56, 123, DateTimeKind.Utc);

    public DateOnly Day { get; set; } = new DateOnly(2020, 1, 2);

    public TimeOnly Clock { get; set; } = new TimeOnly(8, 9, 10, 500);

    public DateTimeOffset ClockTz { get; set; }

    public List<DateTime>? Stamps { get; set; } = new List<DateTime> { new DateTime(2019, 12, 31, 15, 0, 0, 0, DateTimeKind.Utc) };

    public BitArray Bits { get; set; } = null!;
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Generated'))).toStrictEqual({
      fileName: 'Generated.cs',
      code: `#nullable enable

using System;
using Visus.Cuid;

namespace Models;

public partial class Generated
{
    public string Id { get; set; } = null!;

    public string V4 { get; set; } = null!;

    public Guid Guid { get; set; }

    public Guid Guid7 { get; set; }

    public string Ulid { get; set; } = null!;

    public string Cuid { get; set; } = null!;

    public string? Cuid2 { get; set; } = new Cuid2().ToString();

    public string Nano { get; set; } = null!;

    public string Nano8 { get; set; } = null!;

    public DateTime Created { get; set; }

    public string Sql { get; set; } = null!;

    public int? Trigger { get; set; }

    public string? Label { get; set; }

    public int Serial { get; set; }
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Counter'))).toStrictEqual({
      fileName: 'Counter.cs',
      code: `#nullable enable

namespace Models;

public partial class Counter
{
    public int Seq { get; set; }

    public string Book { get; set; } = null!;
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Plain'))).toStrictEqual({
      fileName: 'Plain.cs',
      code: `#nullable enable

using System;

namespace Models;

public partial class Plain
{
    public int Id { get; set; }

    public Guid Guid { get; set; }
}
`,
    })
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Microsoft.EntityFrameworkCore.ValueGeneration;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;
using Npgsql.Internal;
using Npgsql.Internal.Postgres;
using Visus.Cuid;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Literal> Literals { get; set; }

    public virtual DbSet<Generated> Generateds { get; set; }

    public virtual DbSet<Counter> Counters { get; set; }

    public virtual DbSet<Plain> Plains { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
        // An NpgsqlDataSource passed to UseNpgsql is given the converter by the other MapEnums.
        foreach (var extension in ((IRelationalDbContextOptionsBuilderInfrastructure)npgsql).OptionsBuilder.Options.Extensions)
        {
            if (extension is RelationalOptionsExtension { ConnectionString: not null })
            {
                npgsql.ConfigureDataSource(dataSource =>
                {
#pragma warning disable NPG9001
                    dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
                });
            }
        }
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
#pragma warning disable NPG9001
        dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Literal>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Literal_pkey");

            entity.ToTable("Literal");

            entity.Property(e => e.Id)
                .UseSerialColumn()
                .HasColumnName("id");
            entity.Property(e => e.Text)
                .ValueGeneratedNever()
                .HasDefaultValue("say \\"hi\\"\\n\\tC:\\\\path")
                .HasColumnName("text");
            entity.Property(e => e.Int)
                .ValueGeneratedNever()
                .HasDefaultValue(-7)
                .HasColumnName("int");
            entity.Property(e => e.Small)
                .ValueGeneratedNever()
                .HasDefaultValue((short)-1)
                .HasColumnName("small");
            entity.Property(e => e.Oid)
                .ValueGeneratedNever()
                .HasDefaultValue(7u)
                .HasColumnType("oid")
                .HasColumnName("oid");
            entity.Property(e => e.Big)
                .ValueGeneratedNever()
                .HasDefaultValue(9007199254740993L)
                .HasColumnName("big");
            entity.Property(e => e.Float)
                .ValueGeneratedNever()
                .HasDefaultValue(1.0)
                .HasColumnName("float");
            entity.Property(e => e.Real)
                .ValueGeneratedNever()
                .HasDefaultValue(2.5f)
                .HasColumnName("real");
            entity.Property(e => e.Decimal)
                .ValueGeneratedNever()
                .HasPrecision(65, 30)
                .HasDefaultValue(0.1m)
                .HasColumnName("decimal");
            entity.Property(e => e.Boolean)
                .ValueGeneratedNever()
                .HasDefaultValue(true)
                .HasColumnName("boolean");
            entity.Property(e => e.Json)
                .ValueGeneratedNever()
                .HasDefaultValue("{\\"a\\":[1]}")
                .HasColumnType("jsonb")
                .HasColumnName("json");
            entity.Property(e => e.Bytes)
                .ValueGeneratedNever()
                .HasDefaultValue(Convert.FromBase64String("aGk="))
                .HasColumnName("bytes");
            entity.Property(e => e.Guid)
                .ValueGeneratedNever()
                .HasDefaultValue(new Guid("8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c"))
                .HasColumnName("guid");
            entity.Property(e => e.Maybe)
                .ValueGeneratedNever()
                .HasDefaultValue("x")
                .HasColumnName("maybe");
            entity.Property(e => e.Tags)
                .ValueGeneratedNever()
                .HasDefaultValue(new List<string> { "a", "b" })
                .HasColumnName("tags");
            entity.Property(e => e.None)
                .ValueGeneratedNever()
                .HasDefaultValue(new List<int>())
                .HasColumnName("none");
            entity.Property(e => e.Stamp)
                .ValueGeneratedNever()
                .HasDefaultValueSql("'2020-01-01 12:34:56.123456 +09:00'")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("stamp");
            entity.Property(e => e.Zoned)
                .ValueGeneratedNever()
                .HasPrecision(6)
                .HasDefaultValueSql("'2020-01-01 12:34:56.123456 +09:00'")
                .HasConversion<UtcConverter>()
                .HasColumnName("zoned");
            entity.Property(e => e.Day)
                .ValueGeneratedNever()
                .HasDefaultValueSql("'2020-01-01 23:00:00 -05:00'")
                .HasColumnName("day");
            entity.Property(e => e.Clock)
                .ValueGeneratedNever()
                .HasPrecision(3)
                .HasDefaultValueSql("'2020-01-01 08:09:10.500 +00:00'")
                .HasColumnName("clock");
            entity.Property(e => e.ClockTz)
                .HasDefaultValueSql("'2020-01-01 08:09:10 +00:00'")
                .HasColumnType("time with time zone")
                .HasColumnName("clockTz");
            entity.Property(e => e.Stamps)
                .ValueGeneratedNever()
                .HasDefaultValueSql("'{\\"2020-01-01 00:00:00 +09:00\\"}'")
                .HasConversion<UtcClockListConverter, DateTimeListComparer>()
                .HasColumnType("timestamp(3) without time zone[]")
                .HasColumnName("stamps");
            entity.Property(e => e.Bits)
                .HasDefaultValueSql("'101'")
                .HasColumnName("bits");
        });

        modelBuilder.Entity<Generated>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Generated_pkey");

            entity.ToTable("Generated");

            entity.Property(e => e.Id)
                .HasValueGenerator<UuidV7StringGenerator>()
                .HasColumnName("id");
            entity.Property(e => e.V4)
                .HasValueGenerator<UuidV4StringGenerator>()
                .HasColumnName("v4");
            entity.Property(e => e.Guid)
                .HasValueGenerator<UuidV4GuidGenerator>()
                .HasColumnName("guid");
            entity.Property(e => e.Guid7)
                .HasValueGenerator<UuidV7GuidGenerator>()
                .HasColumnName("guid7");
            entity.Property(e => e.Ulid)
                .HasValueGenerator<UlidGenerator>()
                .HasColumnName("ulid");
            entity.Property(e => e.Cuid)
                .HasValueGenerator<CuidGenerator>()
                .HasColumnName("cuid");
            entity.Property(e => e.Cuid2).HasColumnName("cuid2");
            entity.Property(e => e.Nano)
                .HasValueGenerator<Nanoid21Generator>()
                .HasColumnName("nano");
            entity.Property(e => e.Nano8)
                .HasValueGenerator<Nanoid8Generator>()
                .HasColumnName("nano8");
            entity.Property(e => e.Created)
                .HasValueGenerator<UtcNowGenerator>()
                .HasDefaultValueSql("CURRENT_TIMESTAMP")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("created");
            entity.Property(e => e.Sql)
                .HasDefaultValueSql("md5(random()::text)")
                .HasColumnName("sql");
            entity.Property(e => e.Trigger)
                .ValueGeneratedOnAdd()
                .HasColumnName("trigger")
                .Metadata.SetValueGenerationStrategy(NpgsqlValueGenerationStrategy.None);
            entity.Property(e => e.Label)
                .ValueGeneratedOnAdd()
                .HasColumnName("label");
            entity.Property(e => e.Serial)
                .ValueGeneratedOnAdd()
                .UseSerialColumn()
                .HasColumnName("serial");
        });

        modelBuilder.Entity<Counter>(entity =>
        {
            entity.HasKey(e => new { e.Book, e.Seq }).HasName("Counter_pkey");

            entity.ToTable("Counter");

            entity.Property(e => e.Seq)
                .ValueGeneratedOnAdd()
                .UseSerialColumn()
                .HasColumnName("seq");
            entity.Property(e => e.Book).HasColumnName("book");
        });

        modelBuilder.Entity<Plain>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Plain_pkey");

            entity.ToTable("Plain");

            entity.HasIndex(e => e.Guid, "Plain_guid_key").IsUnique();

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Guid).HasColumnName("guid");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class UuidV7StringGenerator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

    public override string Next(EntityEntry entry) => Guid.CreateVersion7().ToString();
}

file sealed class UuidV4StringGenerator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

    public override string Next(EntityEntry entry) => Guid.NewGuid().ToString();
}

file sealed class UuidV4GuidGenerator : ValueGenerator<Guid>
{
    public override bool GeneratesTemporaryValues => false;

    public override Guid Next(EntityEntry entry) => Guid.NewGuid();
}

file sealed class UuidV7GuidGenerator : ValueGenerator<Guid>
{
    public override bool GeneratesTemporaryValues => false;

    public override Guid Next(EntityEntry entry) => Guid.CreateVersion7();
}

file sealed class UlidGenerator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

    public override string Next(EntityEntry entry) => Ulid.NewUlid().ToString();
}

file sealed class CuidGenerator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

#pragma warning disable VISLIB0001
    public override string Next(EntityEntry entry) => Cuid.NewCuid().ToString();
#pragma warning restore VISLIB0001
}

file sealed class Nanoid21Generator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

    public override string Next(EntityEntry entry) => RandomNumberGenerator.GetString("_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 21);
}

file sealed class Nanoid8Generator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

    public override string Next(EntityEntry entry) => RandomNumberGenerator.GetString("_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 8);
}

file sealed class UtcNowGenerator : ValueGenerator<DateTime>
{
    public override bool GeneratesTemporaryValues => false;

    public override DateTime Next(EntityEntry entry) => DateTime.UtcNow;
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}

file sealed class UtcConverter : ValueConverter<DateTime, DateTime>
{
    public UtcConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Utc), v => v)
    {
    }
}

file sealed class UtcClockListConverter : ValueConverter<List<DateTime>, List<DateTime>>
{
    public UtcClockListConverter()
        : base(v => v.Select(d => DateTime.SpecifyKind(d.Kind == DateTimeKind.Local ? d.ToUniversalTime() : d, DateTimeKind.Unspecified)).ToList(), v => v.Select(d => DateTime.SpecifyKind(d, DateTimeKind.Utc)).ToList())
    {
    }
}

file sealed class DateTimeListComparer : ValueComparer<List<DateTime>>
{
    public DateTimeListComparer()
        : base((l, r) => l == null ? r == null : r != null && l.SequenceEqual(r), v => v.Aggregate(0, (h, d) => HashCode.Combine(h, d)), v => v.ToList())
    {
    }
}

${WIDE_NUMERIC_CLASSES}
`,
    })
  })

  it('maps enums through [PgName], MapEnum and HasPostgresEnum, and qualifies a member a property hides', () => {
    const { datamodel, plan } = fixture(ENUMS)
    expect(entityFile(plan, model(datamodel, 'Ticket'))).toStrictEqual({
      fileName: 'Ticket.cs',
      code: `#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class Ticket
{
    public int Id { get; set; }

    public Status Status { get; set; } = Status.PendingReview;

    public Level? Level { get; set; } = global::Models.Level.FooBar1;

    public List<Level>? Levels { get; set; } = new List<Level> { global::Models.Level.FooBar };
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Shadow'))).toStrictEqual({
      fileName: 'Shadow.cs',
      code: `#nullable enable

namespace Models;

public partial class Shadow
{
    public int Id { get; set; }

    public Level Status { get; set; } = Level.FooBar;

    public Status Mood { get; set; } = global::Models.Status.Active;
}
`,
    })
    expect(enumFile(plan, enumOf(datamodel, 'Status'))).toStrictEqual({
      fileName: 'Status.cs',
      code: `#nullable enable

using NpgsqlTypes;

namespace Models;

public enum Status
{
    [PgName("ACTIVE")]
    Active,

    [PgName("PENDING_REVIEW")]
    PendingReview,
}
`,
    })
    expect(enumFile(plan, enumOf(datamodel, 'Level'))).toStrictEqual({
      fileName: 'Level.cs',
      code: `#nullable enable

using NpgsqlTypes;

namespace Models;

public enum Level
{
    [PgName("FOO_BAR")]
    FooBar,

    [PgName("foo-bar")]
    FooBar1,
}
`,
    })
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Ticket> Tickets { get; set; }

    public virtual DbSet<Shadow> Shadows { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        npgsql.MapEnum<Status>("Status");
        npgsql.MapEnum<Level>("level");
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        dataSource.MapEnum<Status>("Status");
        dataSource.MapEnum<Level>("level");
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresEnum<Status>(name: "Status");
        modelBuilder.HasPostgresEnum<Level>(name: "level");

        modelBuilder.Entity<Ticket>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Ticket_pkey");

            entity.ToTable("Ticket");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Status)
                .ValueGeneratedNever()
                .HasDefaultValue(Status.PendingReview)
                .HasColumnName("status");
            entity.Property(e => e.Level)
                .ValueGeneratedNever()
                .HasDefaultValue(Level.FooBar1)
                .HasColumnName("level");
            entity.Property(e => e.Levels)
                .ValueGeneratedNever()
                .HasDefaultValue(new List<Level> { Level.FooBar })
                .HasColumnName("levels");
        });

        modelBuilder.Entity<Shadow>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Shadow_pkey");

            entity.ToTable("Shadow");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Status)
                .ValueGeneratedNever()
                .HasDefaultValue(Level.FooBar)
                .HasColumnName("status");
            entity.Property(e => e.Mood)
                .ValueGeneratedNever()
                .HasDefaultValue(Status.Active)
                .HasColumnName("mood");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`,
    })
  })

  it('stamps @updatedAt fields in SaveChanges with the value their column type takes', () => {
    const { plan } = fixture(UPDATED_AT)
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Stamped> Stampeds { get; set; }

    public virtual DbSet<Other> Others { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Stamped>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Stamped_pkey");

            entity.ToTable("Stamped");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Plain)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("plain");
            entity.Property(e => e.Zoned)
                .HasPrecision(3)
                .HasConversion<UtcConverter>()
                .HasColumnName("zoned");
            entity.Property(e => e.Day).HasColumnName("day");
            entity.Property(e => e.Clock).HasColumnName("clock");
            entity.Property(e => e.ClockTz)
                .HasColumnType("time with time zone")
                .HasColumnName("clockTz");
        });

        modelBuilder.Entity<Other>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Other_pkey");

            entity.ToTable("Other");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.UpdatedAt)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("updated_at");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        StampUpdatedAt();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        StampUpdatedAt();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void StampUpdatedAt()
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries<Stamped>())
        {
            if ((entry.State == EntityState.Added && entry.Entity.Plain == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.Plain).IsModified))
            {
                entry.Entity.Plain = now;
            }

            if ((entry.State == EntityState.Added && entry.Entity.Zoned == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.Zoned).IsModified))
            {
                entry.Entity.Zoned = now;
            }

            if ((entry.State == EntityState.Added && entry.Entity.Day == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.Day).IsModified))
            {
                entry.Entity.Day = DateOnly.FromDateTime(now);
            }

            if ((entry.State == EntityState.Added && entry.Entity.Clock == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.Clock).IsModified))
            {
                entry.Entity.Clock = TimeOnly.FromDateTime(now);
            }

            if ((entry.State == EntityState.Added && entry.Entity.ClockTz == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.ClockTz).IsModified))
            {
                entry.Entity.ClockTz = new DateTimeOffset(now);
            }
        }

        foreach (var entry in ChangeTracker.Entries<Other>())
        {
            if ((entry.State == EntityState.Added && entry.Entity.UpdatedAt == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.UpdatedAt).IsModified))
            {
                entry.Entity.UpdatedAt = now;
            }
        }
    }
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}

file sealed class UtcConverter : ValueConverter<DateTime, DateTime>
{
    public UtcConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Utc), v => v)
    {
    }
}
`,
    })
  })

  it('configures each foreign key on its dependent, with alternate keys and delete behaviors', () => {
    const { datamodel, plan } = fixture(RELATIONS)
    expect(entityFile(plan, model(datamodel, 'User'))).toStrictEqual({
      fileName: 'User.cs',
      code: `#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class User
{
    public int Id { get; set; }

    public string Email { get; set; } = null!;

    public string Handle { get; set; } = null!;

    public virtual Profile? Profile { get; set; }

    public virtual ICollection<Badge> Badges { get; set; } = new List<Badge>();
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Node'))).toStrictEqual({
      fileName: 'Node.cs',
      code: `#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class Node
{
    public int Id { get; set; }

    public int? ParentId { get; set; }

    public virtual Node? Parent { get; set; }

    public virtual ICollection<Node> Children { get; set; } = new List<Node>();

    public int? NextId { get; set; }

    public virtual Node? Next { get; set; }

    public virtual Node? Previous { get; set; }
}
`,
    })
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Profile> Profiles { get; set; }

    public virtual DbSet<Badge> Badges { get; set; }

    public virtual DbSet<Cell> Cells { get; set; }

    public virtual DbSet<Pin> Pins { get; set; }

    public virtual DbSet<Node> Nodes { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.HasAlternateKey(e => e.Email).HasName("User_email_key");

            entity.HasAlternateKey(e => e.Handle).HasName("User_handle_key");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Email).HasColumnName("email");
            entity.Property(e => e.Handle).HasColumnName("handle");
        });

        modelBuilder.Entity<Profile>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Profile_pkey");

            entity.ToTable("Profile");

            entity.HasIndex(e => e.Email, "Profile_email_key").IsUnique();

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Email).HasColumnName("email");

            entity.HasOne(d => d.User).WithOne(p => p.Profile)
                .HasPrincipalKey<User>(p => p.Email)
                .HasForeignKey<Profile>(d => d.Email)
                .OnDelete(DeleteBehavior.Cascade)
                .HasConstraintName("Profile_email_fkey");
        });

        modelBuilder.Entity<Badge>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Badge_pkey");

            entity.ToTable("Badge");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Handle).HasColumnName("handle");

            entity.HasOne(d => d.User).WithMany(p => p.Badges)
                .HasPrincipalKey(p => p.Handle)
                .HasForeignKey(d => d.Handle)
                .OnDelete(DeleteBehavior.ClientNoAction)
                .HasConstraintName("Badge_handle_fkey");
        });

        modelBuilder.Entity<Cell>(entity =>
        {
            entity.HasKey(e => new { e.X, e.Y }).HasName("Cell_pkey");

            entity.ToTable("Cell");

            entity.Property(e => e.X).HasColumnName("x");
            entity.Property(e => e.Y).HasColumnName("y");
        });

        modelBuilder.Entity<Pin>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Pin_pkey");

            entity.ToTable("Pin");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.B).HasColumnName("b");
            entity.Property(e => e.A).HasColumnName("a");

            entity.HasOne(d => d.Cell).WithMany(p => p.Pins)
                .HasForeignKey(d => new { d.A, d.B })
                .OnDelete(DeleteBehavior.NoAction)
                .HasConstraintName("Pin_b_a_fkey");
        });

        modelBuilder.Entity<Node>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Node_pkey");

            entity.ToTable("Node");

            entity.HasIndex(e => e.NextId, "Node_nextId_key").IsUnique();

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.ParentId).HasColumnName("parentId");
            entity.Property(e => e.NextId).HasColumnName("nextId");

            entity.HasOne(d => d.Parent).WithMany(p => p.Children)
                .HasForeignKey(d => d.ParentId)
                .OnDelete(DeleteBehavior.ClientNoAction)
                .HasConstraintName("Node_parentId_fkey");

            entity.HasOne(d => d.Next).WithOne(p => p.Previous)
                .HasForeignKey<Node>(d => d.NextId)
                .OnDelete(DeleteBehavior.ClientNoAction)
                .HasConstraintName("Node_nextId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`,
    })
  })

  it('names a foreign key as its @relation(map:) says, and as Prisma does otherwise', () => {
    // DMMF drops `map:`, so it only reaches the plan through the schema's text.
    const schema = `datasource db {
  provider = "postgresql"
}

model auth_group {
  id          Int                      @id
  permissions auth_group_permissions[]
  owners      auth_group_owner[]
}

model auth_group_permissions {
  id       Int        @id
  group_id Int
  group    auth_group @relation(fields: [group_id], references: [id], map: "auth_group_permissions_group_id_b120cbf9_fk_auth_group_id")
}

model auth_group_owner {
  id       Int        @id
  group_id Int
  group    auth_group @relation(fields: [group_id], references: [id])
}
`
    const { plan } = fixture(schema, { ...DEFAULT_OPTIONS, source: schema })
    const code = contextFile(plan).code
    expect(code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<AuthGroup> AuthGroups { get; set; }

    public virtual DbSet<AuthGroupPermissions> AuthGroupPermissions { get; set; }

    public virtual DbSet<AuthGroupOwner> AuthGroupOwners { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AuthGroup>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("auth_group_pkey");

            entity.ToTable("auth_group");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<AuthGroupPermissions>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("auth_group_permissions_pkey");

            entity.ToTable("auth_group_permissions");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.GroupId).HasColumnName("group_id");

            entity.HasOne(d => d.Group).WithMany(p => p.Permissions)
                .HasForeignKey(d => d.GroupId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("auth_group_permissions_group_id_b120cbf9_fk_auth_group_id");
        });

        modelBuilder.Entity<AuthGroupOwner>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("auth_group_owner_pkey");

            entity.ToTable("auth_group_owner");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.GroupId).HasColumnName("group_id");

            entity.HasOne(d => d.Group).WithMany(p => p.Owners)
                .HasForeignKey(d => d.GroupId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("auth_group_owner_group_id_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('maps implicit many-to-many relations onto the _A/_B join tables Prisma creates', () => {
    const { datamodel, plan } = fixture(MANY_TO_MANY)
    expect(entityFile(plan, model(datamodel, 'Person'))).toStrictEqual({
      fileName: 'Person.cs',
      code: `#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class Person
{
    public int Id { get; set; }

    public virtual ICollection<Post> Films { get; set; } = new List<Post>();

    public virtual ICollection<Person> Friends { get; set; } = new List<Person>();

    public virtual ICollection<Person> FriendOf { get; set; } = new List<Person>();

    public virtual ICollection<AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit> Others { get; set; } = new List<AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit>();
}
`,
    })
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Tag> Tags { get; set; }

    public virtual DbSet<Post> Posts { get; set; }

    public virtual DbSet<Person> People { get; set; }

    public virtual DbSet<AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit> AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimits { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Tag>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Tag_pkey");

            entity.ToTable("Tag", "audit");

            entity.Property(e => e.Id)
                .HasMaxLength(12)
                .HasColumnName("id");
        });

        modelBuilder.Entity<Post>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Post_pkey");

            entity.ToTable("Post", "public");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");

            entity.HasMany(d => d.Tags).WithMany(p => p.Posts)
                .UsingEntity<Dictionary<string, object>>(
                    "_PostToTag",
                    r => r.HasOne<Tag>().WithMany()
                        .HasForeignKey("B")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_PostToTag_B_fkey"),
                    l => l.HasOne<Post>().WithMany()
                        .HasForeignKey("A")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_PostToTag_A_fkey"),
                    j =>
                    {
                        j.HasKey("A", "B").HasName("_PostToTag_AB_pkey");
                        j.ToTable("_PostToTag", "public");
                        j.HasIndex(new[] { "B" }, "_PostToTag_B_index");
                    });
        });

        modelBuilder.Entity<Person>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Person_pkey");

            entity.ToTable("Person", "audit");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");

            entity.HasMany(d => d.Films).WithMany(p => p.Actors)
                .UsingEntity<Dictionary<string, object>>(
                    "_cast",
                    r => r.HasOne<Post>().WithMany()
                        .HasForeignKey("B")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_cast_B_fkey"),
                    l => l.HasOne<Person>().WithMany()
                        .HasForeignKey("A")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_cast_A_fkey"),
                    j =>
                    {
                        j.HasKey("A", "B").HasName("_cast_AB_pkey");
                        j.ToTable("_cast", "audit");
                        j.HasIndex(new[] { "B" }, "_cast_B_index");
                    });

            entity.HasMany(d => d.FriendOf).WithMany(p => p.Friends)
                .UsingEntity<Dictionary<string, object>>(
                    "_friendship",
                    r => r.HasOne<Person>().WithMany()
                        .HasForeignKey("B")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_friendship_B_fkey"),
                    l => l.HasOne<Person>().WithMany()
                        .HasForeignKey("A")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_friendship_A_fkey"),
                    j =>
                    {
                        j.HasKey("A", "B").HasName("_friendship_AB_pkey");
                        j.ToTable("_friendship", "audit");
                        j.HasIndex(new[] { "B" }, "_friendship_B_index");
                    });
        });

        modelBuilder.Entity<AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastT_pkey");

            entity.ToTable("AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit", "public");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");

            entity.HasMany(d => d.People).WithMany(p => p.Others)
                .UsingEntity<Dictionary<string, object>>(
                    "_AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLi",
                    r => r.HasOne<Person>().WithMany()
                        .HasForeignKey("B")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_AnotherModelWithANameLongEnoughToPushTheJoinTableNamePa_B_fkey"),
                    l => l.HasOne<AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLimit>().WithMany()
                        .HasForeignKey("A")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_AnotherModelWithANameLongEnoughToPushTheJoinTableNamePa_A_fkey"),
                    j =>
                    {
                        j.HasKey("A", "B").HasName("_AnotherModelWithANameLongEnoughToPushTheJoinTableNameP_AB_pkey");
                        j.ToTable("_AnotherModelWithANameLongEnoughToPushTheJoinTableNamePastTheLi", "public");
                        j.HasIndex(new[] { "B" }, "_AnotherModelWithANameLongEnoughToPushTheJoinTableNameP_B_index");
                    });
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`,
    })
  })

  it('keeps every C# name unique and qualifies a framework type a model name hides', () => {
    const { datamodel, plan } = fixture(NAMES)
    expect(entityFile(plan, model(datamodel, 'OrderItem'))).toStrictEqual({
      fileName: 'OrderItem1.cs',
      code: `#nullable enable

namespace Models;

public partial class OrderItem1
{
    public int Id { get; set; }
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'order_item'))).toStrictEqual({
      fileName: 'OrderItem.cs',
      code: `#nullable enable

namespace Models;

public partial class OrderItem
{
    public int Id { get; set; }
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Orderitem'))).toStrictEqual({
      fileName: 'Orderitem2.cs',
      code: `#nullable enable

namespace Models;

public partial class Orderitem2
{
    public int Id { get; set; }
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'AppDbContext'))).toStrictEqual({
      fileName: 'AppDbContext1.cs',
      code: `#nullable enable

namespace Models;

public partial class AppDbContext1
{
    public int Id { get; set; }
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'Task'))).toStrictEqual({
      fileName: 'Task.cs',
      code: `#nullable enable

using System;

namespace Models;

public partial class Task
{
    public int Id { get; set; }

    public string Task1 { get; set; } = null!;

    public int UserId { get; set; }

    public int UserId1 { get; set; }

    public int UserId2 { get; set; }

    public string ToString1 { get; set; } = null!;

    public DateTime UpdatedAt { get; set; }
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'DeleteBehavior'))).toStrictEqual({
      fileName: 'DeleteBehavior.cs',
      code: `#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class DeleteBehavior
{
    public int Id { get; set; }

    public virtual ICollection<List> Items { get; set; } = new global::System.Collections.Generic.List<List>();
}
`,
    })
    expect(entityFile(plan, model(datamodel, 'List'))).toStrictEqual({
      fileName: 'List.cs',
      code: `#nullable enable

namespace Models;

public partial class List
{
    public int Id { get; set; }

    public int OwnerId { get; set; }

    public virtual DeleteBehavior Owner { get; set; } = null!;

    public byte[] Convert { get; set; } = global::System.Convert.FromBase64String("aGk=");
}
`,
    })
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using System;
using System.Threading;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<OrderItem> OrderItems { get; set; }

    public virtual DbSet<OrderItem1> OrderItem1s { get; set; }

    public virtual DbSet<Orderitem2> Orderitem2s { get; set; }

    public virtual DbSet<AppDbContext1> AppDbContext1s { get; set; }

    public virtual DbSet<Person> People { get; set; }

    public virtual DbSet<People> People1 { get; set; }

    public virtual DbSet<Task> Tasks { get; set; }

    public virtual DbSet<DeleteBehavior> DeleteBehaviors { get; set; }

    public virtual DbSet<List> Lists { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<OrderItem>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("order_item_pkey");

            entity.ToTable("order_item");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<OrderItem1>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("OrderItem_pkey");

            entity.ToTable("OrderItem");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<Orderitem2>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Orderitem_pkey");

            entity.ToTable("Orderitem");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<AppDbContext1>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("AppDbContext_pkey");

            entity.ToTable("AppDbContext");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<Person>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Person_pkey");

            entity.ToTable("Person");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<People>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("People_pkey");

            entity.ToTable("People");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<Task>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Task_pkey");

            entity.ToTable("Task");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Task1).HasColumnName("task");
            entity.Property(e => e.UserId).HasColumnName("userId");
            entity.Property(e => e.UserId1).HasColumnName("UserId");
            entity.Property(e => e.UserId2).HasColumnName("user_id");
            entity.Property(e => e.ToString1).HasColumnName("toString");
            entity.Property(e => e.UpdatedAt)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("updatedAt");
        });

        modelBuilder.Entity<DeleteBehavior>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("DeleteBehavior_pkey");

            entity.ToTable("DeleteBehavior");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<List>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("List_pkey");

            entity.ToTable("List");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.OwnerId).HasColumnName("ownerId");
            entity.Property(e => e.Convert)
                .ValueGeneratedNever()
                .HasDefaultValue(Convert.FromBase64String("aGk="))
                .HasColumnName("convert");

            entity.HasOne(d => d.Owner).WithMany(p => p.Items)
                .HasForeignKey(d => d.OwnerId)
                .OnDelete(global::Microsoft.EntityFrameworkCore.DeleteBehavior.Cascade)
                .HasConstraintName("List_ownerId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        StampUpdatedAt();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override global::System.Threading.Tasks.Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        StampUpdatedAt();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void StampUpdatedAt()
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries<Task>())
        {
            if ((entry.State == EntityState.Added && entry.Entity.UpdatedAt == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.UpdatedAt).IsModified))
            {
                entry.Entity.UpdatedAt = now;
            }
        }
    }
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}
`,
    })
  })

  it('maps keys, unique criteria and indexes with their names, order and method', () => {
    const { plan } = fixture(KEYS)
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'AppDbContext.cs',
      code: `#nullable enable

using System;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Keyed> Keyeds { get; set; }

    public virtual DbSet<Unkeyed> Unkeyeds { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Keyed>(entity =>
        {
            entity.HasKey(e => new { e.B, e.A }).HasName("keyed_pk");

            entity.ToTable("Keyed");

            entity.HasIndex(e => e.Tags, "Keyed_tags_idx").HasMethod("gin");

            entity.HasIndex(e => e.Doc, "Keyed_doc_idx").HasMethod("gin");

            entity.HasIndex(e => e.At, "Keyed_at_idx").IsDescending(true);

            entity.HasIndex(e => e.Geo, "Keyed_geo_idx").HasMethod("spgist");

            entity.HasIndex(e => e.N, "Keyed_n_idx").HasMethod("brin");

            entity.HasIndex(e => e.B, "Keyed_b_idx");

            entity.HasIndex(e => e.A, "keyed_a_hash").HasMethod("hash");

            entity.HasIndex(e => e.Addr, "Keyed_addr_idx")
                .HasMethod("gist")
                .HasOperators("inet_ops");

            entity.HasIndex(e => new { e.N, e.U }, "keyed_n_u_brin")
                .HasMethod("brin")
                .HasOperators("", "uuid_minmax_multi_ops");

            entity.HasIndex(e => e.B, "keyed_b_pattern").HasOperators("text_pattern_ops");

            entity.HasIndex(e => new { e.A, e.B }, "keyed_ab_key")
                .IsUnique()
                .IsDescending(true, false);

            entity.Property(e => e.A).HasColumnName("a");
            entity.Property(e => e.B).HasColumnName("b");
            entity.Property(e => e.Tags).HasColumnName("tags");
            entity.Property(e => e.Doc)
                .HasColumnType("jsonb")
                .HasColumnName("doc");
            entity.Property(e => e.At)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("at");
            entity.Property(e => e.Geo).HasColumnName("geo");
            entity.Property(e => e.N).HasColumnName("n");
            entity.Property(e => e.Addr).HasColumnName("addr");
            entity.Property(e => e.U).HasColumnName("u");
        });

        modelBuilder.Entity<Unkeyed>(entity =>
        {
            entity.HasKey(e => e.Code).HasName("Unkeyed_code_key");

            entity.ToTable("Unkeyed");

            entity.HasIndex(e => e.Alt, "Unkeyed_alt_key").IsUnique();

            entity.HasIndex(e => new { e.Label, e.Code }, "Unkeyed_label_code_key").IsUnique();

            entity.Property(e => e.Code).HasColumnName("code");
            entity.Property(e => e.Alt).HasColumnName("alt");
            entity.Property(e => e.Label).HasColumnName("label");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}
`,
    })
  })

  it('writes /// comments as XML doc comments, into the namespace and DbContext it is given', () => {
    const { datamodel, plan } = fixture(COMMENTS, {
      namespace: 'Shop.Data',
      context: 'ShopContext',
      provider: 'postgresql',
    })
    expect(entityFile(plan, model(datamodel, 'User'))).toStrictEqual({
      fileName: 'User.cs',
      code: `#nullable enable

namespace Shop.Data;

/// <summary>
/// A user.
/// Second line with "quotes".
/// </summary>
public partial class User
{
    /// <summary>
    /// Primary key
    /// </summary>
    public string Id { get; set; } = null!;

    public string Email { get; set; } = null!;

    public Mood Mood { get; set; } = Mood.Happy;
}
`,
    })
    expect(enumFile(plan, enumOf(datamodel, 'Mood'))).toStrictEqual({
      fileName: 'Mood.cs',
      code: `#nullable enable

using NpgsqlTypes;

namespace Shop.Data;

/// <summary>
/// Mood of a &lt;b&gt;user&lt;/b&gt; &amp; friends.
/// </summary>
public enum Mood
{
    [PgName("HAPPY")]
    Happy,
}
`,
    })
    expect(contextFile(plan)).toStrictEqual({
      fileName: 'ShopContext.cs',
      code: `#nullable enable

using System;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.ValueGeneration;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Shop.Data;

public partial class ShopContext : DbContext
{
    public ShopContext(DbContextOptions<ShopContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        npgsql.MapEnum<Mood>("Mood");
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        dataSource.MapEnum<Mood>("Mood");
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresEnum<Mood>(name: "Mood");

        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.Property(e => e.Id)
                .HasValueGenerator<UuidV4StringGenerator>()
                .HasColumnName("id");
            entity.Property(e => e.Email).HasColumnName("email");
            entity.Property(e => e.Mood)
                .ValueGeneratedNever()
                .HasDefaultValue(Mood.Happy)
                .HasColumnName("mood");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class UuidV4StringGenerator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

    public override string Next(EntityEntry entry) => Guid.NewGuid().ToString();
}
`,
    })
  })
})

// DMMF a Prisma schema cannot produce: what a hand-built or older DMMF may still hand over.
describe('hand-built DMMF', () => {
  function field(overrides: Partial<DMMF.Field> & { name: string; type: string }): DMMF.Field {
    return {
      kind: 'scalar',
      isList: false,
      isRequired: true,
      isUnique: false,
      isId: false,
      isReadOnly: false,
      isGenerated: false,
      isUpdatedAt: false,
      hasDefaultValue: false,
      ...overrides,
    }
  }

  function modelOf(overrides: Partial<DMMF.Model> & { name: string }): DMMF.Model {
    return {
      dbName: null,
      schema: null,
      fields: [],
      uniqueFields: [],
      uniqueIndexes: [],
      primaryKey: null,
      isGenerated: false,
      ...overrides,
    }
  }

  const options = { namespace: 'Models', context: 'AppDbContext', provider: 'postgresql' } as const

  it('reads keys and unique criteria off the models when DMMF has no indexes', () => {
    const models = [
      modelOf({
        name: 'Pair',
        primaryKey: { name: null, fields: ['a', 'b'] },
        uniqueFields: [['c', 'd']],
        fields: [
          field({ name: 'a', type: 'Int' }),
          field({ name: 'b', type: 'Int' }),
          field({ name: 'c', type: 'Int' }),
          field({ name: 'd', type: 'Int' }),
          field({ name: 'e', type: 'String', isUnique: true }),
        ],
      }),
    ]
    const plan = planEfCore({ models, enums: [] }, options)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Pair> Pairs { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Pair>(entity =>
        {
            entity.HasKey(e => new { e.A, e.B }).HasName("Pair_pkey");

            entity.ToTable("Pair");

            entity.HasIndex(e => e.E, "Pair_e_key").IsUnique();

            entity.HasIndex(e => new { e.C, e.D }, "Pair_c_d_key").IsUnique();

            entity.Property(e => e.A).HasColumnName("a");
            entity.Property(e => e.B).HasColumnName("b");
            entity.Property(e => e.C).HasColumnName("c");
            entity.Property(e => e.D).HasColumnName("d");
            entity.Property(e => e.E).HasColumnName("e");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('leaves a model with no usable key keyless, and skips a field of an unsupported type', () => {
    const models = [
      modelOf({
        name: 'Log',
        fields: [
          field({ name: 'line', type: 'String' }),
          field({ name: 'code', type: 'String', isUnique: true, isRequired: false }),
          field({ name: 'shape', type: 'geometry', kind: 'unsupported' }),
        ],
      }),
    ] as const
    const plan = planEfCore({ models, enums: [] }, options)
    expect(entityFile(plan, models[0]).code).toBe(`#nullable enable

namespace Models;

public partial class Log
{
    public string Line { get; set; } = null!;

    public string? Code { get; set; }
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Log> Logs { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Log>(entity =>
        {
            entity.HasNoKey();

            entity.ToTable("Log");

            entity.HasIndex(e => e.Code, "Log_code_key").IsUnique();

            entity.Property(e => e.Line).HasColumnName("line");
            entity.Property(e => e.Code).HasColumnName("code");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('skips a relation to a model it was not given', () => {
    const models = [
      modelOf({
        name: 'Post',
        fields: [
          field({ name: 'id', type: 'Int', isId: true }),
          field({ name: 'authorId', type: 'Int' }),
          field({
            name: 'author',
            type: 'Author',
            kind: 'object',
            relationName: 'AuthorToPost',
            relationFromFields: ['authorId'],
            relationToFields: ['id'],
          }),
        ],
      }),
    ] as const
    const plan = planEfCore({ models, enums: [] }, options)
    expect(plan.foreignKeys).toStrictEqual([])
    expect(entityFile(plan, models[0]).code).toBe(`#nullable enable

namespace Models;

public partial class Post
{
    public int Id { get; set; }

    public int AuthorId { get; set; }

    public virtual Author Author { get; set; } = null!;
}
`)
  })

  it('leaves to the database a default it has no C# spelling for, and escapes strings', () => {
    const enums: DMMF.DatamodelEnum[] = [
      { name: 'Kind', values: [{ name: 'A', dbName: null }], dbName: null },
    ]
    const models = [
      modelOf({
        name: 'Odd',
        fields: [
          field({ name: 'id', type: 'Int', isId: true }),
          field({ name: 'kind', type: 'Kind', kind: 'enum', default: 'GONE' }),
          field({ name: 'oid', type: 'Int', nativeType: ['Oid', []], default: -1 }),
          field({ name: 'amount', type: 'Decimal', default: 'lots' }),
          field({ name: 'far', type: 'DateTime', default: '12020-01-01T00:00:00Z' }),
          field({ name: 'flag', type: 'Boolean', default: 'yes' }),
          field({ name: 'mark', type: 'String', default: 'tab\there\u2028line\u0001end\r\0' }),
          field({
            name: 'blank',
            type: 'Int',
            isRequired: false,
            default: { name: 'dbgenerated', args: [''] },
          }),
          field({ name: 'code', type: 'Int', default: { name: 'uuid', args: [] } }),
        ],
      }),
    ] as const
    const plan = planEfCore({ models, enums }, options)
    expect(entityFile(plan, models[0]).code).toBe(`#nullable enable

using System;

namespace Models;

public partial class Odd
{
    public int Id { get; set; }

    public Kind Kind { get; set; }

    public uint Oid { get; set; }

    public decimal Amount { get; set; }

    public DateTime Far { get; set; }

    public bool Flag { get; set; }

    public string Mark { get; set; } = "tab\\there\\u2028line\\u0001end\\r\\0";

    public int? Blank { get; set; }

    public int Code { get; set; }
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using System;
using System.Collections.Generic;
using System.Numerics;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;
using Npgsql.Internal;
using Npgsql.Internal.Postgres;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Odd> Odds { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        npgsql.MapEnum<Kind>("Kind");
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
        // An NpgsqlDataSource passed to UseNpgsql is given the converter by the other MapEnums.
        foreach (var extension in ((IRelationalDbContextOptionsBuilderInfrastructure)npgsql).OptionsBuilder.Options.Extensions)
        {
            if (extension is RelationalOptionsExtension { ConnectionString: not null })
            {
                npgsql.ConfigureDataSource(dataSource =>
                {
#pragma warning disable NPG9001
                    dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
                });
            }
        }
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        dataSource.MapEnum<Kind>("Kind");
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
#pragma warning disable NPG9001
        dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresEnum<Kind>(name: "Kind");

        modelBuilder.Entity<Odd>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Odd_pkey");

            entity.ToTable("Odd");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Kind)
                .HasDefaultValueSql("'GONE'")
                .HasColumnName("kind");
            entity.Property(e => e.Oid)
                .HasDefaultValueSql("-1")
                .HasColumnType("oid")
                .HasColumnName("oid");
            entity.Property(e => e.Amount)
                .HasPrecision(65, 30)
                .HasDefaultValueSql("'lots'")
                .HasColumnName("amount");
            entity.Property(e => e.Far)
                .HasDefaultValueSql("'12020-01-01T00:00:00Z'")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("far");
            entity.Property(e => e.Flag)
                .HasDefaultValueSql("'yes'")
                .HasColumnName("flag");
            entity.Property(e => e.Mark)
                .ValueGeneratedNever()
                .HasDefaultValue("tab\\there\\u2028line\\u0001end\\r\\0")
                .HasColumnName("mark");
            entity.Property(e => e.Blank)
                .ValueGeneratedOnAdd()
                .HasColumnName("blank")
                .Metadata.SetValueGenerationStrategy(NpgsqlValueGenerationStrategy.None);
            entity.Property(e => e.Code).HasColumnName("code");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}

${WIDE_NUMERIC_CLASSES}
`)
  })

  it('falls back for shapes Prisma rejects, and follows a foreign key to a column no unique criterion covers', () => {
    const models = [
      modelOf({
        name: 'Rest',
        fields: [
          field({ name: 'id', type: 'Int', isId: true }),
          field({ name: 'code', type: 'String' }),
          field({ name: 'geo', type: 'String', nativeType: ['Geometry', []] }),
          field({
            name: 'ids',
            type: 'String',
            isList: true,
            isRequired: false,
            default: { name: 'uuid', args: [] },
          }),
          field({ name: 'seq', type: 'Int', default: { name: 'sequence', args: [] } }),
          field({ name: 'late', type: 'DateTime', default: '9999-12-31T23:00:00-05:00' }),
          field({
            name: 'masks',
            type: 'String',
            isList: true,
            isRequired: false,
            nativeType: ['VarBit', []],
            default: ['101', '11'],
          }),
          field({
            name: 'children',
            type: 'Child',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'ChildToRest',
          }),
        ],
      }),
      modelOf({
        name: 'Child',
        fields: [
          field({ name: 'id', type: 'Int', isId: true }),
          field({ name: 'code', type: 'String' }),
          field({
            name: 'rest',
            type: 'Rest',
            kind: 'object',
            relationName: 'ChildToRest',
            relationFromFields: ['code'],
            relationToFields: ['code'],
          }),
        ],
      }),
    ] as const
    const plan = planEfCore({ models, enums: [] }, options)
    expect(entityFile(plan, models[0]).code).toBe(`#nullable enable

using System;
using System.Collections;
using System.Collections.Generic;

namespace Models;

public partial class Rest
{
    public int Id { get; set; }

    public string Code { get; set; } = null!;

    public string Geo { get; set; } = null!;

    public List<string>? Ids { get; set; }

    public int Seq { get; set; }

    public DateTime Late { get; set; }

    public List<BitArray>? Masks { get; set; }

    public virtual ICollection<Child> Children { get; set; } = new List<Child>();
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using System;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Rest> Rests { get; set; }

    public virtual DbSet<Child> Children { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Rest>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Rest_pkey");

            entity.ToTable("Rest");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Code).HasColumnName("code");
            entity.Property(e => e.Geo).HasColumnName("geo");
            entity.Property(e => e.Ids).HasColumnName("ids");
            entity.Property(e => e.Seq).HasColumnName("seq");
            entity.Property(e => e.Late)
                .HasDefaultValueSql("'9999-12-31 23:00:00 -05:00'")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(3) without time zone")
                .HasColumnName("late");
            entity.Property(e => e.Masks)
                .HasDefaultValueSql("'{\\"101\\",\\"11\\"}'")
                .HasColumnName("masks");
        });

        modelBuilder.Entity<Child>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Child_pkey");

            entity.ToTable("Child");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Code).HasColumnName("code");

            entity.HasOne(d => d.Rest).WithMany(p => p.Children)
                .HasPrincipalKey(p => p.Code)
                .HasForeignKey(d => d.Code)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Child_code_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}
`)
  })
})

// DMMF leaves an `@ignore` field out of the model and keeps it in the indexes that list it.
describe('an index over an @ignore field', () => {
  it('is left out with the field', () => {
    const { plan } = fixture(`
datasource db {
  provider = "postgresql"
}

model RoleAssignment {
  id                   String  @id
  userId               String  @map("user_id")
  systemRole           String  @map("system_role")
  deprecatedOwnerOrgId String? @map("owner_org_id") @ignore

  @@unique([userId, deprecatedOwnerOrgId, systemRole], map: "role_assignments_user_org_role_key")
  @@index([deprecatedOwnerOrgId], map: "role_assignments_owner_org_id_idx")
  @@index([userId])
  @@map("role_assignments")
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<RoleAssignment> RoleAssignments { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<RoleAssignment>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("role_assignments_pkey");

            entity.ToTable("role_assignments");

            entity.HasIndex(e => e.UserId, "role_assignments_user_id_idx");

            entity.Property(e => e.Id).HasColumnName("id");
            entity.Property(e => e.UserId).HasColumnName("user_id");
            entity.Property(e => e.SystemRole).HasColumnName("system_role");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})

// The `where` of a partial index (the `partialIndexes` preview feature) is not in DMMF; without it
// the tables EnsureCreated makes hold every row unique, or index every row. (#256)
describe('a partial index', () => {
  const PARTIAL = `datasource db {
  provider = "postgresql"
}

generator client {
  provider        = "prisma-client"
  previewFeatures = ["partialIndexes"]
}

model User {
  id     Int     @id
  email  String
  handle String  @unique
  slug   String  @unique(where: raw("slug <> ''"))
  alive  Boolean
  note   String?
  posts  Post[]

  @@unique([email], where: raw("note IS NULL AND email NOT LIKE 'a\\\\_%'"))
  @@index([alive], where: { alive: true }, map: "user_alive")
  @@index([note], where: { note: "it's \\"x\\"" })
}

model Post {
  id         Int    @id
  authorSlug String
  author     User   @relation(fields: [authorSlug], references: [handle])
}

model Tag {
  code  String
  label String

  @@unique([code], where: raw("label <> ''"))
  @@unique([label])
}
`

  it('does not take the key for a partial index on the same fields', () => {
    const schema = `datasource db {
  provider = "postgresql"
}

generator client {
  provider        = "prisma-client"
  previewFeatures = ["partialIndexes"]
}

model A {
  id    Int    @id
  email String @unique

  @@index([id], where: raw("id > 0"))
}
`
    const { plan } = fixture(schema, { ...DEFAULT_OPTIONS, source: schema })
    const code = contextFile(plan).code
    expect(code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<A> As { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<A>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("A_pkey");

            entity.ToTable("A");

            entity.HasIndex(e => e.Email, "A_email_key").IsUnique();

            entity.HasIndex(e => e.Id, "A_id_idx").HasFilter("(id > 0)");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Email).HasColumnName("email");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('keeps its condition with HasFilter, and keys nothing', () => {
    const { plan } = fixture(PARTIAL, { ...DEFAULT_OPTIONS, source: PARTIAL })
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Post> Posts { get; set; }

    public virtual DbSet<Tag> Tags { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.HasAlternateKey(e => e.Handle).HasName("User_handle_key");

            entity.HasIndex(e => e.Slug, "User_slug_key")
                .IsUnique()
                .HasFilter("(slug <> '')");

            entity.HasIndex(e => e.Alive, "user_alive").HasFilter("(\\"alive\\" = true)");

            entity.HasIndex(e => e.Note, "User_note_idx").HasFilter("(\\"note\\" = 'it''s \\"x\\"')");

            entity.HasIndex(e => e.Email, "User_email_key")
                .IsUnique()
                .HasFilter("(note IS NULL AND email NOT LIKE 'a\\\\_%')");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Email).HasColumnName("email");
            entity.Property(e => e.Handle).HasColumnName("handle");
            entity.Property(e => e.Slug).HasColumnName("slug");
            entity.Property(e => e.Alive).HasColumnName("alive");
            entity.Property(e => e.Note).HasColumnName("note");
        });

        modelBuilder.Entity<Post>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Post_pkey");

            entity.ToTable("Post");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.AuthorSlug).HasColumnName("authorSlug");

            entity.HasOne(d => d.Author).WithMany(p => p.Posts)
                .HasPrincipalKey(p => p.Handle)
                .HasForeignKey(d => d.AuthorSlug)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Post_authorSlug_fkey");
        });

        modelBuilder.Entity<Tag>(entity =>
        {
            entity.HasKey(e => e.Label).HasName("Tag_label_key");

            entity.ToTable("Tag");

            entity.HasIndex(e => e.Code, "Tag_code_key")
                .IsUnique()
                .HasFilter("(label <> '')");

            entity.Property(e => e.Code).HasColumnName("code");
            entity.Property(e => e.Label).HasColumnName("label");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('stays a filtered index when a relation references its fields', () => {
    const schema = PARTIAL.replace('references: [handle]', 'references: [slug]')
    const { plan } = fixture(schema, { ...DEFAULT_OPTIONS, source: schema })
    const context = contextFile(plan).code
    expect(context).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Post> Posts { get; set; }

    public virtual DbSet<Tag> Tags { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.HasIndex(e => e.Handle, "User_handle_key").IsUnique();

            entity.HasIndex(e => e.Slug, "User_slug_key")
                .IsUnique()
                .HasFilter("(slug <> '')");

            entity.HasIndex(e => e.Alive, "user_alive").HasFilter("(\\"alive\\" = true)");

            entity.HasIndex(e => e.Note, "User_note_idx").HasFilter("(\\"note\\" = 'it''s \\"x\\"')");

            entity.HasIndex(e => e.Email, "User_email_key")
                .IsUnique()
                .HasFilter("(note IS NULL AND email NOT LIKE 'a\\\\_%')");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Email).HasColumnName("email");
            entity.Property(e => e.Handle).HasColumnName("handle");
            entity.Property(e => e.Slug).HasColumnName("slug");
            entity.Property(e => e.Alive).HasColumnName("alive");
            entity.Property(e => e.Note).HasColumnName("note");
        });

        modelBuilder.Entity<Post>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Post_pkey");

            entity.ToTable("Post");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.AuthorSlug).HasColumnName("authorSlug");

            entity.HasOne(d => d.Author).WithMany(p => p.Posts)
                .HasPrincipalKey(p => p.Slug)
                .HasForeignKey(d => d.AuthorSlug)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Post_authorSlug_fkey");
        });

        modelBuilder.Entity<Tag>(entity =>
        {
            entity.HasKey(e => e.Label).HasName("Tag_label_key");

            entity.ToTable("Tag");

            entity.HasIndex(e => e.Code, "Tag_code_key")
                .IsUnique()
                .HasFilter("(label <> '')");

            entity.Property(e => e.Code).HasColumnName("code");
            entity.Property(e => e.Label).HasColumnName("label");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('keeps its condition on SQLite', () => {
    const schema = PARTIAL.replace('"postgresql"', '"sqlite"')
    const { plan } = fixture(schema, { ...DEFAULT_OPTIONS, provider: 'sqlite', source: schema })
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Post> Posts { get; set; }

    public virtual DbSet<Tag> Tags { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.HasAlternateKey(e => e.Handle).HasName("User_handle_key");

            entity.HasIndex(e => e.Slug, "User_slug_key")
                .IsUnique()
                .HasFilter("(slug <> '')");

            entity.HasIndex(e => e.Alive, "user_alive").HasFilter("(\\"alive\\" = true)");

            entity.HasIndex(e => e.Note, "User_note_idx").HasFilter("(\\"note\\" = 'it''s \\"x\\"')");

            entity.HasIndex(e => e.Email, "User_email_key")
                .IsUnique()
                .HasFilter("(note IS NULL AND email NOT LIKE 'a\\\\_%')");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Email).HasColumnName("email");
            entity.Property(e => e.Handle).HasColumnName("handle");
            entity.Property(e => e.Slug).HasColumnName("slug");
            entity.Property(e => e.Alive).HasColumnName("alive");
            entity.Property(e => e.Note).HasColumnName("note");
        });

        modelBuilder.Entity<Post>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Post_pkey");

            entity.ToTable("Post");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.AuthorSlug).HasColumnName("authorSlug");

            entity.HasOne(d => d.Author).WithMany(p => p.Posts)
                .HasPrincipalKey(p => p.Handle)
                .HasForeignKey(d => d.AuthorSlug)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Post_authorSlug_fkey");
        });

        modelBuilder.Entity<Tag>(entity =>
        {
            entity.HasKey(e => e.Label).HasName("Tag_label_key");

            entity.ToTable("Tag");

            entity.HasIndex(e => e.Code, "Tag_code_key")
                .IsUnique()
                .HasFilter("(label <> '')");

            entity.Property(e => e.Code).HasColumnName("code");
            entity.Property(e => e.Label).HasColumnName("label");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})

describe('MySQL and SQLite', () => {
  const enumAndDates = `
enum Role {
  ADMIN
  MEMBER @map("member")
}

model Event {
  id   Int  @id
  role Role @default(MEMBER)
}
`

  it('stores an enum as its label through a converter, and names no Npgsql', () => {
    for (const provider of ['mysql', 'sqlite'] as const) {
      const { datamodel, plan } = fixture(
        `datasource db {\n  provider = "${provider}"\n}\n${enumAndDates}`,
        { ...DEFAULT_OPTIONS, provider },
      )
      const context = contextFile(plan).code
      expect(context).toBe(`#nullable enable

using System;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Event> Events { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Event>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Event_pkey");

            entity.ToTable("Event");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Role)
                .ValueGeneratedNever()
                .HasDefaultValue(Role.Member)
                .HasConversion<RoleConverter>()
                .HasColumnName("role");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class RoleConverter : ValueConverter<Role, string>
{
    public RoleConverter()
        : base(v => v == Role.Admin ? "ADMIN" : v == Role.Member ? "member" : v.ToString(), v => v == "ADMIN" ? Role.Admin : v == "member" ? Role.Member : Enum.Parse<Role>(v))
    {
    }
}
`)
      expect(enumFile(plan, enumOf(datamodel, 'Role')).code).toBe(`#nullable enable

namespace Models;

public enum Role
{
    Admin,

    Member,
}
`)
    }
  })

  it('writes a MySQL DateTime as its UTC clock, and a @db.Date and @db.Time as DateOnly and TimeOnly', () => {
    const { plan } = fixture(
      `
datasource db {
  provider = "mysql"
}

model Event {
  id    Int       @id
  at    DateTime  @default(now())
  seen  DateTime? @updatedAt
  day   DateTime  @db.Date
  clock DateTime  @db.Time(3)
}
`,
      { ...DEFAULT_OPTIONS, provider: 'mysql' },
    )
    const context = contextFile(plan).code
    expect(context).toBe(`#nullable enable

using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Microsoft.EntityFrameworkCore.ValueGeneration;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Event> Events { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Event>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Event_pkey");

            entity.ToTable("Event");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.At)
                .HasValueGenerator<UtcNowGenerator>()
                .HasDefaultValueSql("CURRENT_TIMESTAMP(3)")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("datetime(3)")
                .HasColumnName("at");
            entity.Property(e => e.Seen)
                .HasConversion<UtcClockConverter>()
                .HasColumnType("datetime(3)")
                .HasColumnName("seen");
            entity.Property(e => e.Day)
                .HasConversion<DateOnlyDateTimeConverter>()
                .HasColumnType("date")
                .HasColumnName("day");
            entity.Property(e => e.Clock)
                .HasConversion<TimeOnlyTimeSpanConverter>()
                .HasColumnType("time(3)")
                .HasColumnName("clock");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        StampUpdatedAt();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        StampUpdatedAt();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void StampUpdatedAt()
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries<Event>())
        {
            if ((entry.State == EntityState.Added && entry.Entity.Seen == default)
                || (entry.State == EntityState.Modified && !entry.Property(e => e.Seen).IsModified))
            {
                entry.Entity.Seen = now;
            }
        }
    }
}

file sealed class UtcNowGenerator : ValueGenerator<DateTime>
{
    public override bool GeneratesTemporaryValues => false;

    public override DateTime Next(EntityEntry entry) => DateTime.UtcNow;
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}

file sealed class DateOnlyDateTimeConverter : ValueConverter<DateOnly, DateTime>
{
    public DateOnlyDateTimeConverter()
        : base(v => v.ToDateTime(TimeOnly.MinValue), v => DateOnly.FromDateTime(v))
    {
    }
}

file sealed class TimeOnlyTimeSpanConverter : ValueConverter<TimeOnly, TimeSpan>
{
    public TimeOnlyTimeSpanConverter()
        : base(v => v.ToTimeSpan(), v => TimeOnly.FromTimeSpan(v))
    {
    }
}
`)
  })

  it('gives a MySQL string, decimal and binary column the type Prisma Migrate gives it', () => {
    const { plan } = fixture(
      `
datasource db {
  provider = "mysql"
}

model T {
  id     Int     @id
  name   String
  title  String  @db.VarChar(40)
  code   String  @db.Char(2)
  tt     String  @db.TinyText
  body   String  @db.Text
  mt     String  @db.MediumText
  lt     String  @db.LongText
  price  Decimal @db.Decimal(10, 2)
  digest Bytes   @db.VarBinary(16)
  fixed  Bytes   @db.Binary(16)
  tb     Bytes   @db.TinyBlob
  bl     Bytes   @db.Blob
  mb     Bytes   @db.MediumBlob
  raw    Bytes
}
`,
      { ...DEFAULT_OPTIONS, provider: 'mysql' },
    )
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<T> Ts { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<T>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("T_pkey");

            entity.ToTable("T");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Name)
                .HasMaxLength(191)
                .HasColumnName("name");
            entity.Property(e => e.Title)
                .HasMaxLength(40)
                .HasColumnName("title");
            entity.Property(e => e.Code)
                .HasMaxLength(2)
                .IsFixedLength()
                .HasColumnName("code");
            entity.Property(e => e.Tt)
                .HasColumnType("tinytext")
                .HasColumnName("tt");
            entity.Property(e => e.Body)
                .HasColumnType("text")
                .HasColumnName("body");
            entity.Property(e => e.Mt)
                .HasColumnType("mediumtext")
                .HasColumnName("mt");
            entity.Property(e => e.Lt)
                .HasColumnType("longtext")
                .HasColumnName("lt");
            entity.Property(e => e.Price)
                .HasPrecision(10, 2)
                .HasColumnName("price");
            entity.Property(e => e.Digest)
                .HasMaxLength(16)
                .HasColumnName("digest");
            entity.Property(e => e.Fixed)
                .HasMaxLength(16)
                .IsFixedLength()
                .HasColumnName("fixed");
            entity.Property(e => e.Tb)
                .HasColumnType("tinyblob")
                .HasColumnName("tb");
            entity.Property(e => e.Bl)
                .HasColumnType("blob")
                .HasColumnName("bl");
            entity.Property(e => e.Mb)
                .HasColumnType("mediumblob")
                .HasColumnName("mb");
            entity.Property(e => e.Raw)
                .HasColumnType("longblob")
                .HasColumnName("raw");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  // MySQL indexes a TEXT or BLOB column, and a column given a length:, by a prefix of it, which
  // Pomelo's HasPrefixLength writes: 0 for a whole column, none where the length covers it.
  it('writes a MySQL index prefix with HasPrefixLength, and keeps the TEXT and BLOB store types', () => {
    const { plan } = fixture(
      `
datasource db {
  provider = "mysql"
}

model T {
  id    Int    @id
  title String
  body  String @db.Text
  lt    String @db.LongText
  raw   Bytes
  uq    String @unique(length: 50) @db.Text
  whole String @db.VarChar(40)

  @@index([body(length: 100)])
  @@index([title, body(length: 100)])
  @@index([title(length: 10, sort: Desc)])
  @@index([lt(length: 50), raw(length: 8)])
  @@index([whole(length: 40)])
}

model K {
  code String @id(length: 10) @db.Text
}

model C {
  a String @db.Text
  b Int

  @@id([a(length: 20), b])
}

model P {
  id   Int    @id
  slug String @db.Text
  kids Kid[]

  @@unique([slug(length: 30)])
}

model Kid {
  id   Int    @id
  slug String @db.Text
  p    P      @relation(fields: [slug], references: [slug])
}
`,
      { ...DEFAULT_OPTIONS, provider: 'mysql' },
    )
    const code = contextFile(plan).code
    expect(code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<T> Ts { get; set; }

    public virtual DbSet<K> Ks { get; set; }

    public virtual DbSet<C> Cs { get; set; }

    public virtual DbSet<P> Ps { get; set; }

    public virtual DbSet<Kid> Kids { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<T>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("T_pkey");

            entity.ToTable("T");

            entity.HasIndex(e => e.Uq, "T_uq_key")
                .IsUnique()
                .HasPrefixLength(50);

            entity.HasIndex(e => e.Body, "T_body_idx").HasPrefixLength(100);

            entity.HasIndex(e => new { e.Title, e.Body }, "T_title_body_idx").HasPrefixLength(0, 100);

            entity.HasIndex(e => e.Title, "T_title_idx")
                .IsDescending(true)
                .HasPrefixLength(10);

            entity.HasIndex(e => new { e.Lt, e.Raw }, "T_lt_raw_idx").HasPrefixLength(50, 8);

            entity.HasIndex(e => e.Whole, "T_whole_idx");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Title)
                .HasMaxLength(191)
                .HasColumnName("title");
            entity.Property(e => e.Body)
                .HasColumnType("text")
                .HasColumnName("body");
            entity.Property(e => e.Lt)
                .HasColumnType("longtext")
                .HasColumnName("lt");
            entity.Property(e => e.Raw)
                .HasColumnType("longblob")
                .HasColumnName("raw");
            entity.Property(e => e.Uq)
                .HasColumnType("text")
                .HasColumnName("uq");
            entity.Property(e => e.Whole)
                .HasMaxLength(40)
                .HasColumnName("whole");
        });

        modelBuilder.Entity<K>(entity =>
        {
            entity.HasKey(e => e.Code)
                .HasName("K_pkey")
                .HasPrefixLength(10);

            entity.ToTable("K");

            entity.Property(e => e.Code)
                .HasColumnType("text")
                .HasColumnName("code");
        });

        modelBuilder.Entity<C>(entity =>
        {
            entity.HasKey(e => new { e.A, e.B })
                .HasName("C_pkey")
                .HasPrefixLength(20, 0);

            entity.ToTable("C");

            entity.Property(e => e.A)
                .HasColumnType("text")
                .HasColumnName("a");
            entity.Property(e => e.B).HasColumnName("b");
        });

        modelBuilder.Entity<P>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("P_pkey");

            entity.ToTable("P");

            entity.HasAlternateKey(e => e.Slug)
                .HasName("P_slug_key")
                .HasPrefixLength(30);

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Slug)
                .HasColumnType("text")
                .HasColumnName("slug");
        });

        modelBuilder.Entity<Kid>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Kid_pkey");

            entity.ToTable("Kid");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Slug)
                .HasColumnType("text")
                .HasColumnName("slug");

            entity.HasOne(d => d.P).WithMany(p => p.Kids)
                .HasPrincipalKey(p => p.Slug)
                .HasForeignKey(d => d.Slug)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Kid_slug_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('writes no prefix on PostgreSQL, which indexes a whole column', () => {
    const { plan } = fixture(`
datasource db {
  provider = "postgresql"
}

model T {
  id   Int    @id
  body String

  @@index([body])
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<T> Ts { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<T>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("T_pkey");

            entity.ToTable("T");

            entity.HasIndex(e => e.Body, "T_body_idx");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Body).HasColumnName("body");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  // MySQL refuses DEFAULT CURRENT_TIMESTAMP on a DATETIME(3): "Invalid default value". (#196)
  it('gives a MySQL now() default the precision of its column', () => {
    const { plan } = fixture(
      `
datasource db {
  provider = "mysql"
}

model Account {
  id        String    @id @default(cuid())
  createdAt DateTime  @default(now()) @map(name: "created_at")
  micros    DateTime  @default(now()) @db.DateTime(6)
  seconds   DateTime  @default(now()) @db.DateTime(0)
  stamp     DateTime  @default(now()) @db.Timestamp(2)
  maybe     DateTime? @default(now())
}
`,
      { ...DEFAULT_OPTIONS, provider: 'mysql' },
    )
    expect(contextFile(plan).code).toBe(`#nullable enable

using System;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Microsoft.EntityFrameworkCore.ValueGeneration;
using Visus.Cuid;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Account> Accounts { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Account>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Account_pkey");

            entity.ToTable("Account");

            entity.Property(e => e.Id)
                .HasValueGenerator<CuidGenerator>()
                .HasMaxLength(191)
                .HasColumnName("id");
            entity.Property(e => e.CreatedAt)
                .HasValueGenerator<UtcNowGenerator>()
                .HasDefaultValueSql("CURRENT_TIMESTAMP(3)")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("datetime(3)")
                .HasColumnName("created_at");
            entity.Property(e => e.Micros)
                .HasValueGenerator<UtcNowGenerator>()
                .HasDefaultValueSql("CURRENT_TIMESTAMP(6)")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("datetime(6)")
                .HasColumnName("micros");
            entity.Property(e => e.Seconds)
                .HasValueGenerator<UtcNowGenerator>()
                .HasDefaultValueSql("CURRENT_TIMESTAMP")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("datetime(0)")
                .HasColumnName("seconds");
            entity.Property(e => e.Stamp)
                .HasValueGenerator<UtcNowGenerator>()
                .HasDefaultValueSql("CURRENT_TIMESTAMP(2)")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("timestamp(2)")
                .HasColumnName("stamp");
            entity.Property(e => e.Maybe)
                .ValueGeneratedNever()
                .HasDefaultValueSql("CURRENT_TIMESTAMP(3)")
                .HasConversion<UtcClockConverter>()
                .HasColumnType("datetime(3)")
                .HasColumnName("maybe");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class CuidGenerator : ValueGenerator<string>
{
    public override bool GeneratesTemporaryValues => false;

#pragma warning disable VISLIB0001
    public override string Next(EntityEntry entry) => Cuid.NewCuid().ToString();
#pragma warning restore VISLIB0001
}

file sealed class UtcNowGenerator : ValueGenerator<DateTime>
{
    public override bool GeneratesTemporaryValues => false;

    public override DateTime Next(EntityEntry entry) => DateTime.UtcNow;
}

file sealed class UtcClockConverter : ValueConverter<DateTime, DateTime>
{
    public UtcClockConverter()
        : base(v => DateTime.SpecifyKind(v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v, DateTimeKind.Unspecified), v => DateTime.SpecifyKind(v, DateTimeKind.Utc))
    {
    }
}
`)
  })

  it('writes a SQLite DateTime as the text Prisma writes, and a literal default as the UTC instant', () => {
    const { datamodel, plan } = fixture(
      `
datasource db {
  provider = "sqlite"
}

model Event {
  id      Int      @id
  at      DateTime @default(now())
  literal DateTime @default("2024-01-15T10:30:00.000Z")
}
`,
      { ...DEFAULT_OPTIONS, provider: 'sqlite' },
    )
    const context = contextFile(plan).code
    expect(context).toBe(`#nullable enable

using System;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Microsoft.EntityFrameworkCore.ValueGeneration;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Event> Events { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Event>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Event_pkey");

            entity.ToTable("Event");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.At)
                .HasValueGenerator<UtcNowGenerator>()
                .HasDefaultValueSql("CURRENT_TIMESTAMP")
                .HasConversion<UtcTextConverter>()
                .HasColumnName("at");
            entity.Property(e => e.Literal)
                .ValueGeneratedNever()
                .HasDefaultValueSql("'2024-01-15 10:30:00 +00:00'")
                .HasConversion<UtcTextConverter>()
                .HasColumnName("literal");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class UtcNowGenerator : ValueGenerator<DateTime>
{
    public override bool GeneratesTemporaryValues => false;

    public override DateTime Next(EntityEntry entry) => DateTime.UtcNow;
}

file sealed class UtcTextConverter : ValueConverter<DateTime, string>
{
    public UtcTextConverter()
        : base(v => (v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'+00:00'", CultureInfo.InvariantCulture), v => DateTime.Parse(v, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal))
    {
    }
}
`)
    expect(entityFile(plan, model(datamodel, 'Event')).code).toBe(`#nullable enable

using System;

namespace Models;

public partial class Event
{
    public int Id { get; set; }

    public DateTime At { get; set; }

    public DateTime Literal { get; set; } = new DateTime(2024, 1, 15, 10, 30, 0, 0, DateTimeKind.Utc);
}
`)
  })
})

// DMMF lists a view among the models; the schema's text is what tells them apart. (#200)
describe('a Prisma view', () => {
  const VIEWS = `datasource db {
  provider = "postgresql"
  schemas  = ["public", "stats"]
}

generator client {
  provider        = "prisma-client"
  previewFeatures = ["views"]
}

model Booking {
  id Int @id

  @@schema("public")
}

view BookingTimeStatus {
  id          Int     @unique
  uid         String?
  eventTypeId Int?

  @@schema("public")
}

view DailyTotal {
  day   DateTime @db.Date
  total Int

  @@map("daily_totals")
  @@schema("stats")
}
`

  it('is mapped with ToView, and has no key without a unique', () => {
    const { plan } = fixture(VIEWS, { ...DEFAULT_OPTIONS, source: VIEWS })
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Booking> Bookings { get; set; }

    public virtual DbSet<BookingTimeStatus> BookingTimeStatuses { get; set; }

    public virtual DbSet<DailyTotal> DailyTotals { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Booking>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Booking_pkey");

            entity.ToTable("Booking", "public");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<BookingTimeStatus>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("BookingTimeStatus_id_key");

            entity.ToView("BookingTimeStatus", "public");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Uid).HasColumnName("uid");
            entity.Property(e => e.EventTypeId).HasColumnName("eventTypeId");
        });

        modelBuilder.Entity<DailyTotal>(entity =>
        {
            entity.HasNoKey();

            entity.ToView("daily_totals", "stats");

            entity.Property(e => e.Day).HasColumnName("day");
            entity.Property(e => e.Total).HasColumnName("total");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('stays a table when the schema text is not given', () => {
    const { plan } = fixture(VIEWS)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Booking> Bookings { get; set; }

    public virtual DbSet<BookingTimeStatus> BookingTimeStatuses { get; set; }

    public virtual DbSet<DailyTotal> DailyTotals { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Booking>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Booking_pkey");

            entity.ToTable("Booking", "public");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<BookingTimeStatus>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("BookingTimeStatus_id_key");

            entity.ToTable("BookingTimeStatus", "public");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Uid).HasColumnName("uid");
            entity.Property(e => e.EventTypeId).HasColumnName("eventTypeId");
        });

        modelBuilder.Entity<DailyTotal>(entity =>
        {
            entity.HasNoKey();

            entity.ToTable("daily_totals", "stats");

            entity.Property(e => e.Day).HasColumnName("day");
            entity.Property(e => e.Total).HasColumnName("total");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})

// Npgsql refuses to read a numeric of more than 28 decimal places into a decimal, whatever the
// value: "Numeric value does not fit in a System.Decimal". (#202)
describe('a numeric System.Decimal cannot hold as it is', () => {
  const WIDE = `datasource db {
  provider = "postgresql"
}

model Field {
  id        Int       @id @default(autoincrement())
  positionX Decimal   @default(0)
  positionY Decimal   @default(0)
  ratio     Decimal?  @db.Decimal(40, 30)
  amounts   Decimal[]
  price     Decimal   @db.Decimal(12, 2)
}
`

  it('hands Npgsql a converter that reads it, through MapEnums', () => {
    const { datamodel, plan } = fixture(WIDE)
    expect(contextFile(plan).code).toBe(`#nullable enable

using System;
using System.Collections.Generic;
using System.Numerics;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;
using Npgsql.Internal;
using Npgsql.Internal.Postgres;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Field> Fields { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
        // An NpgsqlDataSource passed to UseNpgsql is given the converter by the other MapEnums.
        foreach (var extension in ((IRelationalDbContextOptionsBuilderInfrastructure)npgsql).OptionsBuilder.Options.Extensions)
        {
            if (extension is RelationalOptionsExtension { ConnectionString: not null })
            {
                npgsql.ConfigureDataSource(dataSource =>
                {
#pragma warning disable NPG9001
                    dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
                });
            }
        }
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        // Reads a numeric of more than 28 decimal places, such as numeric(65,30), into a decimal.
#pragma warning disable NPG9001
        dataSource.AddTypeInfoResolverFactory(new WideNumericResolverFactory());
#pragma warning restore NPG9001
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Field>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Field_pkey");

            entity.ToTable("Field");

            entity.Property(e => e.Id)
                .UseSerialColumn()
                .HasColumnName("id");
            entity.Property(e => e.PositionX)
                .ValueGeneratedNever()
                .HasPrecision(65, 30)
                .HasDefaultValue(0m)
                .HasColumnName("positionX");
            entity.Property(e => e.PositionY)
                .ValueGeneratedNever()
                .HasPrecision(65, 30)
                .HasDefaultValue(0m)
                .HasColumnName("positionY");
            entity.Property(e => e.Ratio)
                .HasPrecision(40, 30)
                .HasColumnName("ratio");
            entity.Property(e => e.Amounts)
                .HasColumnType("numeric(65,30)[]")
                .HasColumnName("amounts");
            entity.Property(e => e.Price)
                .HasPrecision(12, 2)
                .HasColumnName("price");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

${WIDE_NUMERIC_CLASSES}
`)
    expect(entityFile(plan, model(datamodel, 'Field')).code).toBe(`#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class Field
{
    public int Id { get; set; }

    public decimal PositionX { get; set; } = 0m;

    public decimal PositionY { get; set; } = 0m;

    public decimal? Ratio { get; set; }

    public List<decimal>? Amounts { get; set; }

    public decimal Price { get; set; }
}
`)
  })

  it('writes no converter where every scale fits, or on another provider', () => {
    const narrow = `
model Field {
  id    Int      @id
  price Decimal  @db.Decimal(38, 28)
  bare  Decimal? @db.Decimal
  money Decimal  @db.Money
}
`
    const postgres = contextFile(
      fixture(`datasource db {\n  provider = "postgresql"\n}\n${narrow}`).plan,
    ).code
    expect(postgres).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Field> Fields { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Field>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Field_pkey");

            entity.ToTable("Field");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Price)
                .HasPrecision(38, 28)
                .HasColumnName("price");
            entity.Property(e => e.Bare).HasColumnName("bare");
            entity.Property(e => e.Money)
                .HasColumnType("money")
                .HasColumnName("money");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
    const wide = `
model Field {
  id        Int     @id
  positionX Decimal @default(0)
}
`
    const mysql = contextFile(
      fixture(`datasource db {\n  provider = "mysql"\n}\n${wide}`, {
        ...DEFAULT_OPTIONS,
        provider: 'mysql',
      }).plan,
    ).code
    expect(mysql).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Field> Fields { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Field>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Field_pkey");

            entity.ToTable("Field");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.PositionX)
                .ValueGeneratedNever()
                .HasPrecision(65, 30)
                .HasDefaultValue(0m)
                .HasColumnName("positionX");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
    const sqlite = contextFile(
      fixture(`datasource db {\n  provider = "sqlite"\n}\n${wide}`, {
        ...DEFAULT_OPTIONS,
        provider: 'sqlite',
      }).plan,
    ).code
    expect(sqlite).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Field> Fields { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Field>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Field_pkey");

            entity.ToTable("Field");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.PositionX)
                .ValueGeneratedNever()
                .HasDefaultValue(0m)
                .HasColumnName("positionX");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})

describe('EF Core on a MySQL Boolean @db.Bit(1)', () => {
  it('keeps a bool and gives it the bit(1) store type Prisma makes', () => {
    const schema = `
datasource db {
  provider = "mysql"
}

model F {
  id   Int     @id
  on   Boolean @default(true) @db.Bit(1)
  off  Boolean @db.Bit(1)
}
`
    const { datamodel, plan } = fixture(schema, { ...DEFAULT_OPTIONS, provider: 'mysql' })
    expect(entityFile(plan, model(datamodel, 'F')).code).toBe(`#nullable enable

namespace Models;

public partial class F
{
    public int Id { get; set; }

    public bool On { get; set; } = true;

    public bool Off { get; set; }
}
`)
    const context = contextFile(plan).code
    expect(context).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<F> Fs { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<F>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("F_pkey");

            entity.ToTable("F");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.On)
                .ValueGeneratedNever()
                .HasDefaultValue(true)
                .HasColumnType("bit(1)")
                .HasColumnName("on");
            entity.Property(e => e.Off)
                .HasColumnType("bit(1)")
                .HasColumnName("off");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})

// Both MySQL providers map a bit(n) column to a ulong; a byte[] would be their longblob, which MySQL
// cannot index without a prefix (#402).
describe('EF Core on a MySQL Bytes @db.Bit(n)', () => {
  it('types it as the ulong its bit(n) column maps to, its default the big-endian number of the bytes', () => {
    const schema = `
datasource db {
  provider = "mysql"
}

model Flags {
  id    Int    @id
  bits  Bytes  @default("AQI=") @db.Bit(16)
  one   Bytes  @default("AAE=") @db.Bit(1)
  wide  Bytes  @default("//////////8=") @db.Bit(64)
  big   Bytes  @default("////////////") @db.Bit(64)
  mask  Bytes? @db.Bit(4)

  @@index([bits])
}
`
    const { datamodel, plan } = fixture(schema, { ...DEFAULT_OPTIONS, provider: 'mysql' })
    expect(entityFile(plan, model(datamodel, 'Flags')).code).toBe(`#nullable enable

namespace Models;

public partial class Flags
{
    public int Id { get; set; }

    public ulong Bits { get; set; } = 258UL;

    public ulong One { get; set; } = 1UL;

    public ulong Wide { get; set; } = 18446744073709551615UL;

    public ulong Big { get; set; }

    public ulong? Mask { get; set; }
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Flags> Flags { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Flags>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Flags_pkey");

            entity.ToTable("Flags");

            entity.HasIndex(e => e.Bits, "Flags_bits_idx");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Bits)
                .ValueGeneratedNever()
                .HasDefaultValue(258UL)
                .HasColumnType("bit(16)")
                .HasColumnName("bits");
            entity.Property(e => e.One)
                .ValueGeneratedNever()
                .HasDefaultValue(1UL)
                .HasColumnType("bit(1)")
                .HasColumnName("one");
            entity.Property(e => e.Wide)
                .ValueGeneratedNever()
                .HasDefaultValue(18446744073709551615UL)
                .HasColumnType("bit(64)")
                .HasColumnName("wide");
            entity.Property(e => e.Big)
                .HasColumnType("bit(64)")
                .HasColumnName("big");
            entity.Property(e => e.Mask)
                .HasColumnType("bit(4)")
                .HasColumnName("mask");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})

// Pomelo maps each MySQL integer and float column to a CLR type of its own: in any other, EF Core
// casts unchecked and writes an out-of-range value as another number.
describe('EF Core on MySQL integer and float columns', () => {
  const schema = `
datasource db {
  provider = "mysql"
}

model N {
  id    Int     @id @db.UnsignedInt
  ti    Int     @default(-5) @db.TinyInt
  si    Int     @default(7) @db.SmallInt
  mi    Int     @db.MediumInt
  uti   Int     @default(200) @db.UnsignedTinyInt
  usi   Int     @db.UnsignedSmallInt
  umi   Int     @db.UnsignedMediumInt
  yr    Int     @default(2024) @db.Year
  ubi   BigInt  @default(9007199254740993) @db.UnsignedBigInt
  fl    Float   @default(1.5) @db.Float
  flag  Boolean @db.TinyInt
  opt   Int?    @db.SmallInt
  kids  Kid[]
  tags  Tag[]
}

model Kid {
  id  BigInt @id @default(autoincrement()) @db.UnsignedBigInt
  nId Int    @db.UnsignedInt
  n   N      @relation(fields: [nId], references: [id])
}

model Tag {
  id Int @id @default(autoincrement()) @db.UnsignedSmallInt
  ns N[]
}

model B {
  id Int @id @default(autoincrement()) @db.UnsignedTinyInt
}
`

  it('types each column as Pomelo maps it, with its typed default, and a Boolean @db.TinyInt a bool', () => {
    const { datamodel, plan } = fixture(schema, { ...DEFAULT_OPTIONS, provider: 'mysql' })
    expect(entityFile(plan, model(datamodel, 'N')).code).toBe(`#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class N
{
    public uint Id { get; set; }

    public sbyte Ti { get; set; } = (sbyte)-5;

    public short Si { get; set; } = (short)7;

    public int Mi { get; set; }

    public byte Uti { get; set; } = (byte)200;

    public ushort Usi { get; set; }

    public uint Umi { get; set; }

    public short Yr { get; set; } = (short)2024;

    public ulong Ubi { get; set; } = 9007199254740993UL;

    public float Fl { get; set; } = 1.5f;

    public bool Flag { get; set; }

    public short? Opt { get; set; }

    public virtual ICollection<Kid> Kids { get; set; } = new List<Kid>();

    public virtual ICollection<Tag> Tags { get; set; } = new List<Tag>();
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<N> Ns { get; set; }

    public virtual DbSet<Kid> Kids { get; set; }

    public virtual DbSet<Tag> Tags { get; set; }

    public virtual DbSet<B> Bs { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<N>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("N_pkey");

            entity.ToTable("N");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Ti)
                .ValueGeneratedNever()
                .HasDefaultValue((sbyte)-5)
                .HasColumnName("ti");
            entity.Property(e => e.Si)
                .ValueGeneratedNever()
                .HasDefaultValue((short)7)
                .HasColumnName("si");
            entity.Property(e => e.Mi)
                .HasColumnType("mediumint")
                .HasColumnName("mi");
            entity.Property(e => e.Uti)
                .ValueGeneratedNever()
                .HasDefaultValue((byte)200)
                .HasColumnName("uti");
            entity.Property(e => e.Usi).HasColumnName("usi");
            entity.Property(e => e.Umi)
                .HasColumnType("mediumint unsigned")
                .HasColumnName("umi");
            entity.Property(e => e.Yr)
                .ValueGeneratedNever()
                .HasDefaultValue((short)2024)
                .HasColumnType("year")
                .HasColumnName("yr");
            entity.Property(e => e.Ubi)
                .ValueGeneratedNever()
                .HasDefaultValue(9007199254740993UL)
                .HasColumnName("ubi");
            entity.Property(e => e.Fl)
                .ValueGeneratedNever()
                .HasDefaultValue(1.5f)
                .HasColumnName("fl");
            entity.Property(e => e.Flag).HasColumnName("flag");
            entity.Property(e => e.Opt).HasColumnName("opt");

            entity.HasMany(d => d.Tags).WithMany(p => p.Ns)
                .UsingEntity<Dictionary<string, object>>(
                    "_NToTag",
                    r => r.HasOne<Tag>().WithMany()
                        .HasForeignKey("B")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_NToTag_B_fkey"),
                    l => l.HasOne<N>().WithMany()
                        .HasForeignKey("A")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_NToTag_A_fkey"),
                    j =>
                    {
                        j.HasKey("A", "B").HasName("_NToTag_AB_pkey");
                        j.ToTable("_NToTag");
                        j.HasIndex(new[] { "B" }, "_NToTag_B_index");
                    });
        });

        modelBuilder.Entity<Kid>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Kid_pkey");

            entity.ToTable("Kid");

            entity.Property(e => e.Id).HasColumnName("id");
            entity.Property(e => e.NId).HasColumnName("nId");

            entity.HasOne(d => d.N).WithMany(p => p.Kids)
                .HasForeignKey(d => d.NId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Kid_nId_fkey");
        });

        modelBuilder.Entity<Tag>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Tag_pkey");

            entity.ToTable("Tag");

            entity.Property(e => e.Id).HasColumnName("id");
        });

        modelBuilder.Entity<B>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("B_pkey");

            entity.ToTable("B");

            entity.Property(e => e.Id)
                .ValueGeneratedOnAdd()
                .HasColumnName("id");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('types a key and its foreign key alike, and leaves a lone sbyte, ushort or ulong key to EF Core', () => {
    const { datamodel, plan } = fixture(schema, { ...DEFAULT_OPTIONS, provider: 'mysql' })
    expect(entityFile(plan, model(datamodel, 'Kid')).code).toBe(`#nullable enable

namespace Models;

public partial class Kid
{
    public ulong Id { get; set; }

    public uint NId { get; set; }

    public virtual N N { get; set; } = null!;
}
`)
    expect(entityFile(plan, model(datamodel, 'Tag')).code).toBe(`#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class Tag
{
    public ushort Id { get; set; }

    public virtual ICollection<N> Ns { get; set; } = new List<N>();
}
`)
    const context = contextFile(plan).code
    expect(context).toBe(`#nullable enable

using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<N> Ns { get; set; }

    public virtual DbSet<Kid> Kids { get; set; }

    public virtual DbSet<Tag> Tags { get; set; }

    public virtual DbSet<B> Bs { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<N>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("N_pkey");

            entity.ToTable("N");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Ti)
                .ValueGeneratedNever()
                .HasDefaultValue((sbyte)-5)
                .HasColumnName("ti");
            entity.Property(e => e.Si)
                .ValueGeneratedNever()
                .HasDefaultValue((short)7)
                .HasColumnName("si");
            entity.Property(e => e.Mi)
                .HasColumnType("mediumint")
                .HasColumnName("mi");
            entity.Property(e => e.Uti)
                .ValueGeneratedNever()
                .HasDefaultValue((byte)200)
                .HasColumnName("uti");
            entity.Property(e => e.Usi).HasColumnName("usi");
            entity.Property(e => e.Umi)
                .HasColumnType("mediumint unsigned")
                .HasColumnName("umi");
            entity.Property(e => e.Yr)
                .ValueGeneratedNever()
                .HasDefaultValue((short)2024)
                .HasColumnType("year")
                .HasColumnName("yr");
            entity.Property(e => e.Ubi)
                .ValueGeneratedNever()
                .HasDefaultValue(9007199254740993UL)
                .HasColumnName("ubi");
            entity.Property(e => e.Fl)
                .ValueGeneratedNever()
                .HasDefaultValue(1.5f)
                .HasColumnName("fl");
            entity.Property(e => e.Flag).HasColumnName("flag");
            entity.Property(e => e.Opt).HasColumnName("opt");

            entity.HasMany(d => d.Tags).WithMany(p => p.Ns)
                .UsingEntity<Dictionary<string, object>>(
                    "_NToTag",
                    r => r.HasOne<Tag>().WithMany()
                        .HasForeignKey("B")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_NToTag_B_fkey"),
                    l => l.HasOne<N>().WithMany()
                        .HasForeignKey("A")
                        .OnDelete(DeleteBehavior.Cascade)
                        .HasConstraintName("_NToTag_A_fkey"),
                    j =>
                    {
                        j.HasKey("A", "B").HasName("_NToTag_AB_pkey");
                        j.ToTable("_NToTag");
                        j.HasIndex(new[] { "B" }, "_NToTag_B_index");
                    });
        });

        modelBuilder.Entity<Kid>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Kid_pkey");

            entity.ToTable("Kid");

            entity.Property(e => e.Id).HasColumnName("id");
            entity.Property(e => e.NId).HasColumnName("nId");

            entity.HasOne(d => d.N).WithMany(p => p.Kids)
                .HasForeignKey(d => d.NId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Kid_nId_fkey");
        });

        modelBuilder.Entity<Tag>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Tag_pkey");

            entity.ToTable("Tag");

            entity.Property(e => e.Id).HasColumnName("id");
        });

        modelBuilder.Entity<B>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("B_pkey");

            entity.ToTable("B");

            entity.Property(e => e.Id)
                .ValueGeneratedOnAdd()
                .HasColumnName("id");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
    // EF Core makes no byte column AUTO_INCREMENT by itself.
  })

  // A constant outside the type does not compile (CS0221, CS0594): such a default is the column's.
  it('leaves a default outside its C# type to the column', () => {
    const { datamodel, plan } = fixture(
      `
datasource db {
  provider = "mysql"
}

model O {
  id Int   @id
  ti Int   @default(300) @db.TinyInt
  us Int   @default(70000) @db.UnsignedSmallInt
  fl Float @default(1000000000000000000000000000000000000000.0) @db.Float
}
`,
      { ...DEFAULT_OPTIONS, provider: 'mysql' },
    )
    const entity = entityFile(plan, model(datamodel, 'O')).code
    expect(entity).toBe(`#nullable enable

namespace Models;

public partial class O
{
    public int Id { get; set; }

    public sbyte Ti { get; set; }

    public ushort Us { get; set; }

    public float Fl { get; set; }
}
`)

    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<O> Os { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<O>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("O_pkey");

            entity.ToTable("O");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Ti)
                .HasDefaultValueSql("300")
                .HasColumnName("ti");
            entity.Property(e => e.Us)
                .HasDefaultValueSql("70000")
                .HasColumnName("us");
            entity.Property(e => e.Fl)
                .HasDefaultValueSql("1.0000000000000001e+39")
                .HasColumnName("fl");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('leaves PostgreSQL, whose SmallInt was already a short, as it was', () => {
    const { datamodel, plan } = fixture(`
datasource db {
  provider = "postgresql"
}

model P {
  id Int   @id
  s  Int   @db.SmallInt
  f  Float @db.Real
}
`)
    expect(entityFile(plan, model(datamodel, 'P')).code).toBe(`#nullable enable

namespace Models;

public partial class P
{
    public int Id { get; set; }

    public short S { get; set; }

    public float F { get; set; }
}
`)
  })
})

// EF Core refuses a foreign key whose CLR type is not its key's: the foreign key takes the key's
// type and keeps the column Prisma makes for it.
describe('a foreign key whose integer type differs from its key', () => {
  it('types an Int foreign key to a PostgreSQL @db.SmallInt key as the key, converted to its int column', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model U {
  id Int @id @db.SmallInt
  ps P[]
}

model P {
  id  Int @id
  uId Int @default(1)
  u   U   @relation(fields: [uId], references: [id])
}
`
    const { datamodel, plan } = fixture(schema)
    expect(entityFile(plan, model(datamodel, 'P')).code).toBe(`#nullable enable

namespace Models;

public partial class P
{
    public int Id { get; set; }

    public short UId { get; set; } = (short)1;

    public virtual U U { get; set; } = null!;
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<U> Us { get; set; }

    public virtual DbSet<P> Ps { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<U>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("U_pkey");

            entity.ToTable("U");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<P>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("P_pkey");

            entity.ToTable("P");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.UId)
                .ValueGeneratedNever()
                .HasConversion<int>(v => checked((int)v), v => checked((short)v))
                .HasDefaultValue((short)1)
                .HasColumnName("uId");

            entity.HasOne(d => d.U).WithMany(p => p.Ps)
                .HasForeignKey(d => d.UId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("P_uId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('types an Int foreign key to a MySQL @db.UnsignedInt key as the key, converted to its int column', () => {
    const schema = `
datasource db {
  provider     = "mysql"
  relationMode = "prisma"
}

model U {
  id Int @id @db.UnsignedInt
  ps P[]
}

model P {
  id  Int @id
  uId Int
  u   U   @relation(fields: [uId], references: [id])

  @@index([uId])
}
`
    const { datamodel, plan } = fixture(schema, { ...DEFAULT_OPTIONS, provider: 'mysql' })
    expect(entityFile(plan, model(datamodel, 'P')).code).toBe(`#nullable enable

namespace Models;

public partial class P
{
    public int Id { get; set; }

    public uint UId { get; set; }

    public virtual U U { get; set; } = null!;
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<U> Us { get; set; }

    public virtual DbSet<P> Ps { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<U>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("U_pkey");

            entity.ToTable("U");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<P>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("P_pkey");

            entity.ToTable("P");

            entity.HasIndex(e => e.UId, "P_uId_idx");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.UId)
                .HasConversion<int>(v => checked((int)v), v => checked((uint)v))
                .HasColumnName("uId");

            entity.HasOne(d => d.U).WithMany(p => p.Ps)
                .HasForeignKey(d => d.UId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("P_uId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  // A key wider than the column of its foreign key: a value the column cannot hold throws on save.
  it('converts checked to a @db.SmallInt foreign key column of an Int key', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model U {
  id Int @id
  ps P[]
}

model P {
  id  Int @id
  uId Int @db.SmallInt
  u   U   @relation(fields: [uId], references: [id])
}
`
    const { datamodel, plan } = fixture(schema)
    expect(entityFile(plan, model(datamodel, 'P')).code).toBe(`#nullable enable

namespace Models;

public partial class P
{
    public int Id { get; set; }

    public int UId { get; set; }

    public virtual U U { get; set; } = null!;
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<U> Us { get; set; }

    public virtual DbSet<P> Ps { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<U>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("U_pkey");

            entity.ToTable("U");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<P>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("P_pkey");

            entity.ToTable("P");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.UId)
                .HasConversion<short>(v => checked((short)v), v => checked((int)v))
                .HasColumnName("uId");

            entity.HasOne(d => d.U).WithMany(p => p.Ps)
                .HasForeignKey(d => d.UId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("P_uId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('types an Int foreign key to a PostgreSQL @db.Oid key as the uint key', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model U {
  id Int @id @db.Oid
  ps P[]
}

model P {
  id  Int @id
  uId Int
  u   U   @relation(fields: [uId], references: [id])
}
`
    const { datamodel, plan } = fixture(schema)
    expect(entityFile(plan, model(datamodel, 'P')).code).toBe(`#nullable enable

namespace Models;

public partial class P
{
    public int Id { get; set; }

    public uint UId { get; set; }

    public virtual U U { get; set; } = null!;
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<U> Us { get; set; }

    public virtual DbSet<P> Ps { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<U>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("U_pkey");

            entity.ToTable("U");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnType("oid")
                .HasColumnName("id");
        });

        modelBuilder.Entity<P>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("P_pkey");

            entity.ToTable("P");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.UId)
                .HasConversion<int>(v => checked((int)v), v => checked((uint)v))
                .HasColumnName("uId");

            entity.HasOne(d => d.U).WithMany(p => p.Ps)
                .HasForeignKey(d => d.UId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("P_uId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('follows a key that is itself a foreign key, and converts an optional foreign key', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model A {
  id Int @id @db.SmallInt
  b  B?
}

model B {
  id Int  @id
  a  A    @relation(fields: [id], references: [id])
  cs C[]
}

model C {
  id  Int  @id
  bId Int?
  b   B?   @relation(fields: [bId], references: [id])
}
`
    const { datamodel, plan } = fixture(schema)
    expect(entityFile(plan, model(datamodel, 'B')).code).toBe(`#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class B
{
    public short Id { get; set; }

    public virtual A A { get; set; } = null!;

    public virtual ICollection<C> Cs { get; set; } = new List<C>();
}
`)
    expect(entityFile(plan, model(datamodel, 'C')).code).toBe(`#nullable enable

namespace Models;

public partial class C
{
    public int Id { get; set; }

    public short? BId { get; set; }

    public virtual B? B { get; set; }
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<A> As { get; set; }

    public virtual DbSet<B> Bs { get; set; }

    public virtual DbSet<C> Cs { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<A>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("A_pkey");

            entity.ToTable("A");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<B>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("B_pkey");

            entity.ToTable("B");

            entity.Property(e => e.Id)
                .HasConversion<int>(v => checked((int)v), v => checked((short)v))
                .HasColumnName("id");

            entity.HasOne(d => d.A).WithOne(p => p.B)
                .HasForeignKey<B>(d => d.Id)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("B_id_fkey");
        });

        modelBuilder.Entity<C>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("C_pkey");

            entity.ToTable("C");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.BId)
                .HasConversion<int>(v => checked((int)v), v => checked((short)v))
                .HasColumnName("bId");

            entity.HasOne(d => d.B).WithMany(p => p.Cs)
                .HasForeignKey(d => d.BId)
                .OnDelete(DeleteBehavior.SetNull)
                .HasConstraintName("C_bId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  // Npgsql makes an identity column by the type a property is stored as, here the int column.
  it('keeps a dbgenerated() foreign key of a converted type out of identity', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model U {
  id Int @id @db.Oid
  ps P[]
}

model P {
  id  Int @id
  uId Int @default(dbgenerated())
  u   U   @relation(fields: [uId], references: [id])
}
`
    const { plan } = fixture(schema)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<U> Us { get; set; }

    public virtual DbSet<P> Ps { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<U>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("U_pkey");

            entity.ToTable("U");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnType("oid")
                .HasColumnName("id");
        });

        modelBuilder.Entity<P>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("P_pkey");

            entity.ToTable("P");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.UId)
                .ValueGeneratedOnAdd()
                .HasConversion<int>(v => checked((int)v), v => checked((uint)v))
                .HasColumnName("uId")
                .Metadata.SetValueGenerationStrategy(NpgsqlValueGenerationStrategy.None);

            entity.HasOne(d => d.U).WithMany(p => p.Ps)
                .HasForeignKey(d => d.UId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("P_uId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('leaves a foreign key of the type of its key as it is', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model U {
  id Int @id @db.SmallInt
  ps P[]
}

model P {
  id  Int @id
  uId Int @db.SmallInt
  u   U   @relation(fields: [uId], references: [id])
}
`
    const { datamodel, plan } = fixture(schema)
    expect(entityFile(plan, model(datamodel, 'P')).code).toBe(`#nullable enable

namespace Models;

public partial class P
{
    public int Id { get; set; }

    public short UId { get; set; }

    public virtual U U { get; set; } = null!;
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<U> Us { get; set; }

    public virtual DbSet<P> Ps { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<U>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("U_pkey");

            entity.ToTable("U");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<P>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("P_pkey");

            entity.ToTable("P");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.UId).HasColumnName("uId");

            entity.HasOne(d => d.U).WithMany(p => p.Ps)
                .HasForeignKey(d => d.UId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("P_uId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})

// EF Core compares the values of a key or a unique index, and refuses a CLR type that cannot be
// compared: NpgsqlInet, and a List<T>.
describe('a unique index over a column whose CLR type cannot be compared', () => {
  const schema = `
datasource db {
  provider = "postgresql"
}

model Recipient {
  id        BigInt  @id @default(autoincrement())
  ipAddress String  @db.Inet
  lastIp    String? @db.Inet
  actorId   Int

  @@unique([ipAddress, actorId])
}

model Conversation {
  id                    Int      @id @default(autoincrement())
  accountId             Int
  participantAccountIds BigInt[]
  tags                  String[]

  @@unique([accountId, participantAccountIds])
}
`

  it('holds an inet of the index as text converted to NpgsqlInet, and leaves another inet alone', () => {
    const { datamodel, plan } = fixture(schema)
    expect(entityFile(plan, model(datamodel, 'Recipient')).code).toBe(`#nullable enable

using NpgsqlTypes;

namespace Models;

public partial class Recipient
{
    public long Id { get; set; }

    public string IpAddress { get; set; } = null!;

    public NpgsqlInet? LastIp { get; set; }

    public int ActorId { get; set; }
}
`)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;
using NpgsqlTypes;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Recipient> Recipients { get; set; }

    public virtual DbSet<Conversation> Conversations { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Recipient>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Recipient_pkey");

            entity.ToTable("Recipient");

            entity.HasIndex(e => new { e.IpAddress, e.ActorId }, "Recipient_ipAddress_actorId_key").IsUnique();

            entity.Property(e => e.Id)
                .UseSerialColumn()
                .HasColumnName("id");
            entity.Property(e => e.IpAddress)
                .HasConversion(v => new NpgsqlInet(v), v => v.ToString(), new ValueComparer<string>((a, b) => a == null ? b == null : b != null && new NpgsqlInet(a).Equals(new NpgsqlInet(b)), v => v == null ? 0 : new NpgsqlInet(v).GetHashCode()))
                .HasColumnName("ipAddress");
            entity.Property(e => e.LastIp).HasColumnName("lastIp");
            entity.Property(e => e.ActorId).HasColumnName("actorId");
        });

        modelBuilder.Entity<Conversation>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Conversation_pkey");

            entity.ToTable("Conversation");

            entity.HasIndex(e => new { e.AccountId, e.ParticipantAccountIds }, "Conversation_accountId_participantAccountIds_key").IsUnique();

            entity.Property(e => e.Id)
                .UseSerialColumn()
                .HasColumnName("id");
            entity.Property(e => e.AccountId).HasColumnName("accountId");
            entity.Property(e => e.ParticipantAccountIds).HasColumnName("participantAccountIds");
            entity.Property(e => e.Tags).HasColumnName("tags");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('holds the foreign key of an inet key as the same text', () => {
    const { datamodel, plan } = fixture(`
datasource db {
  provider = "postgresql"
}

model Device {
  ip    String @id @db.Inet
  pings Ping[]
}

model Ping {
  id       Int    @id
  deviceIp String @db.Inet
  device   Device @relation(fields: [deviceIp], references: [ip])
}
`)
    expect(entityFile(plan, model(datamodel, 'Ping')).code).toBe(`#nullable enable

namespace Models;

public partial class Ping
{
    public int Id { get; set; }

    public string DeviceIp { get; set; } = null!;

    public virtual Device Device { get; set; } = null!;
}
`)
  })

  it('writes the default of a list held in an array as an array', () => {
    const { datamodel, plan } = fixture(`
datasource db {
  provider = "postgresql"
}

model Board {
  id    Int      @id
  none  BigInt[] @default([])
  some  BigInt[] @default([1, 2])

  @@unique([none])
  @@unique([some])
}
`)
    expect(entityFile(plan, model(datamodel, 'Board')).code).toBe(`#nullable enable

namespace Models;

public partial class Board
{
    public int Id { get; set; }

    public long[]? None { get; set; } = new long[0];

    public long[]? Some { get; set; } = new long[] { 1L, 2L };
}
`)
  })

  it('leaves a list of bits in a unique index a List, as a BitArray cannot be compared', () => {
    const { datamodel, plan } = fixture(`
datasource db {
  provider = "postgresql"
}

model Mask {
  id   Int     @id
  bits String[] @db.Bit(8)

  @@unique([bits])
}
`)
    expect(entityFile(plan, model(datamodel, 'Mask')).code).toBe(`#nullable enable

using System.Collections;
using System.Collections.Generic;

namespace Models;

public partial class Mask
{
    public int Id { get; set; }

    public List<BitArray>? Bits { get; set; }
}
`)
  })

  it('holds a list of the index in an array, and leaves another list a List', () => {
    const { datamodel, plan } = fixture(schema)
    expect(entityFile(plan, model(datamodel, 'Conversation')).code).toBe(`#nullable enable

using System.Collections.Generic;

namespace Models;

public partial class Conversation
{
    public int Id { get; set; }

    public int AccountId { get; set; }

    public long[]? ParticipantAccountIds { get; set; }

    public List<string>? Tags { get; set; }
}
`)
  })
})

// EF Core's ValueGenerationConvention leaves out a key that is also a foreign key: it copies the
// principal's key into it.
describe('a key that is also the foreign key of a one-to-one', () => {
  it('is not generated on add for an autoincrement default', () => {
    const schema = `
datasource db {
  provider = "mysql"
}

model Account {
  id      Int      @id @default(autoincrement())
  profile Profile?
}

model Profile {
  id      Int     @id @default(autoincrement())
  account Account @relation(fields: [id], references: [id])
}
`
    const { plan } = fixture(schema, { ...DEFAULT_OPTIONS, provider: 'mysql' })
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Account> Accounts { get; set; }

    public virtual DbSet<Profile> Profiles { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Account>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Account_pkey");

            entity.ToTable("Account");

            entity.Property(e => e.Id).HasColumnName("id");
        });

        modelBuilder.Entity<Profile>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Profile_pkey");

            entity.ToTable("Profile");

            entity.Property(e => e.Id).HasColumnName("id");

            entity.HasOne(d => d.Account).WithOne(p => p.Profile)
                .HasForeignKey<Profile>(d => d.Id)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Profile_id_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('keeps a serial column on PostgreSQL, which is not generated on add either', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model Account {
  id      Int      @id @default(autoincrement())
  profile Profile?
}

model Profile {
  id      Int     @id @default(autoincrement())
  account Account @relation(fields: [id], references: [id])
}
`
    const { plan } = fixture(schema)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Account> Accounts { get; set; }

    public virtual DbSet<Profile> Profiles { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Account>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Account_pkey");

            entity.ToTable("Account");

            entity.Property(e => e.Id)
                .UseSerialColumn()
                .HasColumnName("id");
        });

        modelBuilder.Entity<Profile>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Profile_pkey");

            entity.ToTable("Profile");

            entity.Property(e => e.Id)
                .UseSerialColumn()
                .HasColumnName("id");

            entity.HasOne(d => d.Account).WithOne(p => p.Profile)
                .HasForeignKey<Profile>(d => d.Id)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Profile_id_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })

  it('is left to EF Core with no default, and not marked never generated', () => {
    const schema = `
datasource db {
  provider = "postgresql"
}

model Account {
  id      Int      @id
  profile Profile?
}

model Profile {
  id      Int     @id
  account Account @relation(fields: [id], references: [id])
}
`
    const { plan } = fixture(schema)
    expect(contextFile(plan).code).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Account> Accounts { get; set; }

    public virtual DbSet<Profile> Profiles { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Account>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Account_pkey");

            entity.ToTable("Account");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
        });

        modelBuilder.Entity<Profile>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Profile_pkey");

            entity.ToTable("Profile");

            entity.Property(e => e.Id).HasColumnName("id");

            entity.HasOne(d => d.Account).WithOne(p => p.Profile)
                .HasForeignKey<Profile>(d => d.Id)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Profile_id_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
  })
})
