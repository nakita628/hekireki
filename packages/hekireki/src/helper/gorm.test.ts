import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { generateGormModels } from '../generator/gorm.js'
import { prismaBlocks, relationMaps } from '../prisma/schema-text.js'
import { buildGormTags, goFieldName, gormProblems, prismaTypeToGoType } from './gorm.js'

/** The datamodel of a schema the test expects Prisma to parse. */
function datamodelOf(result: ReturnType<typeof getDMMF>) {
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

describe('prismaTypeToGoType', () => {
  it('maps String to string', () => {
    expect(prismaTypeToGoType('String', true)).toBe('string')
  })

  it('maps optional String to *string', () => {
    expect(prismaTypeToGoType('String', false)).toBe('*string')
  })

  it('maps Int to int', () => {
    expect(prismaTypeToGoType('Int', true)).toBe('int')
  })

  it('maps optional Int to *int', () => {
    expect(prismaTypeToGoType('Int', false)).toBe('*int')
  })

  it('maps BigInt to int64', () => {
    expect(prismaTypeToGoType('BigInt', true)).toBe('int64')
  })

  it('maps Float to float64', () => {
    expect(prismaTypeToGoType('Float', true)).toBe('float64')
  })

  it('maps Decimal to float64', () => {
    expect(prismaTypeToGoType('Decimal', true)).toBe('float64')
  })

  it('maps Boolean to bool', () => {
    expect(prismaTypeToGoType('Boolean', true)).toBe('bool')
  })

  it('maps optional Boolean to *bool', () => {
    expect(prismaTypeToGoType('Boolean', false)).toBe('*bool')
  })

  it('maps DateTime to time.Time', () => {
    expect(prismaTypeToGoType('DateTime', true)).toBe('time.Time')
  })

  it('maps optional DateTime to *time.Time', () => {
    expect(prismaTypeToGoType('DateTime', false)).toBe('*time.Time')
  })

  it('maps Json to datatypes.JSON', () => {
    expect(prismaTypeToGoType('Json', true)).toBe('datatypes.JSON')
  })

  it('maps optional Json to datatypes.JSON (no pointer for JSON)', () => {
    expect(prismaTypeToGoType('Json', false)).toBe('datatypes.JSON')
  })

  it('maps Bytes to []byte', () => {
    expect(prismaTypeToGoType('Bytes', true)).toBe('[]byte')
  })

  it('maps optional Bytes to []byte (no pointer for slice)', () => {
    expect(prismaTypeToGoType('Bytes', false)).toBe('[]byte')
  })

  it('maps unknown type to string', () => {
    expect(prismaTypeToGoType('Unknown', true)).toBe('string')
  })
})

describe('goFieldName — Go initialism conventions', () => {
  it('converts id to ID', () => {
    expect(goFieldName('id')).toBe('ID')
  })

  it('converts userId to UserID', () => {
    expect(goFieldName('userId')).toBe('UserID')
  })

  it('converts postId to PostID', () => {
    expect(goFieldName('postId')).toBe('PostID')
  })

  it('converts avatarUrl to AvatarURL', () => {
    expect(goFieldName('avatarUrl')).toBe('AvatarURL')
  })

  it('converts ipAddress to IPAddress', () => {
    expect(goFieldName('ipAddress')).toBe('IPAddress')
  })

  it('converts providerAccountId to ProviderAccountID', () => {
    expect(goFieldName('providerAccountId')).toBe('ProviderAccountID')
  })

  it('converts createdAt to CreatedAt (no initialism)', () => {
    expect(goFieldName('createdAt')).toBe('CreatedAt')
  })

  it('converts name to Name (simple case)', () => {
    expect(goFieldName('name')).toBe('Name')
  })

  it('converts email to Email (no initialism)', () => {
    expect(goFieldName('email')).toBe('Email')
  })

  it('converts hashedPassword to HashedPassword', () => {
    expect(goFieldName('hashedPassword')).toBe('HashedPassword')
  })
})

describe('buildGormTags', () => {
  it('generates column + primaryKey + type:char(36) + json for uuid PK', () => {
    const field = {
      name: 'id',
      kind: 'scalar' as const,
      type: 'String',
      isRequired: true,
      isId: true,
      isUnique: false,
      isList: false,
      isUpdatedAt: false,
      hasDefaultValue: true,
      default: { name: 'uuid', args: [] },
    } as any
    expect(buildGormTags(field, true, false, [])).toBe(
      '`gorm:"column:id;primaryKey;type:char(36)" json:"id"`',
    )
  })

  it('generates primaryKey;autoIncrement for autoincrement', () => {
    const field = {
      name: 'id',
      kind: 'scalar' as const,
      type: 'Int',
      isRequired: true,
      isId: true,
      isUnique: false,
      isList: false,
      isUpdatedAt: false,
      hasDefaultValue: true,
      default: { name: 'autoincrement', args: [] },
    } as any
    expect(buildGormTags(field, true, false, [])).toBe(
      '`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"`',
    )
  })

  it('gives a String with no native type VARCHAR(191) on MySQL, as Prisma Migrate does', () => {
    const string = (over: object) =>
      ({
        name: 'email',
        kind: 'scalar' as const,
        type: 'String',
        isRequired: false,
        isId: false,
        isUnique: true,
        isList: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
        ...over,
      }) as any
    expect(buildGormTags(string({}), false, false, [], [], 'mysql')).toBe(
      '`gorm:"column:email;uniqueIndex;type:varchar(191)" json:"email"`',
    )
    // A cuid() or uuid() key is a String too, VARCHAR(191) as Prisma makes it on MySQL.
    const cuidKey = string({
      name: 'id',
      isId: true,
      isUnique: false,
      isRequired: true,
      default: { name: 'cuid', args: [] },
    })
    expect(buildGormTags(cuidKey, true, false, [], [], 'mysql')).toBe(
      '`gorm:"column:id;primaryKey;type:varchar(191)" json:"id"`',
    )
    const uuidKey = string({
      name: 'id',
      isId: true,
      isUnique: false,
      isRequired: true,
      default: { name: 'uuid', args: [] },
    })
    expect(buildGormTags(uuidKey, true, false, [], [], 'mysql')).toBe(
      '`gorm:"column:id;primaryKey;type:varchar(191)" json:"id"`',
    )
    expect(buildGormTags(uuidKey, true, false, [], [], 'postgresql')).toBe(
      '`gorm:"column:id;primaryKey" json:"id"`',
    )
    // A ulid() key with a native type takes the native type, as Prisma Migrate does.
    const ulidKey = string({
      name: 'id',
      isId: true,
      isUnique: false,
      isRequired: true,
      nativeType: ['VarChar', ['26']],
      default: { name: 'ulid', args: [] },
    })
    expect(buildGormTags(ulidKey, true, false, [], [], 'postgresql')).toBe(
      '`gorm:"column:id;primaryKey;type:varchar(26)" json:"id"`',
    )
    // A native type wins, and other databases keep GORM's own string type.
    expect(buildGormTags(string({ nativeType: ['Text', []] }), false, false, [], [], 'mysql')).toBe(
      '`gorm:"column:email;uniqueIndex;type:text" json:"email"`',
    )
    expect(buildGormTags(string({}), false, false, [], [], 'postgresql')).toBe(
      '`gorm:"column:email;uniqueIndex" json:"email"`',
    )
  })

  it('generates uniqueIndex + not null tag', () => {
    const field = {
      name: 'email',
      kind: 'scalar' as const,
      type: 'String',
      isRequired: true,
      isId: false,
      isUnique: true,
      isList: false,
      isUpdatedAt: false,
      hasDefaultValue: false,
    } as any
    expect(buildGormTags(field, false, false, [])).toBe(
      '`gorm:"column:email;uniqueIndex;not null" json:"email"`',
    )
  })

  it('generates autoUpdateTime + not null for @updatedAt', () => {
    const field = {
      name: 'updatedAt',
      kind: 'scalar' as const,
      type: 'DateTime',
      isRequired: true,
      isId: false,
      isUnique: false,
      isList: false,
      isUpdatedAt: true,
      hasDefaultValue: false,
    } as any
    expect(buildGormTags(field, false, false, [])).toBe(
      '`gorm:"column:updatedAt;autoUpdateTime:false;not null" json:"updatedAt"`',
    )
  })

  it('generates default tag for boolean default', () => {
    const field = {
      name: 'active',
      kind: 'scalar' as const,
      type: 'Boolean',
      isRequired: true,
      isId: false,
      isUnique: false,
      isList: false,
      isUpdatedAt: false,
      hasDefaultValue: true,
      default: true,
    } as any
    expect(buildGormTags(field, false, false, [])).toBe(
      '`gorm:"column:active;default:true;not null" json:"active"`',
    )
  })

  it('generates column + json for nullable field with no other tags', () => {
    const field = {
      name: 'name',
      kind: 'scalar' as const,
      type: 'String',
      isRequired: false,
      isId: false,
      isUnique: false,
      isList: false,
      isUpdatedAt: false,
      hasDefaultValue: false,
    } as any
    expect(buildGormTags(field, false, false, [])).toBe('`gorm:"column:name" json:"name"`')
  })

  it('includes composite uniqueIndex tag from @@unique', () => {
    const field = {
      name: 'provider',
      kind: 'scalar' as const,
      type: 'String',
      isRequired: true,
      isId: false,
      isUnique: false,
      isList: false,
      isUpdatedAt: false,
      hasDefaultValue: false,
    } as any
    expect(
      buildGormTags(field, false, false, ['uniqueIndex:idx_provider_provider_account_id_unique']),
    ).toBe(
      '`gorm:"column:provider;uniqueIndex:idx_provider_provider_account_id_unique;not null" json:"provider"`',
    )
  })

  it('includes composite index tag from @@index', () => {
    const field = {
      name: 'userId',
      kind: 'scalar' as const,
      type: 'String',
      isRequired: true,
      isId: false,
      isUnique: false,
      isList: false,
      isUpdatedAt: false,
      hasDefaultValue: false,
    } as any
    expect(buildGormTags(field, false, false, ['index:idx_user_id'])).toBe(
      '`gorm:"column:userId;index:idx_user_id;not null" json:"userId"`',
    )
  })
})

describe('generateGormModels uuid defaults', () => {
  const makeUuidModel = (name: string, version: number): DMMF.Model => ({
    name,
    dbName: null,
    fields: [
      {
        name: 'id',
        kind: 'scalar',
        type: 'String',
        isRequired: true,
        isUnique: false,
        isId: true,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        isList: false,
        hasDefaultValue: true,
        default: { name: 'uuid', args: [version] },
      },
    ],
    uniqueFields: [],
    uniqueIndexes: [],
    primaryKey: null,
    isGenerated: false,
    schema: null,
  })

  it('generates BeforeCreate hooks for uuid() and uuid(7) defaults', () => {
    const models = [makeUuidModel('User', 4), makeUuidModel('Event', 7)]

    expect(generateGormModels(models)).toBe(`package model

import (
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type User struct {
	ID string \`gorm:"column:id;primaryKey;type:char(36)" json:"id"\`
}

func (User) TableName() string {
	return "User"
}

func (m *User) BeforeCreate(_ *gorm.DB) error {
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	return nil
}

type Event struct {
	ID string \`gorm:"column:id;primaryKey;type:char(36)" json:"id"\`
}

func (Event) TableName() string {
	return "Event"
}

func (m *Event) BeforeCreate(_ *gorm.DB) error {
	if m.ID == "" {
		m.ID = uuid.Must(uuid.NewV7()).String()
	}
	return nil
}
`)
  })
})

describe('generateGormModels ulid defaults', () => {
  it('generates a BeforeCreate hook with crypto/rand-fed ulid.MustNew for ulid() defaults', () => {
    const ticket: DMMF.Model = {
      name: 'Ticket',
      dbName: null,
      fields: [
        {
          name: 'id',
          kind: 'scalar',
          type: 'String',
          isRequired: true,
          isUnique: false,
          isId: true,
          isReadOnly: false,
          isGenerated: false,
          isUpdatedAt: false,
          isList: false,
          hasDefaultValue: true,
          default: { name: 'ulid', args: [] },
        },
      ],
      uniqueFields: [],
      uniqueIndexes: [],
      primaryKey: null,
      isGenerated: false,
      schema: null,
    }

    expect(generateGormModels([ticket])).toBe(`package model

import (
	"crypto/rand"

	"github.com/oklog/ulid/v2"
	"gorm.io/gorm"
)

type Ticket struct {
	ID string \`gorm:"column:id;primaryKey;type:char(26)" json:"id"\`
}

func (Ticket) TableName() string {
	return "Ticket"
}

func (m *Ticket) BeforeCreate(_ *gorm.DB) error {
	if m.ID == "" {
		m.ID = ulid.MustNew(ulid.Now(), rand.Reader).String()
	}
	return nil
}
`)
  })
})

/** Prisma type, the attribute as it is written, its DMMF nativeType and the tag GORM is given. */
const NATIVE_TYPES: readonly (readonly [
  string,
  string,
  readonly [string, readonly string[]],
  string,
])[] = [
  [
    'String',
    '@db.VarChar(255)',
    ['VarChar', ['255']],
    '`gorm:"column:value;type:varchar(255);not null" json:"value"`',
  ],
  ['String', '@db.VarChar', ['VarChar', []], '`gorm:"column:value;not null" json:"value"`'],
  [
    'String',
    '@db.Char(10)',
    ['Char', ['10']],
    '`gorm:"column:value;type:varchar(10);not null" json:"value"`',
  ],
  ['String', '@db.Char', ['Char', []], '`gorm:"column:value;not null" json:"value"`'],
  ['String', '@db.Text', ['Text', []], '`gorm:"column:value;type:text;not null" json:"value"`'],
  [
    'String',
    '@db.MediumText',
    ['MediumText', []],
    '`gorm:"column:value;type:text;not null" json:"value"`',
  ],
  [
    'String',
    '@db.LongText',
    ['LongText', []],
    '`gorm:"column:value;type:text;not null" json:"value"`',
  ],
  [
    'String',
    '@db.TinyText',
    ['TinyText', []],
    '`gorm:"column:value;type:text;not null" json:"value"`',
  ],
  [
    'Int',
    '@db.SmallInt',
    ['SmallInt', []],
    '`gorm:"column:value;type:smallint;not null" json:"value"`',
  ],
  [
    'Int',
    '@db.TinyInt',
    ['TinyInt', []],
    '`gorm:"column:value;type:smallint;not null" json:"value"`',
  ],
  [
    'Int',
    '@db.MediumInt',
    ['MediumInt', []],
    '`gorm:"column:value;type:mediumint;not null" json:"value"`',
  ],
  [
    'Float',
    '@db.DoublePrecision',
    ['DoublePrecision', []],
    '`gorm:"column:value;type:double precision;not null" json:"value"`',
  ],
  [
    'Float',
    '@db.Double',
    ['Double', []],
    '`gorm:"column:value;type:double precision;not null" json:"value"`',
  ],
  [
    'Float',
    '@db.Real',
    ['Real', []],
    '`gorm:"column:value;type:double precision;not null" json:"value"`',
  ],
  [
    'Decimal',
    '@db.Decimal(10, 2)',
    ['Decimal', ['10', '2']],
    '`gorm:"column:value;type:decimal(10,2);not null" json:"value"`',
  ],
  [
    'Decimal',
    '@db.Decimal(10)',
    ['Decimal', ['10']],
    '`gorm:"column:value;type:decimal;not null" json:"value"`',
  ],
  [
    'Decimal',
    '@db.Money(10, 2)',
    ['Money', ['10', '2']],
    '`gorm:"column:value;type:decimal(10,2);not null" json:"value"`',
  ],
  ['String', '@db.Uuid', ['Uuid', []], '`gorm:"column:value;type:char(36);not null" json:"value"`'],
  [
    'DateTime',
    '@db.Timestamp',
    ['Timestamp', []],
    '`gorm:"column:value;type:timestamp;not null" json:"value"`',
  ],
  [
    'DateTime',
    '@db.Timestamptz',
    ['Timestamptz', []],
    '`gorm:"column:value;type:timestamptz;not null" json:"value"`',
  ],
  ['DateTime', '@db.Date', ['Date', []], '`gorm:"column:value;type:date;not null" json:"value"`'],
  ['DateTime', '@db.Time', ['Time', []], '`gorm:"column:value;type:time;not null" json:"value"`'],
  [
    'DateTime',
    '@db.Timetz',
    ['Timetz', []],
    '`gorm:"column:value;type:timetz;not null" json:"value"`',
  ],
  ['Json', '@db.JsonB', ['JsonB', []], '`gorm:"column:value;type:jsonb;not null" json:"value"`'],
  ['String', '@db.Xml', ['Xml', []], '`gorm:"column:value;type:xml;not null" json:"value"`'],
  ['String', '@db.Nope', ['Nope', []], '`gorm:"column:value;not null" json:"value"`'],
]

// `@db.*` is the only way a schema pins a column type, and GORM reads it back out of the struct
// tag. Nothing else covers this table, so a dropped case would silently widen a column.
describe('buildGormTags native types', () => {
  it.each(NATIVE_TYPES)(
    'writes %s `%s` into the column type',
    (type, _attribute, nativeType, tag) => {
      const field: DMMF.Field = {
        name: 'value',
        type,
        nativeType,
        kind: 'scalar',
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: false,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      }
      expect(buildGormTags(field, false, false, [])).toBe(tag)
    },
  )
})

function gormFor(schema: string, provider = 'sqlite') {
  const source = `datasource db {\n  provider = "${provider}"\n}\n${schema}`
  const result = getDMMF({ datamodel: [['schema.prisma', source]] })
  if ('type' in result) throw new Error(result.error.message)
  return generateGormModels(
    result.datamodel.models,
    result.datamodel.enums,
    result.datamodel.indexes,
    'model',
    provider,
    relationMaps(prismaBlocks(source)),
  )
}

// GORM's postgres driver makes a Go int a bigint, a float64 a decimal and a time a timestamptz;
// the tags give AutoMigrate the columns, defaults, keys and names Prisma Migrate makes.
describe('generateGormModels columns as Prisma Migrate makes them on PostgreSQL', () => {
  it("writes Prisma's types, the now() default, the unique and foreign key names and actions", () => {
    const code = gormFor(
      `
model User {
  id        String   @id @default(uuid())
  email     String?  @unique
  credits   Int      @default(3)
  ratio     Float
  amount    Decimal
  createdAt DateTime @default(now())
  tasks     Task[]
}

model Task {
  id     Int    @id @default(autoincrement())
  userId String
  user   User   @relation(fields: [userId], references: [id])
}
`,
      'postgresql',
    )
    expect(code).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type User struct {
	ID        string   \`gorm:"column:id;primaryKey" json:"id"\`
	Email     *string  \`gorm:"column:email;uniqueIndex:User_email_key" json:"email"\`
	Credits   *int     \`gorm:"column:credits;size:32;default:3;not null" json:"credits"\`
	Ratio     float64  \`gorm:"column:ratio;type:double precision;not null" json:"ratio"\`
	Amount    float64  \`gorm:"column:amount;type:decimal(65,30);not null" json:"amount"\`
	CreatedAt DateTime \`gorm:"column:createdAt;type:timestamp(3);default:CURRENT_TIMESTAMP;autoCreateTime:false;not null" json:"createdAt"\`
	Tasks     []Task   \`gorm:"foreignKey:UserID;constraint:Task_userId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

func (m *User) BeforeCreate(tx *gorm.DB) error {
	now := tx.NowFunc().UTC().Truncate(time.Millisecond)
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	if m.CreatedAt.IsZero() {
		m.CreatedAt = DateTime{Time: now}
	}
	return nil
}

type Task struct {
	ID     int    \`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"\`
	UserID string \`gorm:"column:userId;not null" json:"userId"\`
	User   *User  \`gorm:"belongsTo"\`
}

func (Task) TableName() string {
	return "Task"
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })

  it('leaves a now() default to the hook elsewhere, and a name GORM cannot read to GORM', () => {
    const code = gormFor(
      `
model User {
  id        Int      @id
  createdAt DateTime @default(now())
  posts     Post[]
}

model Post {
  id       Int  @id
  authorId Int? @map("author id")
  author   User? @relation(fields: [authorId], references: [id], onDelete: Cascade)
}
`,
      'sqlite',
    )
    expect(code).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"time"

	"gorm.io/gorm"
)

type User struct {
	ID        int      \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	CreatedAt DateTime \`gorm:"column:createdAt;autoCreateTime:false;not null" json:"createdAt"\`
	Posts     []Post   \`gorm:"foreignKey:AuthorID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"\`
}

func (User) TableName() string {
	return "User"
}

func (m *User) BeforeCreate(tx *gorm.DB) error {
	now := tx.NowFunc().UTC().Truncate(time.Millisecond)
	if m.CreatedAt.IsZero() {
		m.CreatedAt = DateTime{Time: now}
	}
	return nil
}

type Post struct {
	ID       int   \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	AuthorID *int  \`gorm:"column:author id;size:32" json:"author id"\`
	Author   *User \`gorm:"foreignKey:AuthorID;belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond).Format("2006-01-02T15:04:05.000-07:00"), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })

  it("keeps the names @relation(map:) and @@unique(map:) give, and CockroachDB's Int as it was", () => {
    const schema = `
model User {
  id    Int    @id
  a     Int
  b     Int
  posts Post[]

  @@unique([a, b], map: "user_pair")
}

model Post {
  id       Int  @id
  authorId Int
  author   User @relation(fields: [authorId], references: [id], map: "post_author")
}
`
    const code = gormFor(schema, 'cockroachdb')
    expect(code).toBe(`package model

type User struct {
	ID    int    \`gorm:"column:id;primaryKey" json:"id"\`
	A     int    \`gorm:"column:a;uniqueIndex:user_pair;not null" json:"a"\`
	B     int    \`gorm:"column:b;uniqueIndex:user_pair;not null" json:"b"\`
	Posts []Post \`gorm:"foreignKey:AuthorID;constraint:post_author,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

type Post struct {
	ID       int   \`gorm:"column:id;primaryKey" json:"id"\`
	AuthorID int   \`gorm:"column:authorId;not null" json:"authorId"\`
	Author   *User \`gorm:"foreignKey:AuthorID;belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}
`)
  })

  it("cuts names at 128 on SQL Server and leaves a name the tag cannot hold to Prisma's default", () => {
    const code = gormFor(
      `
model customer_order_line_items {
  id                        Int    @id
  warehouse_location_code   String
  supplier_reference_number String
  a                         Int
  b                         Int

  @@unique([warehouse_location_code, supplier_reference_number])
  @@unique([a, b], map: "pair,v2")
}
`,
      'sqlserver',
    )
    expect(code).toBe(`package model

type CustomerOrderLineItems struct {
	ID                      int    \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	WarehouseLocationCode   string \`gorm:"column:warehouse_location_code;uniqueIndex:customer_order_line_items_warehouse_location_code_supplier_reference_number_key;not null" json:"warehouse_location_code"\`
	SupplierReferenceNumber string \`gorm:"column:supplier_reference_number;uniqueIndex:customer_order_line_items_warehouse_location_code_supplier_reference_number_key;not null" json:"supplier_reference_number"\`
	A                       int    \`gorm:"column:a;uniqueIndex:customer_order_line_items_a_b_key;size:32;not null" json:"a"\`
	B                       int    \`gorm:"column:b;uniqueIndex:customer_order_line_items_a_b_key;size:32;not null" json:"b"\`
}

func (CustomerOrderLineItems) TableName() string {
	return "customer_order_line_items"
}
`)
  })

  it('falls back to NO ACTION for a required relation on SQL Server, which has no RESTRICT', () => {
    const code = gormFor(
      `
model User {
  id    Int    @id
  posts Post[]
}

model Post {
  id       Int  @id
  authorId Int
  author   User @relation(fields: [authorId], references: [id])
}
`,
      'sqlserver',
    )
    expect(code).toBe(`package model

type User struct {
	ID    int    \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	Posts []Post \`gorm:"foreignKey:AuthorID;constraint:Post_authorId_fkey,OnUpdate:CASCADE,OnDelete:NO ACTION"\`
}

func (User) TableName() string {
	return "User"
}

type Post struct {
	ID       int   \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	AuthorID int   \`gorm:"column:authorId;size:32;not null" json:"authorId"\`
	Author   *User \`gorm:"foreignKey:AuthorID;belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}
`)
  })
})

/** The models of a PostgreSQL schema holding one model of the given name, with a String[]. */
function listModels(name: string) {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {\n  provider = "postgresql"\n}\nmodel ${name} {\n  id Int @id\n  tags String[]\n}\n`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel.models
}

// Prisma makes every scalar list a PostgreSQL array column, which takes no JSON text: each list is
// a ScalarList written and read in the array's text form.
describe('generateGormModels scalar lists on PostgreSQL', () => {
  const schema = `
enum Role {
  ADMIN
  VIEWER
}

model Team {
  id     String   @id
  names  String[]
  counts Int[]
  bigs   BigInt[]
  ratios Float[]
  prices Decimal[]
  flags  Boolean[]
  roles  Role[]
  codes  String[] @db.VarChar(10)
  blobs  Json[]
}
`

  it('holds each list in a ScalarList of its element, typed as the array column Prisma makes', () => {
    const code = gormFor(schema, 'postgresql')
    expect(code).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"strings"

	"gorm.io/datatypes"
)

type Team struct {
	ID     string              \`gorm:"column:id;primaryKey" json:"id"\`
	Names  ScalarList[string]  \`gorm:"column:names;type:text[]" json:"names"\`
	Counts ScalarList[int]     \`gorm:"column:counts;type:integer[]" json:"counts"\`
	Bigs   ScalarList[int64]   \`gorm:"column:bigs;type:bigint[]" json:"bigs"\`
	Ratios ScalarList[float64] \`gorm:"column:ratios;type:double precision[]" json:"ratios"\`
	Prices ScalarList[float64] \`gorm:"column:prices;type:decimal(65,30)[]" json:"prices"\`
	Flags  ScalarList[bool]    \`gorm:"column:flags;type:boolean[]" json:"flags"\`
	Roles  ScalarList[string]  \`gorm:"column:roles;type:text[]" json:"roles"\`
	Codes  ScalarList[string]  \`gorm:"column:codes;type:varchar(10)[]" json:"codes"\`
	Blobs  []datatypes.JSON    \`gorm:"column:blobs;serializer:json" json:"blobs"\`
}

func (Team) TableName() string {
	return "Team"
}

type ScalarList[T string | int | int64 | float64 | bool] []T

func (list ScalarList[T]) Value() (driver.Value, error) {
	items := make([]string, len(list))
	for i, item := range list {
		switch value := any(item).(type) {
		case string:
			items[i] = \`"\` + strings.NewReplacer(\`\\\`, \`\\\\\`, \`"\`, \`\\"\`).Replace(value) + \`"\`
		case int:
			items[i] = strconv.FormatInt(int64(value), 10)
		case int64:
			items[i] = strconv.FormatInt(value, 10)
		case float64:
			items[i] = strings.NewReplacer("+Inf", "Infinity", "-Inf", "-Infinity").Replace(strconv.FormatFloat(value, 'g', -1, 64))
		case bool:
			items[i] = strconv.FormatBool(value)
		}
	}
	return "{" + strings.Join(items, ",") + "}", nil
}

func (list *ScalarList[T]) Scan(src any) error {
	var text string
	switch value := src.(type) {
	case nil:
		*list = ScalarList[T]{}
		return nil
	case []byte:
		text = string(value)
	case string:
		text = value
	default:
		return fmt.Errorf("an array column held %T", src)
	}
	items, err := arrayItems(text)
	if err != nil {
		return err
	}
	read := make(ScalarList[T], len(items))
	for i, item := range items {
		var value any
		var parseErr error
		switch any(read[i]).(type) {
		case string:
			value = item
		case int:
			value, parseErr = strconv.Atoi(item)
		case int64:
			value, parseErr = strconv.ParseInt(item, 10, 64)
		case float64:
			value, parseErr = strconv.ParseFloat(item, 64)
		case bool:
			switch item {
			case "t", "true":
				value = true
			case "f", "false":
				value = false
			default:
				parseErr = fmt.Errorf("%q is not a boolean", item)
			}
		}
		if parseErr != nil {
			return fmt.Errorf("an array column held %q: %w", text, parseErr)
		}
		read[i] = value.(T)
	}
	*list = read
	return nil
}

// arrayItems splits the text form of a one-dimensional PostgreSQL array into its elements,
// unquoted. A NULL element (an unquoted NULL) is an error: a Prisma list holds none, and the
// string "NULL" is written quoted.
func arrayItems(text string) ([]string, error) {
	// An array whose lower bound is not 1 is printed with its bounds first: [0:1]={x,a}.
	if strings.HasPrefix(text, "[") {
		if eq := strings.Index(text, "="); eq >= 0 {
			text = text[eq+1:]
		}
	}
	if len(text) < 2 || text[0] != '{' || text[len(text)-1] != '}' {
		return nil, fmt.Errorf("an array column held %q", text)
	}
	body := text[1 : len(text)-1]
	items := []string{}
	if body == "" {
		return items, nil
	}
	var item strings.Builder
	quoted, escaped, wasQuoted := false, false, false
	end := func() error {
		if !wasQuoted && item.String() == "NULL" {
			return fmt.Errorf("an array column held a NULL element: %q", text)
		}
		items = append(items, item.String())
		item.Reset()
		wasQuoted = false
		return nil
	}
	// Every delimiter is ASCII, so the text is walked byte by byte and any other byte kept as it is.
	for i := 0; i < len(body); i++ {
		r := body[i]
		switch {
		case escaped:
			item.WriteByte(r)
			escaped = false
		case r == '\\\\':
			escaped = true
		case r == '"':
			quoted = !quoted
			wasQuoted = true
		case r == ',' && !quoted:
			if err := end(); err != nil {
				return nil, err
			}
		default:
			item.WriteByte(r)
		}
	}
	if err := end(); err != nil {
		return nil, err
	}
	return items, nil
}
`)
  })

  it('names a model whose Go name is the list type, where the schema has a list', () => {
    expect(gormProblems(listModels('ScalarList'), 'postgresql')).toStrictEqual([
      'model ScalarList: its Go name is ScalarList, what the models hold a scalar list in; rename the model and keep its table with @@map',
    ])
    expect(gormProblems(listModels('Tag'), 'postgresql')).toStrictEqual([])
  })

  it('types a native list as Prisma names it, and an Int list on CockroachDB as INT4', () => {
    const native = gormFor(
      `
model Box {
  id    Int      @id
  ids   String[] @db.Uuid
  ratio Float[]  @db.Real
  tags  String[] @db.Char(2)
  wide  Float[]  @db.DoublePrecision
}
`,
      'postgresql',
    )
    expect(native).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"strings"
)

type Box struct {
	ID    int                 \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	Ids   ScalarList[string]  \`gorm:"column:ids;type:uuid[]" json:"ids"\`
	Ratio ScalarList[float64] \`gorm:"column:ratio;type:real[]" json:"ratio"\`
	Tags  ScalarList[string]  \`gorm:"column:tags;type:char(2)[]" json:"tags"\`
	Wide  ScalarList[float64] \`gorm:"column:wide;type:double precision[]" json:"wide"\`
}

func (Box) TableName() string {
	return "Box"
}

type ScalarList[T string | int | int64 | float64 | bool] []T

func (list ScalarList[T]) Value() (driver.Value, error) {
	items := make([]string, len(list))
	for i, item := range list {
		switch value := any(item).(type) {
		case string:
			items[i] = \`"\` + strings.NewReplacer(\`\\\`, \`\\\\\`, \`"\`, \`\\"\`).Replace(value) + \`"\`
		case int:
			items[i] = strconv.FormatInt(int64(value), 10)
		case int64:
			items[i] = strconv.FormatInt(value, 10)
		case float64:
			items[i] = strings.NewReplacer("+Inf", "Infinity", "-Inf", "-Infinity").Replace(strconv.FormatFloat(value, 'g', -1, 64))
		case bool:
			items[i] = strconv.FormatBool(value)
		}
	}
	return "{" + strings.Join(items, ",") + "}", nil
}

func (list *ScalarList[T]) Scan(src any) error {
	var text string
	switch value := src.(type) {
	case nil:
		*list = ScalarList[T]{}
		return nil
	case []byte:
		text = string(value)
	case string:
		text = value
	default:
		return fmt.Errorf("an array column held %T", src)
	}
	items, err := arrayItems(text)
	if err != nil {
		return err
	}
	read := make(ScalarList[T], len(items))
	for i, item := range items {
		var value any
		var parseErr error
		switch any(read[i]).(type) {
		case string:
			value = item
		case int:
			value, parseErr = strconv.Atoi(item)
		case int64:
			value, parseErr = strconv.ParseInt(item, 10, 64)
		case float64:
			value, parseErr = strconv.ParseFloat(item, 64)
		case bool:
			switch item {
			case "t", "true":
				value = true
			case "f", "false":
				value = false
			default:
				parseErr = fmt.Errorf("%q is not a boolean", item)
			}
		}
		if parseErr != nil {
			return fmt.Errorf("an array column held %q: %w", text, parseErr)
		}
		read[i] = value.(T)
	}
	*list = read
	return nil
}

// arrayItems splits the text form of a one-dimensional PostgreSQL array into its elements,
// unquoted. A NULL element (an unquoted NULL) is an error: a Prisma list holds none, and the
// string "NULL" is written quoted.
func arrayItems(text string) ([]string, error) {
	// An array whose lower bound is not 1 is printed with its bounds first: [0:1]={x,a}.
	if strings.HasPrefix(text, "[") {
		if eq := strings.Index(text, "="); eq >= 0 {
			text = text[eq+1:]
		}
	}
	if len(text) < 2 || text[0] != '{' || text[len(text)-1] != '}' {
		return nil, fmt.Errorf("an array column held %q", text)
	}
	body := text[1 : len(text)-1]
	items := []string{}
	if body == "" {
		return items, nil
	}
	var item strings.Builder
	quoted, escaped, wasQuoted := false, false, false
	end := func() error {
		if !wasQuoted && item.String() == "NULL" {
			return fmt.Errorf("an array column held a NULL element: %q", text)
		}
		items = append(items, item.String())
		item.Reset()
		wasQuoted = false
		return nil
	}
	// Every delimiter is ASCII, so the text is walked byte by byte and any other byte kept as it is.
	for i := 0; i < len(body); i++ {
		r := body[i]
		switch {
		case escaped:
			item.WriteByte(r)
			escaped = false
		case r == '\\\\':
			escaped = true
		case r == '"':
			quoted = !quoted
			wasQuoted = true
		case r == ',' && !quoted:
			if err := end(); err != nil {
				return nil, err
			}
		default:
			item.WriteByte(r)
		}
	}
	if err := end(); err != nil {
		return nil, err
	}
	return items, nil
}
`)
    const cockroach = gormFor(
      'model A {\n  id Int @id\n  n  Int[]\n  c  String[] @db.CatalogSingleChar\n}\n',
      'cockroachdb',
    )
    expect(cockroach).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"strings"
)

type A struct {
	ID int                \`gorm:"column:id;primaryKey" json:"id"\`
	N  ScalarList[int]    \`gorm:"column:n;type:int4[]" json:"n"\`
	C  ScalarList[string] \`gorm:"column:c;type:\\"char\\"[]" json:"c"\`
}

func (A) TableName() string {
	return "A"
}

type ScalarList[T string | int | int64 | float64 | bool] []T

func (list ScalarList[T]) Value() (driver.Value, error) {
	items := make([]string, len(list))
	for i, item := range list {
		switch value := any(item).(type) {
		case string:
			items[i] = \`"\` + strings.NewReplacer(\`\\\`, \`\\\\\`, \`"\`, \`\\"\`).Replace(value) + \`"\`
		case int:
			items[i] = strconv.FormatInt(int64(value), 10)
		case int64:
			items[i] = strconv.FormatInt(value, 10)
		case float64:
			items[i] = strings.NewReplacer("+Inf", "Infinity", "-Inf", "-Infinity").Replace(strconv.FormatFloat(value, 'g', -1, 64))
		case bool:
			items[i] = strconv.FormatBool(value)
		}
	}
	return "{" + strings.Join(items, ",") + "}", nil
}

func (list *ScalarList[T]) Scan(src any) error {
	var text string
	switch value := src.(type) {
	case nil:
		*list = ScalarList[T]{}
		return nil
	case []byte:
		text = string(value)
	case string:
		text = value
	default:
		return fmt.Errorf("an array column held %T", src)
	}
	items, err := arrayItems(text)
	if err != nil {
		return err
	}
	read := make(ScalarList[T], len(items))
	for i, item := range items {
		var value any
		var parseErr error
		switch any(read[i]).(type) {
		case string:
			value = item
		case int:
			value, parseErr = strconv.Atoi(item)
		case int64:
			value, parseErr = strconv.ParseInt(item, 10, 64)
		case float64:
			value, parseErr = strconv.ParseFloat(item, 64)
		case bool:
			switch item {
			case "t", "true":
				value = true
			case "f", "false":
				value = false
			default:
				parseErr = fmt.Errorf("%q is not a boolean", item)
			}
		}
		if parseErr != nil {
			return fmt.Errorf("an array column held %q: %w", text, parseErr)
		}
		read[i] = value.(T)
	}
	*list = read
	return nil
}

// arrayItems splits the text form of a one-dimensional PostgreSQL array into its elements,
// unquoted. A NULL element (an unquoted NULL) is an error: a Prisma list holds none, and the
// string "NULL" is written quoted.
func arrayItems(text string) ([]string, error) {
	// An array whose lower bound is not 1 is printed with its bounds first: [0:1]={x,a}.
	if strings.HasPrefix(text, "[") {
		if eq := strings.Index(text, "="); eq >= 0 {
			text = text[eq+1:]
		}
	}
	if len(text) < 2 || text[0] != '{' || text[len(text)-1] != '}' {
		return nil, fmt.Errorf("an array column held %q", text)
	}
	body := text[1 : len(text)-1]
	items := []string{}
	if body == "" {
		return items, nil
	}
	var item strings.Builder
	quoted, escaped, wasQuoted := false, false, false
	end := func() error {
		if !wasQuoted && item.String() == "NULL" {
			return fmt.Errorf("an array column held a NULL element: %q", text)
		}
		items = append(items, item.String())
		item.Reset()
		wasQuoted = false
		return nil
	}
	// Every delimiter is ASCII, so the text is walked byte by byte and any other byte kept as it is.
	for i := 0; i < len(body); i++ {
		r := body[i]
		switch {
		case escaped:
			item.WriteByte(r)
			escaped = false
		case r == '\\\\':
			escaped = true
		case r == '"':
			quoted = !quoted
			wasQuoted = true
		case r == ',' && !quoted:
			if err := end(); err != nil {
				return nil, err
			}
		default:
			item.WriteByte(r)
		}
	}
	if err := end(); err != nil {
		return nil, err
	}
	return items, nil
}
`)
    // PostgreSQL prints money with a currency symbol, which a float list cannot read.
    expect(gormFor('model M {\n  id Int @id\n  m  Decimal[] @db.Money\n}\n', 'postgresql'))
      .toBe(`package model

type M struct {
	ID int       \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	M  []float64 \`gorm:"column:m;type:decimal;serializer:json" json:"m"\`
}

func (M) TableName() string {
	return "M"
}
`)
  })

  it('writes no ScalarList for a schema without lists', () => {
    expect(gormFor('model A {\n  id Int @id\n}\n', 'postgresql')).toBe(`package model

type A struct {
	ID int \`gorm:"column:id;primaryKey;size:32" json:"id"\`
}

func (A) TableName() string {
	return "A"
}
`)
  })
})

// GORM guesses a struct field's relation as has-one first, and takes it when the referenced model
// has a field the key resolves to; `belongsTo` makes each belongs-to one whatever the names.
describe('generateGormModels belongs-to that GORM would take for has-one', () => {
  it('marks every belongs-to, as the Website and BackgroundJobTask relations of umami and documenso need', () => {
    const code = gormFor(
      `
model User {
  id        String    @id @map("user_id")
  websites  Website[] @relation("user")
  createdBy Website[] @relation("createUser")
}

model Website {
  id         String  @id @map("website_id")
  userId     String? @map("user_id")
  createdBy  String? @map("created_by")
  user       User?   @relation("user", fields: [userId], references: [id])
  createUser User?   @relation("createUser", fields: [createdBy], references: [id])
}

model BackgroundJob {
  id    String              @id
  jobId String
  tasks BackgroundJobTask[]
}

model BackgroundJobTask {
  id            String        @id
  jobId         String
  backgroundJob BackgroundJob @relation(fields: [jobId], references: [id])
}
`,
      'postgresql',
    )
    expect(code).toBe(`package model

type User struct {
	ID        string    \`gorm:"column:user_id;primaryKey" json:"user_id"\`
	Websites  []Website \`gorm:"foreignKey:UserID;constraint:Website_user_id_fkey,OnUpdate:CASCADE,OnDelete:SET NULL"\`
	CreatedBy []Website \`gorm:"foreignKey:CreatedBy;constraint:Website_created_by_fkey,OnUpdate:CASCADE,OnDelete:SET NULL"\`
}

func (User) TableName() string {
	return "User"
}

type Website struct {
	ID         string  \`gorm:"column:website_id;primaryKey" json:"website_id"\`
	UserID     *string \`gorm:"column:user_id" json:"user_id"\`
	CreatedBy  *string \`gorm:"column:created_by" json:"created_by"\`
	User       *User   \`gorm:"foreignKey:UserID;belongsTo"\`
	CreateUser *User   \`gorm:"foreignKey:CreatedBy;belongsTo"\`
}

func (Website) TableName() string {
	return "Website"
}

type BackgroundJob struct {
	ID    string              \`gorm:"column:id;primaryKey" json:"id"\`
	JobID string              \`gorm:"column:jobId;not null" json:"jobId"\`
	Tasks []BackgroundJobTask \`gorm:"foreignKey:JobID;constraint:BackgroundJobTask_jobId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (BackgroundJob) TableName() string {
	return "BackgroundJob"
}

type BackgroundJobTask struct {
	ID            string         \`gorm:"column:id;primaryKey" json:"id"\`
	JobID         string         \`gorm:"column:jobId;not null" json:"jobId"\`
	BackgroundJob *BackgroundJob \`gorm:"foreignKey:JobID;belongsTo"\`
}

func (BackgroundJobTask) TableName() string {
	return "BackgroundJobTask"
}
`)
  })
})

// What these write was checked against GORM 1.31 on the tables `prisma db push` makes, in
// examples/gorm; each was a runtime error or a wrong row before.
describe('generateGormModels against the tables Prisma makes', () => {
  it('lays the struct out and groups the imports as gofmt does', () => {
    expect(
      gormFor(`
model Post {
  id        Int       @id @default(autoincrement())
  userId    String?
  user      User?     @relation(fields: [userId], references: [id])
  createdAt DateTime  @default(now())
  comments  Comment[]
}

model User {
  id    String @id @default(uuid())
  posts Post[]
}

model Comment {
  id     Int  @id
  postId Int
  post   Post @relation(fields: [postId], references: [id])
}
`),
    ).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type Post struct {
	ID        int       \`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"\`
	UserID    *string   \`gorm:"column:userId" json:"userId"\`
	CreatedAt DateTime  \`gorm:"column:createdAt;autoCreateTime:false;not null" json:"createdAt"\`
	User      *User     \`gorm:"belongsTo"\`
	Comments  []Comment \`gorm:"foreignKey:PostID;constraint:Comment_postId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (Post) TableName() string {
	return "Post"
}

func (m *Post) BeforeCreate(tx *gorm.DB) error {
	now := tx.NowFunc().UTC().Truncate(time.Millisecond)
	if m.CreatedAt.IsZero() {
		m.CreatedAt = DateTime{Time: now}
	}
	return nil
}

type User struct {
	ID    string \`gorm:"column:id;primaryKey;type:char(36)" json:"id"\`
	Posts []Post \`gorm:"foreignKey:UserID;constraint:Post_userId_fkey,OnUpdate:CASCADE,OnDelete:SET NULL"\`
}

func (User) TableName() string {
	return "User"
}

func (m *User) BeforeCreate(_ *gorm.DB) error {
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	return nil
}

type Comment struct {
	ID     int   \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	PostID int   \`gorm:"column:postId;size:32;not null" json:"postId"\`
	Post   *Post \`gorm:"belongsTo"\`
}

func (Comment) TableName() string {
	return "Comment"
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond).Format("2006-01-02T15:04:05.000-07:00"), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })

  // GORM guesses `User` + `ID`; without the tag, parsing Profile fails with "define a valid
  // foreign key for relations".
  it('names a belongs-to key GORM would not guess from the field', () => {
    expect(
      gormFor(`
model User {
  id      Int      @id @default(autoincrement())
  profile Profile?
}

model Profile {
  id      Int  @id @default(autoincrement())
  ownerId Int  @unique
  user    User @relation(fields: [ownerId], references: [id])
}
`),
    ).toBe(`package model

type User struct {
	ID      int      \`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"\`
	Profile *Profile \`gorm:"foreignKey:OwnerID;constraint:Profile_ownerId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

type Profile struct {
	ID      int   \`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"\`
	OwnerID int   \`gorm:"column:ownerId;uniqueIndex:Profile_ownerId_key;size:32;not null" json:"ownerId"\`
	User    *User \`gorm:"foreignKey:OwnerID;belongsTo"\`
}

func (Profile) TableName() string {
	return "Profile"
}
`)
  })

  // Under GORM's default naming the table would be `_post_to_tags` and its columns `post_id` and
  // `tag_id`: "no such table".
  it("goes through Prisma's join table, its columns A and B, under a naming strategy that keeps them", () => {
    expect(
      gormFor(`
model Post {
  id   Int   @id @default(autoincrement())
  tags Tag[]
}

model Tag {
  id    String @id
  posts Post[]
}
`),
    ).toBe(`package model

import "gorm.io/gorm/schema"

var NamingStrategy = schema.NamingStrategy{SingularTable: true, NoLowerCase: true}

type Post struct {
	ID   int   \`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"\`
	Tags []Tag \`gorm:"many2many:_PostToTag;joinForeignKey:A;joinReferences:B"\`
}

func (Post) TableName() string {
	return "Post"
}

type Tag struct {
	ID    string \`gorm:"column:id;primaryKey" json:"id"\`
	Posts []Post \`gorm:"many2many:_PostToTag;joinForeignKey:B;joinReferences:A"\`
}

func (Tag) TableName() string {
	return "Tag"
}
`)
  })

  // GORM lets a column's default in for a zero value: \`false\` under \`@default(true)\` was stored as
  // true. It parses an integer default with strconv, which the quoted BigInt failed, and writes a
  // string default into the row after trimming its quotes, where the doubled \`'\` stayed doubled.
  it('makes a field with a non-zero default a pointer, and writes each default as GORM reads it', () => {
    expect(
      gormFor(`
model Setting {
  id     Int     @id @default(autoincrement())
  active Boolean @default(true)
  hidden Boolean @default(false)
  slug   String  @default("untitled")
  note   String  @default("")
  limit  Int     @default(10)
  offset Int     @default(0)
  ratio  Float   @default(0.5)
  price  Decimal @default(9.99)
  big    BigInt  @default(9007199254740993)
  quoted String  @default("it's \\"quoted\\" \\\\ here; really")
  call   String  @default("f('x')")
  data   Json    @default("{\\"a\\":\\"it's\\"}")
}
`),
    ).toBe(`package model

import "gorm.io/datatypes"

type Setting struct {
	ID     int            \`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"\`
	Active *bool          \`gorm:"column:active;default:true;not null" json:"active"\`
	Hidden bool           \`gorm:"column:hidden;default:false;not null" json:"hidden"\`
	Slug   *string        \`gorm:"column:slug;default:'untitled';not null" json:"slug"\`
	Note   string         \`gorm:"column:note;default:'';not null" json:"note"\`
	Limit  *int           \`gorm:"column:limit;size:32;default:10;not null" json:"limit"\`
	Offset int            \`gorm:"column:offset;size:32;default:0;not null" json:"offset"\`
	Ratio  *float64       \`gorm:"column:ratio;default:0.5;not null" json:"ratio"\`
	Price  *float64       \`gorm:"column:price;default:9.99;not null" json:"price"\`
	Big    *int64         \`gorm:"column:big;default:9007199254740993;not null" json:"big"\`
	Quoted *string        \`gorm:"column:quoted;default:'it's \\"quoted\\" \\\\ here\\\\; really';not null" json:"quoted"\`
	Call   *string        \`gorm:"column:call;default:'f(''x'')';not null" json:"call"\`
	Data   datatypes.JSON \`gorm:"column:data;default:'{\\"a\\":\\"it''s\\"}';not null" json:"data"\`
}

func (Setting) TableName() string {
	return "Setting"
}
`)
  })

  // Prisma makes these in its client: without a hook the first row's key was "" and the second
  // row a conflict.
  it('makes cuid(), cuid(2) and nanoid() values in BeforeCreate', () => {
    expect(
      gormFor(`
model Key {
  id    String  @id @default(cuid())
  v2    String  @unique @default(cuid(2))
  short String? @default(nanoid(8))
  long  String  @default(nanoid())
}
`),
    ).toBe(`package model

import (
	"github.com/lucsky/cuid"
	gonanoid "github.com/matoous/go-nanoid/v2"
	"github.com/nrednav/cuid2"
	"gorm.io/gorm"
)

type Key struct {
	ID    string  \`gorm:"column:id;primaryKey" json:"id"\`
	V2    string  \`gorm:"column:v2;uniqueIndex:Key_v2_key;not null" json:"v2"\`
	Short *string \`gorm:"column:short" json:"short"\`
	Long  string  \`gorm:"column:long;not null" json:"long"\`
}

func (Key) TableName() string {
	return "Key"
}

func (m *Key) BeforeCreate(_ *gorm.DB) error {
	if m.ID == "" {
		m.ID = cuid.New()
	}
	if m.V2 == "" {
		m.V2 = cuid2.Generate()
	}
	if m.Short == nil {
		generated := gonanoid.Must(8)
		m.Short = &generated
	}
	if m.Long == "" {
		m.Long = gonanoid.Must()
	}
	return nil
}
`)
  })
})

// Each was checked against Prisma Client on the same tables (sqlite, postgresql, mysql; TZ=UTC
// and Asia/Tokyo): a row either side writes reads back on the other as the same instant.
describe('generateGormModels DateTime as Prisma Client keeps it', () => {
  it('holds a DateTime[] on PostgreSQL in an array of the element type, not JSON', () => {
    const code = gormFor(
      `
model Stamp {
  id     Int        @id
  list   DateTime[]
  days   DateTime[] @db.Date
  clocks DateTime[] @db.Timetz
}
`,
      'postgresql',
    )
    expect(code).toBe(`package model

import (
	"database/sql"
	"database/sql/driver"
	"fmt"
	"strconv"
	"strings"
	"time"
)

type Stamp struct {
	ID     int           \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	List   DateTimeList  \`gorm:"column:list;type:timestamp(3)[]" json:"list"\`
	Days   DateList      \`gorm:"column:days;type:date[]" json:"days"\`
	Clocks TimeOfDayList \`gorm:"column:clocks;type:timetz[]" json:"clocks"\`
}

func (Stamp) TableName() string {
	return "Stamp"
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

type Date struct{ time.Time }

func (Date) GormDataType() string {
	return "time"
}

func (date Date) Value() (driver.Value, error) {
	return date.UTC().Format("2006-01-02"), nil
}

func (date *Date) Scan(src any) error {
	read, err := readPrismaTime(src)
	if err != nil || read.IsZero() {
		date.Time = time.Time{}
		return err
	}
	date.Time = time.Date(read.Year(), read.Month(), read.Day(), 0, 0, 0, 0, time.UTC)
	return nil
}

type TimeOfDay struct{ time.Time }

func (TimeOfDay) GormDataType() string {
	return "time"
}

func (clock TimeOfDay) Value() (driver.Value, error) {
	return clock.UTC().Truncate(time.Millisecond).Format("15:04:05.000"), nil
}

func (clock *TimeOfDay) Scan(src any) error {
	switch value := src.(type) {
	case nil:
		clock.Time = time.Time{}
		return nil
	case []byte:
		return clock.Scan(string(value))
	case string:
		if end := strings.IndexAny(value, "+-Z"); end > 0 {
			value = value[:end]
		}
		read, err := time.Parse("15:04:05.999999999", value)
		if err != nil {
			return fmt.Errorf("a time column held %q", value)
		}
		clock.Time = time.Date(1970, 1, 1, read.Hour(), read.Minute(), read.Second(), read.Nanosecond(), time.UTC).Truncate(time.Millisecond)
		return nil
	}
	read, err := readPrismaTime(src)
	clock.Time = time.Date(1970, 1, 1, read.Hour(), read.Minute(), read.Second(), read.Nanosecond(), time.UTC)
	return err
}

type DateTimeList []DateTime

func (list DateTimeList) Value() (driver.Value, error) {
	return arrayText(list)
}

func (list *DateTimeList) Scan(src any) error {
	return scanArray(src, (*[]DateTime)(list))
}

type DateList []Date

func (list DateList) Value() (driver.Value, error) {
	return arrayText(list)
}

func (list *DateList) Scan(src any) error {
	return scanArray(src, (*[]Date)(list))
}

type TimeOfDayList []TimeOfDay

func (list TimeOfDayList) Value() (driver.Value, error) {
	return arrayText(list)
}

func (list *TimeOfDayList) Scan(src any) error {
	return scanArray(src, (*[]TimeOfDay)(list))
}

func arrayText[T driver.Valuer](list []T) (driver.Value, error) {
	items := make([]string, len(list))
	for i, item := range list {
		value, err := item.Value()
		if err != nil {
			return nil, err
		}
		if at, ok := value.(time.Time); ok {
			value = at.Format("2006-01-02 15:04:05.000")
		}
		items[i] = fmt.Sprintf("%q", value)
	}
	return "{" + strings.Join(items, ",") + "}", nil
}

func scanArray[T any, P interface {
	*T
	sql.Scanner
}](src any, list *[]T) error {
	var text string
	switch value := src.(type) {
	case nil:
		*list = nil
		return nil
	case []byte:
		text = string(value)
	case string:
		text = value
	default:
		return fmt.Errorf("a DateTime[] column held %T", src)
	}
	text = strings.TrimSuffix(strings.TrimPrefix(text, "{"), "}")
	*list = []T{}
	if text == "" {
		return nil
	}
	for _, part := range strings.Split(text, ",") {
		var item T
		if err := P(&item).Scan(strings.Trim(part, \`"\`)); err != nil {
			return err
		}
		*list = append(*list, item)
	}
	return nil
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })

  it('writes an instant as the UTC wall clock text on MySQL and reads a DATETIME in UTC', () => {
    const code = gormFor(
      `
model Stamp {
  id  Int       @id
  at  DateTime  @db.DateTime(3)
  ts  DateTime? @db.Timestamp(0)
  day DateTime  @default("2030-01-02T00:00:00.000Z") @db.Date
}
`,
      'mysql',
    )
    expect(code).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"time"

	"gorm.io/gorm"
)

type Stamp struct {
	ID  int       \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	At  DateTime  \`gorm:"column:at;type:datetime(3);not null" json:"at"\`
	Ts  *DateTime \`gorm:"column:ts;type:timestamp(0)" json:"ts"\`
	Day Date      \`gorm:"column:day;type:date;default:'2030-01-02';not null" json:"day"\`
}

func (Stamp) TableName() string {
	return "Stamp"
}

func (m *Stamp) BeforeCreate(_ *gorm.DB) error {
	if m.Day.IsZero() {
		m.Day = Date{Time: time.Date(2030, 1, 2, 0, 0, 0, 0, time.UTC)}
	}
	return nil
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond).Format("2006-01-02 15:04:05.000"), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

type Date struct{ time.Time }

func (Date) GormDataType() string {
	return "time"
}

func (date Date) Value() (driver.Value, error) {
	return date.UTC().Format("2006-01-02"), nil
}

func (date *Date) Scan(src any) error {
	read, err := readPrismaTime(src)
	if err != nil || read.IsZero() {
		date.Time = time.Time{}
		return err
	}
	date.Time = time.Date(read.Year(), read.Month(), read.Day(), 0, 0, 0, 0, time.UTC)
	return nil
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return time.Date(value.Year(), value.Month(), value.Day(), value.Hour(), value.Minute(), value.Second(), value.Nanosecond(), time.UTC).Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })

  it('keeps a timestamptz and its precision on PostgreSQL, and fills a literal default in UTC', () => {
    const code = gormFor(
      `
model Stamp {
  id        Int       @id
  at        DateTime  @default("2030-01-02T03:04:05.678Z") @db.Timestamptz(3)
  day       DateTime? @db.Date
  clock     DateTime  @db.Time(3)
  updatedAt DateTime  @updatedAt
}
`,
      'postgresql',
    )
    expect(code).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
)

type Stamp struct {
	ID        int       \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	At        DateTime  \`gorm:"column:at;type:timestamptz(3);default:'2030-01-02 03:04:05.678';not null" json:"at"\`
	Day       *Date     \`gorm:"column:day;type:date" json:"day"\`
	Clock     TimeOfDay \`gorm:"column:clock;type:time(3);not null" json:"clock"\`
	UpdatedAt DateTime  \`gorm:"column:updatedAt;type:timestamp(3);autoUpdateTime:false;not null" json:"updatedAt"\`
}

func (Stamp) TableName() string {
	return "Stamp"
}

func (m *Stamp) BeforeCreate(tx *gorm.DB) error {
	now := tx.NowFunc().UTC().Truncate(time.Millisecond)
	if m.At.IsZero() {
		m.At = DateTime{Time: time.Date(2030, 1, 2, 3, 4, 5, 678000000, time.UTC)}
	}
	if m.UpdatedAt.IsZero() {
		m.UpdatedAt = DateTime{Time: now}
	}
	return nil
}

func (*Stamp) BeforeUpdate(tx *gorm.DB) error {
	now := tx.NowFunc().UTC().Truncate(time.Millisecond)
	if !tx.Statement.Changed("UpdatedAt") {
		tx.Statement.SetColumn("UpdatedAt", DateTime{Time: now})
	}
	return nil
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

type Date struct{ time.Time }

func (Date) GormDataType() string {
	return "time"
}

func (date Date) Value() (driver.Value, error) {
	return date.UTC().Format("2006-01-02"), nil
}

func (date *Date) Scan(src any) error {
	read, err := readPrismaTime(src)
	if err != nil || read.IsZero() {
		date.Time = time.Time{}
		return err
	}
	date.Time = time.Date(read.Year(), read.Month(), read.Day(), 0, 0, 0, 0, time.UTC)
	return nil
}

type TimeOfDay struct{ time.Time }

func (TimeOfDay) GormDataType() string {
	return "time"
}

func (clock TimeOfDay) Value() (driver.Value, error) {
	return clock.UTC().Truncate(time.Millisecond).Format("15:04:05.000"), nil
}

func (clock *TimeOfDay) Scan(src any) error {
	switch value := src.(type) {
	case nil:
		clock.Time = time.Time{}
		return nil
	case []byte:
		return clock.Scan(string(value))
	case string:
		if end := strings.IndexAny(value, "+-Z"); end > 0 {
			value = value[:end]
		}
		read, err := time.Parse("15:04:05.999999999", value)
		if err != nil {
			return fmt.Errorf("a time column held %q", value)
		}
		clock.Time = time.Date(1970, 1, 1, read.Hour(), read.Minute(), read.Second(), read.Nanosecond(), time.UTC).Truncate(time.Millisecond)
		return nil
	}
	read, err := readPrismaTime(src)
	clock.Time = time.Date(1970, 1, 1, read.Hour(), read.Minute(), read.Second(), read.Nanosecond(), time.UTC)
	return err
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })
})

describe('generateGormModels keys and singular relations', () => {
  // Session and VerificationToken are as Auth.js writes them: neither has an @id, and User still
  // has the sessions, so the struct has to be there and GORM needs a key to load it by.
  it('keys a model with no @id by its first @unique or @@unique', () => {
    expect(
      gormFor(`
model User {
  id       String    @id
  sessions Session[]
}

model Session {
  sessionToken String @unique
  userId       String
  user         User   @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model VerificationToken {
  identifier String
  token      String

  @@unique([identifier, token])
}
`),
    ).toBe(`package model

type User struct {
	ID       string    \`gorm:"column:id;primaryKey" json:"id"\`
	Sessions []Session \`gorm:"foreignKey:UserID;constraint:Session_userId_fkey,OnUpdate:CASCADE,OnDelete:CASCADE"\`
}

func (User) TableName() string {
	return "User"
}

type Session struct {
	SessionToken string \`gorm:"column:sessionToken;primaryKey;uniqueIndex:Session_sessionToken_key" json:"sessionToken"\`
	UserID       string \`gorm:"column:userId;not null" json:"userId"\`
	User         *User  \`gorm:"belongsTo"\`
}

func (Session) TableName() string {
	return "Session"
}

type VerificationToken struct {
	Identifier string \`gorm:"column:identifier;primaryKey;uniqueIndex:VerificationToken_identifier_token_key" json:"identifier"\`
	Token      string \`gorm:"column:token;primaryKey;uniqueIndex:VerificationToken_identifier_token_key" json:"token"\`
}

func (VerificationToken) TableName() string {
	return "VerificationToken"
}
`)
  })

  // By value, Account would hold a User that holds an Account: an invalid recursive type in Go.
  it('writes a belongs-to as a pointer, so two models can point at each other', () => {
    expect(
      gormFor(`
model User {
  id        String   @id
  accountId String?
  account   Account? @relation("AccountOnUser", fields: [accountId], references: [id])
  current   Account? @relation("CurrentUser")
}

model Account {
  id            String  @id
  currentUserId String? @unique
  currentUser   User?   @relation("CurrentUser", fields: [currentUserId], references: [id])
  users         User[]  @relation("AccountOnUser")
}
`),
    ).toBe(`package model

type User struct {
	ID        string   \`gorm:"column:id;primaryKey" json:"id"\`
	AccountID *string  \`gorm:"column:accountId" json:"accountId"\`
	Account   *Account \`gorm:"belongsTo"\`
	Current   *Account \`gorm:"foreignKey:CurrentUserID;constraint:Account_currentUserId_fkey,OnUpdate:CASCADE,OnDelete:SET NULL"\`
}

func (User) TableName() string {
	return "User"
}

type Account struct {
	ID            string  \`gorm:"column:id;primaryKey" json:"id"\`
	CurrentUserID *string \`gorm:"column:currentUserId;uniqueIndex:Account_currentUserId_key" json:"currentUserId"\`
	CurrentUser   *User   \`gorm:"foreignKey:CurrentUserID;belongsTo"\`
	Users         []User  \`gorm:"foreignKey:AccountID;constraint:User_accountId_fkey,OnUpdate:CASCADE,OnDelete:SET NULL"\`
}

func (Account) TableName() string {
	return "Account"
}
`)
  })

  // GORM guesses a struct field onto its own schema as belongs-to first and finds SuccessorID
  // there, so `Predecessor *User` would parse as a second belongs-to and load the successor.
  // A slice is guessed as has-many on SuccessorID, which schema.Parse (gorm v1.31.2) confirms.
  it('writes a 1:1 back side onto its own model as a slice, which GORM reads as has-many', () => {
    expect(
      gormFor(`
model User {
  id          String  @id
  successorId String? @unique
  successor   User?   @relation("Succession", fields: [successorId], references: [id])
  /// Who this user succeeds.
  predecessor User?   @relation("Succession")
}
`),
    ).toBe(`package model

type User struct {
	ID          string  \`gorm:"column:id;primaryKey" json:"id"\`
	SuccessorID *string \`gorm:"column:successorId;uniqueIndex:User_successorId_key" json:"successorId"\`
	Successor   *User   \`gorm:"foreignKey:SuccessorID;belongsTo"\`
	// Who this user succeeds.
	// A 1:1 onto User itself: GORM would read *User as belongs-to on the same key, so this is a slice of at most one.
	Predecessor []User \`gorm:"foreignKey:SuccessorID;constraint:User_successorId_fkey,OnUpdate:CASCADE,OnDelete:SET NULL"\`
}

func (User) TableName() string {
	return "User"
}
`)
  })
})

describe('generateGormModels fields that become one Go name', () => {
  // documenso's Account holds `createdAt` beside the `created_at` an OAuth provider returns; both
  // would be `CreatedAt`, which Go refuses as a redeclared field.
  it('numbers the second, its column tag naming its own column', () => {
    const code = gormFor(`
model Account {
  id         String   @id
  createdAt  DateTime @default(now())
  created_at Int?
}
`)
    expect(code).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"time"

	"gorm.io/gorm"
)

type Account struct {
	ID         string   \`gorm:"column:id;primaryKey" json:"id"\`
	CreatedAt  DateTime \`gorm:"column:createdAt;autoCreateTime:false;not null" json:"createdAt"\`
	CreatedAt1 *int     \`gorm:"column:created_at;size:32" json:"created_at"\`
}

func (Account) TableName() string {
	return "Account"
}

func (m *Account) BeforeCreate(tx *gorm.DB) error {
	now := tx.NowFunc().UTC().Truncate(time.Millisecond)
	if m.CreatedAt.IsZero() {
		m.CreatedAt = DateTime{Time: now}
	}
	return nil
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond).Format("2006-01-02T15:04:05.000-07:00"), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })

  // GORM fills a number named CreatedAt with the Unix seconds; the column is the caller's.
  it('keeps GORM from filling a number that keeps the name', () => {
    const code = gormFor(`
model Account {
  id         String    @id
  created_at Int?
  createdAt  DateTime?
}
`)
    expect(code).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"time"
)

type Account struct {
	ID         string    \`gorm:"column:id;primaryKey" json:"id"\`
	CreatedAt  *int      \`gorm:"column:created_at;size:32;autoCreateTime:false" json:"created_at"\`
	CreatedAt1 *DateTime \`gorm:"column:createdAt" json:"createdAt"\`
}

func (Account) TableName() string {
	return "Account"
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond).Format("2006-01-02T15:04:05.000-07:00"), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })

  it('names a renamed key as the struct that holds it does', () => {
    const code = gormFor(`
model User {
  id      String @id
  userId  String @unique
  user_id String
  posts   Post[]
}

model Post {
  id      String @id
  user_id String
  userId  String
  user    User   @relation(fields: [userId], references: [userId])
}
`)
    expect(code).toBe(`package model

type User struct {
	ID      string \`gorm:"column:id;primaryKey" json:"id"\`
	UserID  string \`gorm:"column:userId;uniqueIndex:User_userId_key;not null" json:"userId"\`
	UserID1 string \`gorm:"column:user_id;not null" json:"user_id"\`
	Posts   []Post \`gorm:"foreignKey:UserID1;references:UserID;constraint:Post_userId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

type Post struct {
	ID      string \`gorm:"column:id;primaryKey" json:"id"\`
	UserID  string \`gorm:"column:user_id;not null" json:"user_id"\`
	UserID1 string \`gorm:"column:userId;not null" json:"userId"\`
	User    *User  \`gorm:"foreignKey:UserID1;references:UserID;belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}
`)
  })
})

describe('doc comments', () => {
  it('writes the prose of /// comments as Go comments, keeping the struct gofmt-clean', () => {
    const dmmf = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          `datasource db {
  provider = "postgresql"
}
/// A person.
///
/// Second paragraph */ with \\\\ backslash.
model User {
  /// The key.
  id        Int      @id
  /// @z.string()
  name      String
  /// When they joined.
  /// Two lines.
  createdAt DateTime @default(now())
  /// Their posts.
  posts     Post[]
  tone      Tone
}
model Post {
  id       Int  @id
  /// Who wrote it.
  authorId Int
  /// The author.
  author   User @relation(fields: [authorId], references: [id])
}
/// How loud.
enum Tone {
  CALM
}
`,
        ],
      ],
    })
    const { models, enums, indexes } = datamodelOf(dmmf)
    expect(generateGormModels(models, enums, indexes)).toBe(`package model

import (
	"database/sql/driver"
	"fmt"
	"strconv"
	"time"

	"gorm.io/gorm"
)

// A person.
//
// Second paragraph */ with \\\\ backslash.
type User struct {
	// The key.
	ID   int    \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	Name string \`gorm:"column:name;not null" json:"name"\`
	// When they joined.
	// Two lines.
	CreatedAt DateTime \`gorm:"column:createdAt;autoCreateTime:false;not null" json:"createdAt"\`
	Tone      string   \`gorm:"column:tone;not null" json:"tone"\`
	// Their posts.
	Posts []Post \`gorm:"foreignKey:AuthorID;constraint:Post_authorId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

func (m *User) BeforeCreate(tx *gorm.DB) error {
	now := tx.NowFunc().UTC().Truncate(time.Millisecond)
	if m.CreatedAt.IsZero() {
		m.CreatedAt = DateTime{Time: now}
	}
	return nil
}

type Post struct {
	ID int \`gorm:"column:id;primaryKey;size:32" json:"id"\`
	// Who wrote it.
	AuthorID int \`gorm:"column:authorId;size:32;not null" json:"authorId"\`
	// The author.
	Author *User \`gorm:"foreignKey:AuthorID;belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}

type DateTime struct{ time.Time }

func (DateTime) GormDataType() string {
	return "time"
}

func (dateTime DateTime) Value() (driver.Value, error) {
	return dateTime.UTC().Truncate(time.Millisecond), nil
}

func (dateTime *DateTime) Scan(src any) error {
	read, err := readPrismaTime(src)
	dateTime.Time = read
	return err
}

var prismaTimeLayouts = []string{
	"2006-01-02T15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02T15:04:05.999999999",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02",
}

func readPrismaTime(src any) (time.Time, error) {
	switch value := src.(type) {
	case nil:
		return time.Time{}, nil
	case time.Time:
		return value.UTC().Truncate(time.Millisecond), nil
	case int64:
		return time.UnixMilli(value).UTC(), nil
	case []byte:
		return readPrismaTime(string(value))
	case string:
		if millis, err := strconv.ParseInt(value, 10, 64); err == nil {
			return time.UnixMilli(millis).UTC(), nil
		}
		for _, layout := range prismaTimeLayouts {
			if read, err := time.Parse(layout, value); err == nil {
				return read.UTC().Truncate(time.Millisecond), nil
			}
		}
		return time.Time{}, fmt.Errorf("a DateTime column held %q", value)
	}
	return time.Time{}, fmt.Errorf("a DateTime column held %T", src)
}
`)
  })
})
