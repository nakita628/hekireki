import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { generateSingleFile } from '../generator/sqlalchemy.js'
import { partialIndexWhere } from '../utils/prisma/partial-index.js'
import { prismaBlocks, relationMaps } from '../utils/prisma/schema-text.js'
import {
  generateAssociationTable,
  prismaTypeToPythonType,
  prismaTypeToSQLAlchemyType,
  pythonAttrName,
} from './sqlalchemy.js'

/** The datamodel of a schema the test expects Prisma to parse. */
function datamodelOf(result: ReturnType<typeof getDMMF>) {
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

// What a PostgreSQL module with a DateTime carries above its models: the type every DateTime is
// read through, as UTC, and the base that maps a plain `Mapped[datetime]` to it.
const UTC_DATE_TIME = `class UtcDateTime(TypeDecorator[datetime]):
    impl = TIMESTAMP
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        if value is None or value.tzinfo is None:
            return value
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        return None if value is None else value.replace(tzinfo=timezone.utc)


`
const UTC_DATE_TIME_TZ = `class UtcDateTimeTz(TypeDecorator[datetime]):
    impl = TIMESTAMP
    cache_ok = True

    def __init__(self, precision: Optional[int] = None) -> None:
        super().__init__(timezone=True, precision=precision)

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        return value if value is None or value.tzinfo else value.replace(tzinfo=timezone.utc)

    def process_result_value(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        return None if value is None else value.astimezone(timezone.utc)


`
const UTC_NOW = `def utc_now() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


`
const UTC_BASE = `class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {datetime: UtcDateTime(precision=3)}
`

describe('prismaTypeToSQLAlchemyType', () => {
  it('maps String to String', () => {
    expect(prismaTypeToSQLAlchemyType('String')).toBe('String')
  })

  it('maps Int to Integer', () => {
    expect(prismaTypeToSQLAlchemyType('Int')).toBe('Integer')
  })

  it('maps BigInt to BigInteger', () => {
    expect(prismaTypeToSQLAlchemyType('BigInt')).toBe('BigInteger')
  })

  it('maps Float to Float', () => {
    expect(prismaTypeToSQLAlchemyType('Float')).toBe('Float')
  })

  it('maps Decimal to Numeric', () => {
    expect(prismaTypeToSQLAlchemyType('Decimal')).toBe('Numeric')
  })

  it('maps Boolean to Boolean', () => {
    expect(prismaTypeToSQLAlchemyType('Boolean')).toBe('Boolean')
  })

  it('maps DateTime to DateTime', () => {
    expect(prismaTypeToSQLAlchemyType('DateTime')).toBe('DateTime')
  })

  it('maps Json to JSON', () => {
    expect(prismaTypeToSQLAlchemyType('Json')).toBe('JSON')
  })

  it('maps Bytes to LargeBinary', () => {
    expect(prismaTypeToSQLAlchemyType('Bytes')).toBe('LargeBinary')
  })

  it('maps unknown type to String', () => {
    expect(prismaTypeToSQLAlchemyType('Unknown')).toBe('String')
  })
})

describe('prismaTypeToPythonType', () => {
  it('maps String to str', () => {
    expect(prismaTypeToPythonType('String')).toBe('str')
  })

  it('maps Int to int', () => {
    expect(prismaTypeToPythonType('Int')).toBe('int')
  })

  it('maps BigInt to int', () => {
    expect(prismaTypeToPythonType('BigInt')).toBe('int')
  })

  it('maps Float to float', () => {
    expect(prismaTypeToPythonType('Float')).toBe('float')
  })

  it('maps Decimal to Decimal', () => {
    expect(prismaTypeToPythonType('Decimal')).toBe('Decimal')
  })

  it('maps Boolean to bool', () => {
    expect(prismaTypeToPythonType('Boolean')).toBe('bool')
  })

  it('maps DateTime to datetime', () => {
    expect(prismaTypeToPythonType('DateTime')).toBe('datetime')
  })

  it('maps Json to dict[str, Any]', () => {
    expect(prismaTypeToPythonType('Json')).toBe('dict[str, Any]')
  })

  it('maps Bytes to bytes', () => {
    expect(prismaTypeToPythonType('Bytes')).toBe('bytes')
  })

  it('maps unknown type to str', () => {
    expect(prismaTypeToPythonType('Unknown')).toBe('str')
  })
})

function makeField(overrides: Partial<DMMF.Field> & { name: string; type: string }): DMMF.Field {
  return {
    kind: 'scalar',
    isList: false,
    isRequired: true,
    isUnique: false,
    isId: false,
    isReadOnly: false,
    hasDefaultValue: false,
    isGenerated: false,
    isUpdatedAt: false,
    ...overrides,
  }
}

function makeModel(
  name: string,
  fields: DMMF.Field[],
  overrides?: Partial<DMMF.Model>,
): DMMF.Model {
  return {
    name,
    dbName: null,
    fields,
    primaryKey: null,
    uniqueFields: [],
    uniqueIndexes: [],
    ...overrides,
  } as DMMF.Model
}

describe('generateSingleFile', () => {
  it('generates a simple model with id and string field', () => {
    const models = [
      makeModel('User', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'name', type: 'String' }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]
`,
    )
  })

  it('handles optional fields', () => {
    const models = [
      makeModel('Post', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'title', type: 'String' }),
        makeField({ name: 'content', type: 'String', isRequired: false }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Post(Base):
    __tablename__ = "Post"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    title: Mapped[str]
    content: Mapped[Optional[str]]
`,
    )
  })

  it('handles autoincrement primary key', () => {
    const models = [
      makeModel('Item', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'label', type: 'String' }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Item(Base):
    __tablename__ = "Item"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    label: Mapped[str]
`,
    )
  })

  it('handles unique fields', () => {
    const models = [
      makeModel('Account', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'email', type: 'String', isUnique: true }),
      ]),
    ]

    expect(
      generateSingleFile(models, undefined, [
        { model: 'Account', type: 'unique', isDefinedOnField: true, fields: [{ name: 'email' }] },
      ]),
    ).toBe(
      `from sqlalchemy import Index, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    email: Mapped[str]

    __table_args__ = (
        Index("Account_email_key", "email", unique=True),
    )
`,
    )
  })

  it('handles DateTime with now() default', () => {
    const models = [
      makeModel('Event', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import Dialect, MetaData, TypeDecorator, text
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


${UTC_DATE_TIME}${UTC_NOW}${UTC_BASE}

class Event(Base):
    __tablename__ = "Event"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    created_at: Mapped[datetime] = mapped_column("createdAt", default=utc_now, server_default=text("CURRENT_TIMESTAMP"))
`,
    )
  })

  it('handles updatedAt field', () => {
    const models = [
      makeModel('Record', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import Dialect, MetaData, TypeDecorator
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


${UTC_DATE_TIME}${UTC_NOW}${UTC_BASE}

class Record(Base):
    __tablename__ = "Record"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    updated_at: Mapped[datetime] = mapped_column("updatedAt", default=utc_now, onupdate=utc_now)
`,
    )
  })

  it('handles boolean default', () => {
    const models = [
      makeModel('Setting', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'active',
          type: 'Boolean',
          hasDefaultValue: true,
          default: true,
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Setting(Base):
    __tablename__ = "Setting"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    active: Mapped[bool] = mapped_column(default=True, server_default=text("true"))
`,
    )
  })

  it('handles false boolean default', () => {
    const models = [
      makeModel('Flag', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'enabled',
          type: 'Boolean',
          hasDefaultValue: true,
          default: false,
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Flag(Base):
    __tablename__ = "Flag"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    enabled: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
`,
    )
  })

  it('handles string default', () => {
    const models = [
      makeModel('Config', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'status',
          type: 'String',
          hasDefaultValue: true,
          default: 'active',
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Config(Base):
    __tablename__ = "Config"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    status: Mapped[str] = mapped_column(default="active", server_default=text("'active'"))
`,
    )
  })

  it('handles numeric default', () => {
    const models = [
      makeModel('Limit', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'maxRetries',
          type: 'Int',
          hasDefaultValue: true,
          default: 3,
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Limit(Base):
    __tablename__ = "Limit"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    max_retries: Mapped[int] = mapped_column("maxRetries", default=3, server_default=text("3"))
`,
    )
  })

  it('handles enums', () => {
    const models = [
      makeModel('User', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'role', type: 'Role', kind: 'enum' }),
      ]),
    ]
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Role',
        values: [
          { name: 'ADMIN', dbName: null },
          { name: 'USER', dbName: null },
        ],
      },
    ]

    expect(generateSingleFile(models, enums)).toBe(
      `from sqlalchemy import Enum, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class User(Base):
    __tablename__ = "User"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    role: Mapped[str] = mapped_column(Enum("ADMIN", "USER", name="Role"))
`,
    )
  })

  it('handles enum with default value', () => {
    const models = [
      makeModel('User', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'role',
          type: 'Role',
          kind: 'enum',
          hasDefaultValue: true,
          default: 'USER',
        }),
      ]),
    ]
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Role',
        values: [
          { name: 'ADMIN', dbName: null },
          { name: 'USER', dbName: null },
        ],
      },
    ]

    expect(generateSingleFile(models, enums)).toBe(
      `from sqlalchemy import Enum, MetaData, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class User(Base):
    __tablename__ = "User"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    role: Mapped[str] = mapped_column(Enum("ADMIN", "USER", name="Role"), default="USER", server_default=text("'USER'"))
`,
    )
  })

  it('handles relations (belongsTo + hasMany)', () => {
    const userModel = makeModel('User', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'name', type: 'String' }),
      makeField({
        name: 'posts',
        type: 'Post',
        kind: 'object',
        isList: true,
        isRequired: false,
        relationName: 'PostToUser',
      }),
    ])

    const postModel = makeModel('Post', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'title', type: 'String' }),
      makeField({ name: 'userId', type: 'String' }),
      makeField({
        name: 'user',
        type: 'User',
        kind: 'object',
        isRequired: true,
        relationName: 'PostToUser',
        relationFromFields: ['userId'],
        relationToFields: ['id'],
      }),
    ])

    expect(generateSingleFile([userModel, postModel])).toBe(
      `from sqlalchemy import ForeignKey, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]

    posts: Mapped[list["Post"]] = relationship(passive_deletes="all", back_populates="user")

class Post(Base):
    __tablename__ = "Post"

    id: Mapped[str] = mapped_column(primary_key=True)
    title: Mapped[str]
    user_id: Mapped[str] = mapped_column("userId", ForeignKey("User.id", ondelete="RESTRICT", onupdate="CASCADE", name="Post_userId_fkey"))

    user: Mapped["User"] = relationship(back_populates="posts")
`,
    )
  })

  it('handles hasOne relation', () => {
    const userModel = makeModel('User', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'name', type: 'String' }),
      makeField({
        name: 'profile',
        type: 'Profile',
        kind: 'object',
        isList: false,
        isRequired: false,
        relationName: 'ProfileToUser',
      }),
    ])

    const profileModel = makeModel('Profile', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'bio', type: 'String' }),
      makeField({ name: 'userId', type: 'String', isUnique: true }),
      makeField({
        name: 'user',
        type: 'User',
        kind: 'object',
        isRequired: true,
        relationName: 'ProfileToUser',
        relationFromFields: ['userId'],
        relationToFields: ['id'],
      }),
    ])

    expect(
      generateSingleFile([userModel, profileModel], undefined, [
        { model: 'Profile', type: 'unique', isDefinedOnField: true, fields: [{ name: 'userId' }] },
      ]),
    ).toBe(
      `from sqlalchemy import ForeignKey, Index, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]

    profile: Mapped[Optional["Profile"]] = relationship(passive_deletes="all", back_populates="user")

class Profile(Base):
    __tablename__ = "Profile"

    id: Mapped[str] = mapped_column(primary_key=True)
    bio: Mapped[str]
    user_id: Mapped[str] = mapped_column("userId", ForeignKey("User.id", ondelete="RESTRICT", onupdate="CASCADE", name="Profile_userId_fkey"))

    __table_args__ = (
        Index("Profile_userId_key", "userId", unique=True),
    )

    user: Mapped["User"] = relationship(back_populates="profile")
`,
    )
  })

  it('handles models with dbName (@@map)', () => {
    const models = [
      makeModel(
        'UserProfile',
        [
          makeField({ name: 'id', type: 'Int', isId: true }),
          makeField({ name: 'displayName', type: 'String' }),
        ],
        { dbName: 'user_profiles' },
      ),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class UserProfile(Base):
    __tablename__ = "user_profiles"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    display_name: Mapped[str] = mapped_column("displayName")
`,
    )
  })

  it('handles composite unique constraints', () => {
    const models = [
      makeModel(
        'Membership',
        [
          makeField({ name: 'id', type: 'Int', isId: true }),
          makeField({ name: 'userId', type: 'String' }),
          makeField({ name: 'orgId', type: 'String' }),
        ],
        { uniqueFields: [['userId', 'orgId']] },
      ),
    ]

    expect(
      generateSingleFile(models, undefined, [
        {
          model: 'Membership',
          type: 'unique',
          isDefinedOnField: false,
          fields: [{ name: 'userId' }, { name: 'orgId' }],
        },
      ]),
    ).toBe(
      `from sqlalchemy import Index, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Membership(Base):
    __tablename__ = "Membership"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    user_id: Mapped[str] = mapped_column("userId")
    org_id: Mapped[str] = mapped_column("orgId")

    __table_args__ = (
        Index("Membership_userId_orgId_key", "userId", "orgId", unique=True),
    )
`,
    )
  })

  it('handles indexes', () => {
    const models = [
      makeModel('Article', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'slug', type: 'String' }),
      ]),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'Article',
        type: 'normal',
        fields: [{ name: 'slug' }],
        dbName: 'idx_article_slug',
      } as unknown as DMMF.Index,
    ]

    expect(generateSingleFile(models, undefined, indexes)).toBe(
      `from sqlalchemy import Index, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Article(Base):
    __tablename__ = "Article"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    slug: Mapped[str]

    __table_args__ = (
        Index("idx_article_slug", "slug"),
    )
`,
    )
  })

  it('handles native type VarChar', () => {
    const models = [
      makeModel('Tag', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'label',
          type: 'String',
          nativeType: ['VarChar', ['255']],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Tag(Base):
    __tablename__ = "Tag"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    label: Mapped[str] = mapped_column(String(255))
`,
    )
  })

  it('handles native type Char', () => {
    const models = [
      makeModel('Code', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'code',
          type: 'String',
          nativeType: ['Char', ['6']],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import CHAR, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Code(Base):
    __tablename__ = "Code"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    code: Mapped[str] = mapped_column(CHAR(6))
`,
    )
  })

  it('handles native type Uuid', () => {
    const models = [
      makeModel('Entity', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          nativeType: ['Uuid', []],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Uuid
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
import uuid as uuid_mod


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Entity(Base):
    __tablename__ = "Entity"

    id: Mapped[uuid_mod.UUID] = mapped_column(Uuid, primary_key=True)
`,
    )
  })

  it('handles native type Decimal with precision/scale', () => {
    const models = [
      makeModel('Product', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'price',
          type: 'Decimal',
          nativeType: ['Decimal', ['10', '2']],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Numeric
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from decimal import Decimal as DecimalType


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Product(Base):
    __tablename__ = "Product"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    price: Mapped[DecimalType] = mapped_column(Numeric(precision=10, scale=2))
`,
    )
  })

  it('handles native type Text', () => {
    const models = [
      makeModel('Note', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'body',
          type: 'String',
          nativeType: ['Text', []],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Note(Base):
    __tablename__ = "Note"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    body: Mapped[str]
`,
    )
  })

  it('handles native type SmallInt', () => {
    const models = [
      makeModel('Sensor', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'value',
          type: 'Int',
          nativeType: ['SmallInt', []],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, SmallInteger
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Sensor(Base):
    __tablename__ = "Sensor"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    value: Mapped[int] = mapped_column(SmallInteger)
`,
    )
  })

  it('handles native type DoublePrecision', () => {
    const models = [
      makeModel('Measurement', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'reading',
          type: 'Float',
          nativeType: ['DoublePrecision', []],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Measurement(Base):
    __tablename__ = "Measurement"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    reading: Mapped[float]
`,
    )
  })

  it('handles native type Date', () => {
    const models = [
      makeModel('Birthday', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'day',
          type: 'DateTime',
          nativeType: ['Date', []],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import Date, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from datetime import date


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Birthday(Base):
    __tablename__ = "Birthday"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    day: Mapped[date] = mapped_column(Date)
`,
    )
  })

  it('handles native type Time', () => {
    const models = [
      makeModel('Schedule', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'startTime',
          type: 'DateTime',
          nativeType: ['Time', []],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Time
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from datetime import time as time_type


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Schedule(Base):
    __tablename__ = "Schedule"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    start_time: Mapped[time_type] = mapped_column("startTime", Time)
`,
    )
  })

  it('handles native type JsonB', () => {
    const models = [
      makeModel('Doc', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'data',
          type: 'Json',
          nativeType: ['JsonB', []],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Doc(Base):
    __tablename__ = "Doc"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB)
`,
    )
  })

  it('skips models without primary key', () => {
    const models = [makeModel('NoId', [makeField({ name: 'value', type: 'String' })])]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}



`,
    )
  })

  // A mariadb:// URL names the dialect mariadb, whose DDL compiler reads only mariadb_ options.
  it('gives a MySQL join table its charset and collation under both dialect names', () => {
    expect(
      generateAssociationTable(
        {
          tableName: '_PostToTag',
          varName: 'post_to_tag',
          leftModel: 'Post',
          leftTable: 'Post',
          leftPkField: makeField({ name: 'id', type: 'Int', isId: true }),
          rightModel: 'Tag',
          rightTable: 'Tag',
          rightPkField: makeField({ name: 'id', type: 'Int', isId: true }),
        },
        'mysql',
      ),
    ).toBe(`post_to_tag = Table(
    "_PostToTag",
    Base.metadata,
    Column("A", Integer, ForeignKey("Post.id", ondelete="CASCADE", onupdate="CASCADE", name="_PostToTag_A_fkey"), nullable=False),
    Column("B", Integer, ForeignKey("Tag.id", ondelete="CASCADE", onupdate="CASCADE", name="_PostToTag_B_fkey"), nullable=False),
    Index("_PostToTag_AB_unique", "A", "B", unique=True),
    Index("_PostToTag_B_index", "B"),
    mysql_charset="utf8mb4",
    mysql_collate="utf8mb4_unicode_ci",
    mariadb_charset="utf8mb4",
    mariadb_collate="utf8mb4_unicode_ci",
)`)
  })

  it('handles many-to-many relations', () => {
    const postModel = makeModel('Post', [
      makeField({ name: 'id', type: 'Int', isId: true }),
      makeField({ name: 'title', type: 'String' }),
      makeField({
        name: 'tags',
        type: 'Tag',
        kind: 'object',
        isList: true,
        isRequired: false,
        relationName: 'PostToTag',
      }),
    ])

    const tagModel = makeModel('Tag', [
      makeField({ name: 'id', type: 'Int', isId: true }),
      makeField({ name: 'name', type: 'String' }),
      makeField({
        name: 'posts',
        type: 'Post',
        kind: 'object',
        isList: true,
        isRequired: false,
        relationName: 'PostToTag',
      }),
    ])

    expect(generateSingleFile([postModel, tagModel])).toBe(
      `from sqlalchemy import Column, ForeignKey, Index, Integer, MetaData, PrimaryKeyConstraint, Table, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}

post_to_tag = Table(
    "_PostToTag",
    Base.metadata,
    Column("A", Integer, ForeignKey("Post.id", ondelete="CASCADE", onupdate="CASCADE", name="_PostToTag_A_fkey"), nullable=False),
    Column("B", Integer, ForeignKey("Tag.id", ondelete="CASCADE", onupdate="CASCADE", name="_PostToTag_B_fkey"), nullable=False),
    PrimaryKeyConstraint("A", "B", name="_PostToTag_AB_pkey"),
    Index("_PostToTag_B_index", "B"),
)


class Post(Base):
    __tablename__ = "Post"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    title: Mapped[str]

    tags: Mapped[list["Tag"]] = relationship(secondary=post_to_tag, back_populates="posts")

class Tag(Base):
    __tablename__ = "Tag"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    name: Mapped[str]

    posts: Mapped[list["Post"]] = relationship(secondary=post_to_tag, back_populates="tags")
`,
    )
  })

  it('handles composite primary key (@@id)', () => {
    const userModel = makeModel('User', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'name', type: 'String' }),
      makeField({
        name: 'likes',
        type: 'Like',
        kind: 'object',
        isList: true,
        isRequired: false,
        relationName: 'LikeToUser',
      }),
    ])

    const postModel = makeModel('Post', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'title', type: 'String' }),
      makeField({
        name: 'likes',
        type: 'Like',
        kind: 'object',
        isList: true,
        isRequired: false,
        relationName: 'LikeToPost',
      }),
    ])

    const likeModel = makeModel(
      'Like',
      [
        makeField({ name: 'userId', type: 'String' }),
        makeField({ name: 'postId', type: 'String' }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          isRequired: true,
          relationName: 'LikeToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
        makeField({
          name: 'post',
          type: 'Post',
          kind: 'object',
          isRequired: true,
          relationName: 'LikeToPost',
          relationFromFields: ['postId'],
          relationToFields: ['id'],
        }),
      ],
      { primaryKey: { name: null, fields: ['userId', 'postId'] } as unknown as DMMF.PrimaryKey },
    )

    expect(generateSingleFile([userModel, postModel, likeModel])).toBe(
      `from sqlalchemy import ForeignKey, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]

    likes: Mapped[list["Like"]] = relationship(passive_deletes="all", back_populates="user")

class Post(Base):
    __tablename__ = "Post"

    id: Mapped[str] = mapped_column(primary_key=True)
    title: Mapped[str]

    likes: Mapped[list["Like"]] = relationship(passive_deletes="all", back_populates="post")

class Like(Base):
    __tablename__ = "Like"

    user_id: Mapped[str] = mapped_column("userId", ForeignKey("User.id", ondelete="RESTRICT", onupdate="CASCADE", name="Like_userId_fkey"), primary_key=True)
    post_id: Mapped[str] = mapped_column("postId", ForeignKey("Post.id", ondelete="RESTRICT", onupdate="CASCADE", name="Like_postId_fkey"), primary_key=True)

    user: Mapped["User"] = relationship(back_populates="likes")
    post: Mapped["Post"] = relationship(back_populates="likes")
`,
    )
  })

  it('handles self-referencing relations with foreign_keys disambiguation', () => {
    const userModel = makeModel('User', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'name', type: 'String' }),
      makeField({
        name: 'followers',
        type: 'Follow',
        kind: 'object',
        isList: true,
        isRequired: false,
        relationName: 'Follower',
      }),
      makeField({
        name: 'following',
        type: 'Follow',
        kind: 'object',
        isList: true,
        isRequired: false,
        relationName: 'Following',
      }),
    ])

    const followModel = makeModel('Follow', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'followerId', type: 'String' }),
      makeField({ name: 'followingId', type: 'String' }),
      makeField({
        name: 'follower',
        type: 'User',
        kind: 'object',
        isRequired: true,
        relationName: 'Following',
        relationFromFields: ['followerId'],
        relationToFields: ['id'],
      }),
      makeField({
        name: 'following',
        type: 'User',
        kind: 'object',
        isRequired: true,
        relationName: 'Follower',
        relationFromFields: ['followingId'],
        relationToFields: ['id'],
      }),
    ])

    expect(generateSingleFile([userModel, followModel])).toBe(
      `from sqlalchemy import ForeignKey, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]

    followers: Mapped[list["Follow"]] = relationship(foreign_keys="Follow.following_id", passive_deletes="all", back_populates="following")
    following: Mapped[list["Follow"]] = relationship(foreign_keys="Follow.follower_id", passive_deletes="all", back_populates="follower")

class Follow(Base):
    __tablename__ = "Follow"

    id: Mapped[str] = mapped_column(primary_key=True)
    follower_id: Mapped[str] = mapped_column("followerId", ForeignKey("User.id", ondelete="RESTRICT", onupdate="CASCADE", name="Follow_followerId_fkey"))
    following_id: Mapped[str] = mapped_column("followingId", ForeignKey("User.id", ondelete="RESTRICT", onupdate="CASCADE", name="Follow_followingId_fkey"))

    follower: Mapped["User"] = relationship(foreign_keys="Follow.follower_id", back_populates="following")
    following: Mapped["User"] = relationship(foreign_keys="Follow.following_id", back_populates="followers")
`,
    )
  })

  it('handles multiple models together', () => {
    const models = [
      makeModel('User', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'name', type: 'String' }),
      ]),
      makeModel('Post', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'title', type: 'String' }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    name: Mapped[str]

class Post(Base):
    __tablename__ = "Post"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    title: Mapped[str]
`,
    )
  })

  it('handles Bytes and Json types', () => {
    const models = [
      makeModel('Blob', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'data', type: 'Bytes' }),
        makeField({ name: 'meta', type: 'Json' }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Blob(Base):
    __tablename__ = "Blob"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    data: Mapped[bytes]
    meta: Mapped[dict[str, Any]] = mapped_column(JSONB)
`,
    )
  })

  it('handles BigInt and Float types', () => {
    const models = [
      makeModel('Metric', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'counter', type: 'BigInt' }),
        makeField({ name: 'rate', type: 'Float' }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import BigInteger, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Metric(Base):
    __tablename__ = "Metric"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    counter: Mapped[int] = mapped_column(BigInteger)
    rate: Mapped[float]
`,
    )
  })

  it('handles field with dbName (@map)', () => {
    const models = [
      makeModel('User', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'firstName', type: 'String', dbName: 'first_name' }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    first_name: Mapped[str]
`,
    )
  })

  it('handles combined: createdAt + updatedAt + optional + unique + default', () => {
    const models = [
      makeModel('Article', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'title', type: 'String' }),
        makeField({ name: 'slug', type: 'String', isUnique: true }),
        makeField({ name: 'body', type: 'String', isRequired: false }),
        makeField({
          name: 'published',
          type: 'Boolean',
          hasDefaultValue: true,
          default: false,
        }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
      ]),
    ]

    expect(
      generateSingleFile(models, undefined, [
        { model: 'Article', type: 'unique', isDefinedOnField: true, fields: [{ name: 'slug' }] },
      ]),
    ).toBe(
      `from sqlalchemy import Dialect, Index, MetaData, Text, TypeDecorator, text
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


${UTC_DATE_TIME}${UTC_NOW}class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {datetime: UtcDateTime(precision=3), str: Text}


class Article(Base):
    __tablename__ = "Article"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    title: Mapped[str]
    slug: Mapped[str]
    body: Mapped[Optional[str]]
    published: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column("createdAt", default=utc_now, server_default=text("CURRENT_TIMESTAMP"))
    updated_at: Mapped[datetime] = mapped_column("updatedAt", default=utc_now, onupdate=utc_now)

    __table_args__ = (
        Index("Article_slug_key", "slug", unique=True),
    )
`,
    )
  })
})

// The module for a schema with one datasource, as Prisma parses it.
function generateFor(provider: string, schema: string, views: ReadonlySet<string> = new Set()) {
  const { models, enums, indexes } = datamodelOf(
    getDMMF({
      datamodel: [['schema.prisma', `datasource db {\n  provider = "${provider}"\n}\n${schema}`]],
    }),
  )
  return generateSingleFile(models, enums, indexes, provider, views)
}

describe('autoincrement() on a column that is not the key', () => {
  it("is PostgreSQL's SERIAL: the next value of the sequence the column's DEFAULT reads", () => {
    const code = generateFor(
      'postgresql',
      `model Counter {
  id       Int    @id
  metricId Int    @unique @default(autoincrement()) @map("metric_id")
  total    BigInt @unique @default(autoincrement())
}
model TableNameThatIsQuiteLongForTheSequenceToFit1234 {
  id                                    Int @id
  column_name_that_is_also_long_for_it_abc Int @unique @default(autoincrement())
}`,
    )

    expect(code).toBe(`from sqlalchemy import BigInteger, Index, MetaData, Sequence
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Counter(Base):
    __tablename__ = "Counter"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    metric_id: Mapped[int] = mapped_column(server_default=Sequence("Counter_metric_id_seq", metadata=Base.metadata).next_value())
    total: Mapped[int] = mapped_column(BigInteger, server_default=Sequence("Counter_total_seq", metadata=Base.metadata).next_value())

    __table_args__ = (
        Index("Counter_metric_id_key", "metric_id", unique=True),
        Index("Counter_total_key", "total", unique=True),
    )

class TableNameThatIsQuiteLongForTheSequenceToFit1234(Base):
    __tablename__ = "TableNameThatIsQuiteLongForTheSequenceToFit1234"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    column_name_that_is_also_long_for_it_abc: Mapped[int] = mapped_column(server_default=Sequence("TableNameThatIsQuiteLongForTh_column_name_that_is_also_long_seq", metadata=Base.metadata).next_value())

    __table_args__ = (
        Index("TableNameThatIsQuiteLongForTheSequenceToFit1234_column_name_key", "column_name_that_is_also_long_for_it_abc", unique=True),
    )
`)

    // PostgreSQL shortens the longer of the two names until the sequence's fits in 63.
  })

  it('names the sequence in UTF-8 bytes, as PostgreSQL cuts it', () => {
    const code = generateFor(
      'postgresql',
      `model Counter {
  id       Int @id
  metricId Int @unique @default(autoincrement()) @map("metric_id")

  @@map("${'カウンター'.repeat(4)}")
}`,
    )

    expect(code).toBe(`from sqlalchemy import Index, MetaData, Sequence
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Counter(Base):
    __tablename__ = "カウンターカウンターカウンターカウンター"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    metric_id: Mapped[int] = mapped_column(server_default=Sequence("カウンターカウンターカウンターカ_metric_id_seq", metadata=Base.metadata).next_value())

    __table_args__ = (
        Index("カウンターカウンターカウンターカウンタ_key", "metric_id", unique=True),
    )
`)
  })

  it('keeps a model named Sequence or FetchedValue from shadowing the import', () => {
    const postgres = generateFor(
      'postgresql',
      `model Sequence {
  id    Int @id
  total Int @unique @default(autoincrement())
}`,
    )
    const mysql = generateFor(
      'mysql',
      `model FetchedValue {
  id    Int @id
  total Int @unique @default(autoincrement())
}`,
    )

    expect(postgres).toBe(`from sqlalchemy import Index, MetaData, Sequence
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Sequence_(Base):
    __tablename__ = "Sequence"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    total: Mapped[int] = mapped_column(server_default=Sequence("Sequence_total_seq", metadata=Base.metadata).next_value())

    __table_args__ = (
        Index("Sequence_total_key", "total", unique=True),
    )
`)

    expect(mysql).toBe(`from sqlalchemy import FetchedValue, UniqueConstraint
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.schema import CreateColumn
from typing import Any


@compiles(CreateColumn, "mysql", "mariadb")
def _auto_increment_column(create: CreateColumn, compiler: Any, **kw: Any) -> str:
    ddl: str = compiler.visit_create_column(create, **kw)
    return f"{ddl} AUTO_INCREMENT" if create.element.info.get("auto_increment") else ddl


class Base(DeclarativeBase):
    pass


class FetchedValue_(Base):
    __tablename__ = "FetchedValue"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    total: Mapped[int] = mapped_column(server_default=FetchedValue(), info={"auto_increment": True})

    __table_args__ = (
        UniqueConstraint("total", name="FetchedValue_total_key"),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  it("is CockroachDB's unique_rowid(), on the BigInt it allows", () => {
    const code = generateFor(
      'cockroachdb',
      `model Counter {
  id    Int    @id
  total BigInt @unique @default(autoincrement())
}`,
    )

    expect(code).toBe(`from sqlalchemy import BigInteger, Index, MetaData, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Counter(Base):
    __tablename__ = "Counter"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    total: Mapped[int] = mapped_column(BigInteger, server_default=text("unique_rowid()"))

    __table_args__ = (
        Index("Counter_total_key", "total", unique=True),
    )
`)
  })

  it('makes a non-key sequence() on CockroachDB the identity column Prisma makes', () => {
    const code = generateFor(
      'cockroachdb',
      `model Counter {
  id    BigInt @id @default(sequence())
  total BigInt @unique @default(sequence())
}`,
    )

    expect(code).toBe(`from sqlalchemy import BigInteger, Identity, Index, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Counter(Base):
    __tablename__ = "Counter"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=False)
    total: Mapped[int] = mapped_column(BigInteger, Identity())

    __table_args__ = (
        Index("Counter_total_key", "total", unique=True),
    )
`)
  })

  it("is MySQL's AUTO_INCREMENT, which the model leaves to the database", () => {
    const code = generateFor(
      'mysql',
      `model Counter {
  id       Int    @id
  metricId Int    @unique @default(autoincrement()) @map("metric_id")
}
model Pair {
  id    Int    @id
  seq   BigInt @default(autoincrement()) @db.UnsignedBigInt
  label String

  @@unique([seq, label])
}
model Indexed {
  id    Int    @id
  seq   Int    @default(autoincrement())
  label String

  @@index([seq])
  @@unique([label, seq])
}`,
    )

    // MySQL takes an AUTO_INCREMENT column only on a key of CREATE TABLE: the unique keys led by
    // one are UniqueConstraints, written in it. One keyed only after the table, by an Index, is
    // left as it was, which MySQL would refuse with AUTO_INCREMENT.
    expect(code).toBe(
      `from sqlalchemy import FetchedValue, Index, String, UniqueConstraint
from sqlalchemy.dialects.mysql import BIGINT
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.schema import CreateColumn
from typing import Any


@compiles(CreateColumn, "mysql", "mariadb")
def _auto_increment_column(create: CreateColumn, compiler: Any, **kw: Any) -> str:
    ddl: str = compiler.visit_create_column(create, **kw)
    return f"{ddl} AUTO_INCREMENT" if create.element.info.get("auto_increment") else ddl


class Base(DeclarativeBase):
    type_annotation_map = {str: String(191)}


class Counter(Base):
    __tablename__ = "Counter"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    metric_id: Mapped[int] = mapped_column(server_default=FetchedValue(), info={"auto_increment": True})

    __table_args__ = (
        UniqueConstraint("metric_id", name="Counter_metric_id_key"),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )

class Pair(Base):
    __tablename__ = "Pair"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    seq: Mapped[int] = mapped_column(BIGINT(unsigned=True), server_default=FetchedValue(), info={"auto_increment": True})
    label: Mapped[str]

    __table_args__ = (
        UniqueConstraint("seq", "label", name="Pair_seq_label_key"),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )

class Indexed(Base):
    __tablename__ = "Indexed"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    seq: Mapped[int] = mapped_column(server_default=FetchedValue())
    label: Mapped[str]

    __table_args__ = (
        Index("Indexed_seq_idx", "seq"),
        Index("Indexed_label_seq_key", "label", "seq", unique=True),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`,
    )
  })

  it('writes no CreateColumn compiler where no MySQL column is AUTO_INCREMENT', () => {
    const code = generateFor(
      'mysql',
      `model Indexed {
  id  Int @id
  seq Int @default(autoincrement())

  @@index([seq])
}`,
    )

    expect(code).toBe(`from sqlalchemy import FetchedValue, Index
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Indexed(Base):
    __tablename__ = "Indexed"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    seq: Mapped[int] = mapped_column(server_default=FetchedValue())

    __table_args__ = (
        Index("Indexed_seq_idx", "seq"),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  it("is SQL Server's IDENTITY, which the model leaves to the database", () => {
    const code = generateFor(
      'sqlserver',
      `model Counter {
  id       Int @id
  metricId Int @unique @default(autoincrement()) @map("metric_id")
}`,
    )

    expect(code).toBe(`from sqlalchemy import FetchedValue, Index, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Counter(Base):
    __tablename__ = "Counter"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    metric_id: Mapped[int] = mapped_column(server_default=FetchedValue())

    __table_args__ = (
        Index("Counter_metric_id_key", "metric_id", unique=True),
    )
`)
  })

  it("leaves a view's column as it is: the table's alone takes a sequence", () => {
    const code = generateFor(
      'postgresql',
      `generator client {
  provider        = "prisma-client"
  previewFeatures = ["views"]
}
model Counter {
  id       Int @id
  metricId Int @unique @default(autoincrement()) @map("metric_id")
}
view CounterView {
  id       Int @unique
  metricId Int @default(autoincrement()) @map("metric_id")
}`,
      new Set(['CounterView']),
    )

    expect(code.split('Sequence(')).toHaveLength(2)
    expect(code).toBe(`from sqlalchemy import Index, MetaData, Sequence
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Counter(Base):
    __tablename__ = "Counter"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    metric_id: Mapped[int] = mapped_column(server_default=Sequence("Counter_metric_id_seq", metadata=Base.metadata).next_value())

    __table_args__ = (
        Index("Counter_metric_id_key", "metric_id", unique=True),
    )

class CounterView(Base):
    __tablename__ = "CounterView"
    # A database view: its own MetaData keeps it out of Base.metadata, so create_all(), drop_all()
    # and Alembic's autogenerate leave it alone. Read it; do not write to it.
    metadata = MetaData()

    id: Mapped[int] = mapped_column()
    metric_id: Mapped[int]

    __mapper_args__ = {"primary_key": [id]}
`)
  })
})

describe('uuid default generation', () => {
  it('generates client-side defaults for uuid() and uuid(7) primary keys', () => {
    const models = [
      makeModel('User', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
      ]),
      makeModel('Event', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [7] },
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
import uuid as uuid_mod
import uuid6


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: str(uuid_mod.uuid4()))

class Event(Base):
    __tablename__ = "Event"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: str(uuid6.uuid7()))
`,
    )
  })
})

describe('ulid default generation', () => {
  it('generates a client-side ULID default for ulid() primary keys', () => {
    const models = [
      makeModel('Ticket', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'ulid', args: [] },
        }),
        makeField({ name: 'label', type: 'String' }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from ulid import ULID


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Ticket(Base):
    __tablename__ = "Ticket"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: str(ULID()))
    label: Mapped[str]
`,
    )
  })
})

describe('cuid and nanoid default generation', () => {
  it('names a join table that would hide a module an id default reads after its table', () => {
    const result = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          `datasource db {
  provider = "postgresql"
}
model Link {
  id   String @id @default(nanoid())
  tags Tag[]  @relation("Nanoid")
}
model Tag {
  id    Int    @id
  links Link[] @relation("Nanoid")
}`,
        ],
      ],
    })
    const { models, enums, indexes } = datamodelOf(result)
    const code = generateSingleFile(models, enums, indexes)

    expect(code)
      .toBe(`from sqlalchemy import Column, ForeignKey, Index, Integer, MetaData, PrimaryKeyConstraint, Table, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
import nanoid


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}

nanoid_table = Table(
    "_Nanoid",
    Base.metadata,
    Column("A", Text, ForeignKey("Link.id", ondelete="CASCADE", onupdate="CASCADE", name="_Nanoid_A_fkey"), nullable=False),
    Column("B", Integer, ForeignKey("Tag.id", ondelete="CASCADE", onupdate="CASCADE", name="_Nanoid_B_fkey"), nullable=False),
    PrimaryKeyConstraint("A", "B", name="_Nanoid_AB_pkey"),
    Index("_Nanoid_B_index", "B"),
)


class Link(Base):
    __tablename__ = "Link"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: nanoid.generate())

    tags: Mapped[list["Tag"]] = relationship(secondary=nanoid_table, back_populates="links")

class Tag(Base):
    __tablename__ = "Tag"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    links: Mapped[list["Link"]] = relationship(secondary=nanoid_table, back_populates="tags")
`)
  })

  it('makes cuid(), cuid(2), nanoid() and nanoid(n) in the client, on keys and other columns', () => {
    const result = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          `datasource db {
  provider = "postgresql"
}
model Profile {
  id   String @id @default(cuid())
  slug String @default(cuid())
}
model Badge {
  id    String @id @default(cuid(2))
  token String @default(cuid(2))
}
model Link {
  id   String @id @default(nanoid())
  code String @default(nanoid())
}
model Coupon {
  id   String @id @default(nanoid(10))
  code String @default(nanoid(16))
}
`,
        ],
      ],
    })
    const { models, enums, indexes } = datamodelOf(result)

    expect(generateSingleFile(models, enums, indexes)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
import cuid  # type: ignore[import-untyped, unused-ignore]
import cuid2
import nanoid


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Profile(Base):
    __tablename__ = "Profile"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: cuid.cuid())
    slug: Mapped[str] = mapped_column(default=lambda: cuid.cuid())

class Badge(Base):
    __tablename__ = "Badge"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: cuid2.create_id())
    token: Mapped[str] = mapped_column(default=lambda: cuid2.create_id())

class Link(Base):
    __tablename__ = "Link"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: nanoid.generate())
    code: Mapped[str] = mapped_column(default=lambda: nanoid.generate())

class Coupon(Base):
    __tablename__ = "Coupon"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: nanoid.generate(size=10))
    code: Mapped[str] = mapped_column(default=lambda: nanoid.generate(size=16))
`,
    )
  })

  it('keeps a field named after the package: the lambda reads the module when it is called', () => {
    const models = [
      makeModel('Tag', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'cuid',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'cuid', args: [1] },
        }),
        makeField({
          name: 'cuid2',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'cuid', args: [2] },
        }),
        makeField({
          name: 'nanoid',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'nanoid', args: [] },
        }),
        makeField({
          name: 'code',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'nanoid', args: [8] },
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
import cuid  # type: ignore[import-untyped, unused-ignore]
import cuid2
import nanoid


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Tag(Base):
    __tablename__ = "Tag"

    id: Mapped[str] = mapped_column(primary_key=True)
    cuid: Mapped[str] = mapped_column(default=lambda: cuid.cuid())
    cuid2: Mapped[str] = mapped_column(default=lambda: cuid2.create_id())
    nanoid: Mapped[str] = mapped_column(default=lambda: nanoid.generate())
    code: Mapped[str] = mapped_column(default=lambda: nanoid.generate(size=8))
`,
    )
  })

  it('imports only the packages the defaults use', () => {
    const models = [
      makeModel('Coupon', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'cuid', args: [2] },
        }),
        makeField({
          name: 'code',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'nanoid', args: [12] },
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(
      `from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
import cuid2
import nanoid


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Coupon(Base):
    __tablename__ = "Coupon"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: cuid2.create_id())
    code: Mapped[str] = mapped_column(default=lambda: nanoid.generate(size=12))
`,
    )
  })
})

describe('named implicit many-to-many', () => {
  it('names the association table after the Prisma relation name', () => {
    const models = [
      makeModel('Post', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'tags',
          type: 'Tag',
          kind: 'object',
          isList: true,
          relationName: 'PostTags',
        }),
      ]),
      makeModel('Tag', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostTags',
        }),
      ]),
    ]

    expect(generateSingleFile(models))
      .toBe(`from sqlalchemy import Column, ForeignKey, Index, MetaData, PrimaryKeyConstraint, Table, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}

post_tags = Table(
    "_PostTags",
    Base.metadata,
    Column("A", Text, ForeignKey("Post.id", ondelete="CASCADE", onupdate="CASCADE", name="_PostTags_A_fkey"), nullable=False),
    Column("B", Text, ForeignKey("Tag.id", ondelete="CASCADE", onupdate="CASCADE", name="_PostTags_B_fkey"), nullable=False),
    PrimaryKeyConstraint("A", "B", name="_PostTags_AB_pkey"),
    Index("_PostTags_B_index", "B"),
)


class Post(Base):
    __tablename__ = "Post"

    id: Mapped[str] = mapped_column(primary_key=True)

    tags: Mapped[list["Tag"]] = relationship(secondary=post_tags, back_populates="posts")

class Tag(Base):
    __tablename__ = "Tag"

    id: Mapped[str] = mapped_column(primary_key=True)

    posts: Mapped[list["Post"]] = relationship(secondary=post_tags, back_populates="tags")
`)
  })
})

describe('timestamptz native type', () => {
  it('emits the UTC timestamptz type for @db.Timestamptz', () => {
    const models = [
      makeModel('Sensor', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'seenAt',
          type: 'DateTime',
          isRequired: false,
          nativeType: ['Timestamptz', ['6']],
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(`from sqlalchemy import Dialect, MetaData, TypeDecorator
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


${UTC_DATE_TIME_TZ}class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Sensor(Base):
    __tablename__ = "Sensor"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    seen_at: Mapped[Optional[datetime]] = mapped_column("seenAt", UtcDateTimeTz(precision=6))
`)
  })
})

/**
 * Prisma type, the attribute as written, its DMMF nativeType, everything the file carries above
 * the column (the imports each type pulls in) and the mapped attribute line itself.
 */
const NATIVE_TYPES: readonly (readonly [
  string,
  string,
  readonly [string, readonly string[]],
  string,
  string,
])[] = [
  [
    'String',
    '@db.VarChar(255)',
    ['VarChar', ['255']],
    'from sqlalchemy import MetaData, String\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(String(255))\n',
  ],
  [
    'String',
    '@db.VarChar',
    ['VarChar', []],
    'from sqlalchemy import MetaData, String\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(String)\n',
  ],
  [
    'String',
    '@db.Char(10)',
    ['Char', ['10']],
    'from sqlalchemy import CHAR, MetaData\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(CHAR(10))\n',
  ],
  [
    'String',
    '@db.Char',
    ['Char', []],
    'from sqlalchemy import CHAR, MetaData\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(CHAR)\n',
  ],
  [
    'String',
    '@db.Text',
    ['Text', []],
    'from sqlalchemy import MetaData, Text\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n    type_annotation_map = {str: Text}\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str]\n',
  ],
  [
    'String',
    '@db.MediumText',
    ['MediumText', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import MEDIUMTEXT\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(MEDIUMTEXT)\n',
  ],
  [
    'String',
    '@db.LongText',
    ['LongText', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import LONGTEXT\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(LONGTEXT)\n',
  ],
  [
    'String',
    '@db.TinyText',
    ['TinyText', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import TINYTEXT\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(TINYTEXT)\n',
  ],
  [
    'Int',
    '@db.SmallInt',
    ['SmallInt', []],
    'from sqlalchemy import MetaData, SmallInteger\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[int] = mapped_column(SmallInteger)\n',
  ],
  [
    'Int',
    '@db.TinyInt',
    ['TinyInt', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import TINYINT\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[int] = mapped_column(TINYINT)\n',
  ],
  [
    'Int',
    '@db.MediumInt',
    ['MediumInt', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import MEDIUMINT\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[int] = mapped_column(MEDIUMINT)\n',
  ],
  [
    'Float',
    '@db.DoublePrecision',
    ['DoublePrecision', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[float]\n',
  ],
  [
    'Float',
    '@db.Double',
    ['Double', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[float]\n',
  ],
  [
    'Float',
    '@db.Real',
    ['Real', []],
    'from sqlalchemy import MetaData, REAL\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[float] = mapped_column(REAL)\n',
  ],
  [
    'Decimal',
    '@db.Decimal(10, 2)',
    ['Decimal', ['10', '2']],
    'from sqlalchemy import MetaData, Numeric\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom decimal import Decimal as DecimalType\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[DecimalType] = mapped_column(Numeric(precision=10, scale=2))\n',
  ],
  [
    'Decimal',
    '@db.Decimal',
    ['Decimal', []],
    'from sqlalchemy import MetaData, Numeric\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom decimal import Decimal as DecimalType\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[DecimalType] = mapped_column(Numeric)\n',
  ],
  [
    'Decimal',
    '@db.Money(10, 2)',
    ['Money', ['10', '2']],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import MONEY\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom decimal import Decimal as DecimalType\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[DecimalType] = mapped_column(MONEY)\n',
  ],
  [
    'String',
    '@db.Uuid',
    ['Uuid', []],
    'from sqlalchemy import MetaData, Uuid\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nimport uuid as uuid_mod\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[uuid_mod.UUID] = mapped_column(Uuid)\n',
  ],
  [
    'DateTime',
    '@db.Timestamp',
    ['Timestamp', []],
    `from sqlalchemy import Dialect, MetaData, TypeDecorator\nfrom sqlalchemy.dialects.postgresql import TIMESTAMP\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom typing import Optional\nfrom datetime import datetime, timezone\n\n\n${UTC_DATE_TIME}${UTC_BASE}\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n`,
    'Mapped[datetime] = mapped_column(UtcDateTime())\n',
  ],
  [
    'DateTime',
    '@db.Timestamptz',
    ['Timestamptz', []],
    `from sqlalchemy import Dialect, MetaData, TypeDecorator\nfrom sqlalchemy.dialects.postgresql import TIMESTAMP\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom typing import Optional\nfrom datetime import datetime, timezone\n\n\n${UTC_DATE_TIME_TZ}class Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n`,
    'Mapped[datetime] = mapped_column(UtcDateTimeTz())\n',
  ],
  [
    'DateTime',
    '@db.Date',
    ['Date', []],
    'from sqlalchemy import Date, MetaData\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom datetime import date\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[date] = mapped_column(Date)\n',
  ],
  [
    'DateTime',
    '@db.Time',
    ['Time', []],
    'from sqlalchemy import MetaData, Time\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom datetime import time as time_type\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[time_type] = mapped_column(Time)\n',
  ],
  [
    'DateTime',
    '@db.Timetz',
    ['Timetz', []],
    'from sqlalchemy import MetaData, Time\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom datetime import time as time_type\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[time_type] = mapped_column(Time(timezone=True))\n',
  ],
  [
    'DateTime',
    '@db.Time(3)',
    ['Time', ['3']],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import TIME\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom datetime import time as time_type\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[time_type] = mapped_column(TIME(precision=3))\n',
  ],
  [
    'DateTime',
    '@db.Timetz(6)',
    ['Timetz', ['6']],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import TIME\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom datetime import time as time_type\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[time_type] = mapped_column(TIME(precision=6, timezone=True))\n',
  ],
  [
    'Json',
    '@db.JsonB',
    ['JsonB', []],
    'from sqlalchemy import MetaData\nfrom sqlalchemy.dialects.postgresql import JSONB\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom typing import Any\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[dict[str, Any]] = mapped_column(JSONB)\n',
  ],
  [
    'String',
    '@db.Xml',
    ['Xml', []],
    'from sqlalchemy import MetaData, Text\nfrom sqlalchemy.ext.compiler import compiles\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nfrom typing import Any\n\n\nclass Xml(Text):\n    pass\n\n\n@compiles(Xml)\ndef xml_ddl(type_: Xml, compiler: Any, **kw: Any) -> str:\n    return "XML"\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str] = mapped_column(Xml)\n',
  ],
  [
    'String',
    '@db.Nope',
    ['Nope', []],
    'from sqlalchemy import MetaData, Text\nfrom sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\n\nclass Base(DeclarativeBase):\n    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})\n    type_annotation_map = {str: Text}\n\n\nclass Row(Base):\n    __tablename__ = "Row"\n\n',
    'Mapped[str]\n',
  ],
]

// `@db.*` is the only way a Prisma schema pins a column type, and SQLAlchemy spells each one
// differently again - some of them pulling an import of their own. Nothing else covers this
// table, so a dropped case would silently widen the column the DDL creates.
describe('native database types', () => {
  it.each(NATIVE_TYPES)('maps %s `%s`', (type, _attribute, nativeType, header, column) => {
    const models: DMMF.Model[] = [
      {
        name: 'Row',
        dbName: null,
        schema: null,
        primaryKey: null,
        uniqueFields: [],
        uniqueIndexes: [],
        isGenerated: false,
        fields: [
          {
            name: 'id',
            type: 'Int',
            kind: 'scalar',
            isId: true,
            isList: false,
            isRequired: true,
            isUnique: false,
            isReadOnly: false,
            isGenerated: false,
            isUpdatedAt: false,
            hasDefaultValue: false,
          },
          {
            name: 'value',
            type,
            nativeType,
            kind: 'scalar',
            isId: false,
            isList: false,
            isRequired: true,
            isUnique: false,
            isReadOnly: false,
            isGenerated: false,
            isUpdatedAt: false,
            hasDefaultValue: false,
          },
        ],
      },
    ]
    expect(generateSingleFile(models, [], [])).toBe(
      `${header}    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)\n    value: ${column}`,
    )
  })
})

// A column whose name is a Python keyword, or one DeclarativeBase already owns, cannot be the
// attribute name; the real column travels in the first positional argument instead.
describe('pythonAttrName', () => {
  it.each(['class', 'def', 'import', 'from', 'lambda', 'None', 'metadata', 'registry', 'self'])(
    'renames the reserved column %s',
    (name) => {
      expect(pythonAttrName(name)).toBe(`${name}_`)
    },
  )

  it.each(['email', 'createdAt', 'Class', 'metadata_'])('leaves %s alone', (name) => {
    expect(pythonAttrName(name)).toBe(name)
  })
})

// Corners examples/sqlalchemy runs against SQLite: each of these once imported, configured or
// behaved differently from the tables Prisma made.
describe('relations as the database has them', () => {
  const account = (extra: DMMF.Field[]) =>
    makeModel('Account', [makeField({ name: 'id', type: 'Int', isId: true }), ...extra], {
      dbName: 'accounts',
    })

  it('gives a relation named after a Python keyword a trailing underscore, on both sides', () => {
    const models = [
      account([
        makeField({
          name: 'sent',
          type: 'Transfer',
          kind: 'object',
          isList: true,
          relationName: 'Sent',
        }),
        makeField({
          name: 'received',
          type: 'Transfer',
          kind: 'object',
          isList: true,
          relationName: 'Received',
        }),
      ]),
      makeModel('Transfer', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'fromId', type: 'Int' }),
        makeField({
          name: 'from',
          type: 'Account',
          kind: 'object',
          relationName: 'Sent',
          relationFromFields: ['fromId'],
          relationToFields: ['id'],
          relationOnDelete: 'NoAction',
        }),
        makeField({ name: 'toId', type: 'Int' }),
        makeField({
          name: 'to',
          type: 'Account',
          kind: 'object',
          relationName: 'Received',
          relationFromFields: ['toId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    sent: Mapped[list["Transfer"]] = relationship(foreign_keys="Transfer.from_id", passive_deletes="all", back_populates="from_")
    received: Mapped[list["Transfer"]] = relationship(foreign_keys="Transfer.to_id", cascade="all, delete", passive_deletes=True, back_populates="to")

class Transfer(Base):
    __tablename__ = "Transfer"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    from_id: Mapped[int] = mapped_column("fromId", ForeignKey("accounts.id", ondelete="NO ACTION", onupdate="CASCADE", name="Transfer_fromId_fkey"))
    to_id: Mapped[int] = mapped_column("toId", ForeignKey("accounts.id", ondelete="CASCADE", onupdate="CASCADE", name="Transfer_toId_fkey"))

    from_: Mapped["Account"] = relationship(foreign_keys="Transfer.from_id", back_populates="sent")
    to: Mapped["Account"] = relationship(foreign_keys="Transfer.to_id", back_populates="received")
`)
  })

  it('writes the actions Prisma Migrate implies when the schema names none', () => {
    const models = [
      account([
        makeField({
          name: 'orders',
          type: 'Order',
          kind: 'object',
          isList: true,
          relationName: 'Buyer',
        }),
        makeField({
          name: 'notes',
          type: 'Order',
          kind: 'object',
          isList: true,
          relationName: 'Reviewer',
        }),
      ]),
      makeModel('Order', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'buyerId', type: 'Int' }),
        makeField({
          name: 'buyer',
          type: 'Account',
          kind: 'object',
          relationName: 'Buyer',
          relationFromFields: ['buyerId'],
          relationToFields: ['id'],
        }),
        makeField({ name: 'reviewerId', type: 'Int', isRequired: false }),
        makeField({
          name: 'reviewer',
          type: 'Account',
          kind: 'object',
          isRequired: false,
          relationName: 'Reviewer',
          relationFromFields: ['reviewerId'],
          relationToFields: ['id'],
        }),
      ]),
    ]

    const code = generateSingleFile(models)
    // Required: RESTRICT, which the session leaves to the database instead of nulling the key.
    // Optional: SET NULL, which is what the session does on its own.
    expect(code).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from typing import Optional


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    orders: Mapped[list["Order"]] = relationship(foreign_keys="Order.buyer_id", passive_deletes="all", back_populates="buyer")
    notes: Mapped[list["Order"]] = relationship(foreign_keys="Order.reviewer_id", back_populates="reviewer")

class Order(Base):
    __tablename__ = "Order"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    buyer_id: Mapped[int] = mapped_column("buyerId", ForeignKey("accounts.id", ondelete="RESTRICT", onupdate="CASCADE", name="Order_buyerId_fkey"))
    reviewer_id: Mapped[Optional[int]] = mapped_column("reviewerId", ForeignKey("accounts.id", ondelete="SET NULL", onupdate="CASCADE", name="Order_reviewerId_fkey"))

    buyer: Mapped["Account"] = relationship(foreign_keys="Order.buyer_id", back_populates="orders")
    reviewer: Mapped[Optional["Account"]] = relationship(foreign_keys="Order.reviewer_id", back_populates="notes")
`)
  })

  it('cascades a 1-1 delete in the session and leaves the rest to the database', () => {
    const models = [
      account([
        makeField({
          name: 'profile',
          type: 'Profile',
          kind: 'object',
          isRequired: false,
          relationName: 'P',
        }),
      ]),
      makeModel('Profile', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'accountId', type: 'Int', isUnique: true }),
        makeField({
          name: 'account',
          type: 'Account',
          kind: 'object',
          relationName: 'P',
          relationFromFields: ['accountId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    profile: Mapped[Optional["Profile"]] = relationship(cascade="all, delete", passive_deletes=True, back_populates="account")

class Profile(Base):
    __tablename__ = "Profile"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    account_id: Mapped[int] = mapped_column("accountId", ForeignKey("accounts.id", ondelete="CASCADE", onupdate="CASCADE", name="Profile_accountId_fkey"))

    account: Mapped["Account"] = relationship(back_populates="profile")
`)
  })

  // Prisma Client writes `ann.following.connect(bob)` as A = bob, B = ann: the field whose name
  // sorts first lists the B of the rows whose A is the row.
  it('tells a self many-to-many which join column holds the row', () => {
    const models = [
      account([
        makeField({
          name: 'following',
          type: 'Account',
          kind: 'object',
          isList: true,
          relationName: 'Follows',
        }),
        makeField({
          name: 'followers',
          type: 'Account',
          kind: 'object',
          isList: true,
          relationName: 'Follows',
        }),
      ]),
    ]

    expect(generateSingleFile(models))
      .toBe(`from sqlalchemy import Column, ForeignKey, Index, Integer, MetaData, PrimaryKeyConstraint, Table
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})

follows = Table(
    "_Follows",
    Base.metadata,
    Column("A", Integer, ForeignKey("accounts.id", ondelete="CASCADE", onupdate="CASCADE", name="_Follows_A_fkey"), nullable=False),
    Column("B", Integer, ForeignKey("accounts.id", ondelete="CASCADE", onupdate="CASCADE", name="_Follows_B_fkey"), nullable=False),
    PrimaryKeyConstraint("A", "B", name="_Follows_AB_pkey"),
    Index("_Follows_B_index", "B"),
)


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    following: Mapped[list["Account"]] = relationship(secondary=follows, primaryjoin=lambda: Account.id == follows.c.B, secondaryjoin=lambda: Account.id == follows.c.A, back_populates="followers")
    followers: Mapped[list["Account"]] = relationship(secondary=follows, primaryjoin=lambda: Account.id == follows.c.A, secondaryjoin=lambda: Account.id == follows.c.B, back_populates="following")
`)
  })

  it('stores the None of an optional Json as NULL, and of a required one as JSON null', () => {
    const models = [
      makeModel('Row', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'data', type: 'Json' }),
        makeField({ name: 'extra', type: 'Json', isRequired: false }),
      ]),
    ]

    const code = generateSingleFile(models)
    expect(code).toBe(`from sqlalchemy import MetaData
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any, Optional


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Row(Base):
    __tablename__ = "Row"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB)
    extra: Mapped[Optional[dict[str, Any]]] = mapped_column(JSONB(none_as_null=True))
`)
  })
})

// Prisma Client reads and writes a DateTime as a UTC instant, whatever the process's or the
// session's time zone: the module makes every DateTime an aware UTC datetime, on each provider's
// own storage of it.
describe('DateTime per provider', () => {
  const now = { hasDefaultValue: true, default: { name: 'now', args: [] } }

  it('keeps SQLite DateTime as the UTC text Prisma writes', () => {
    const models = [
      makeModel('Row', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'at', type: 'DateTime', ...now }),
        makeField({ name: 'seen', type: 'DateTime', isRequired: false, isUpdatedAt: true }),
      ]),
    ]

    expect(generateSingleFile(models, [], [], 'sqlite'))
      .toBe(`from sqlalchemy import Dialect, String, TypeDecorator, text
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any, Optional
from datetime import datetime, timezone


class UtcDateTime(TypeDecorator[datetime]):
    impl = String
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[str]:
        if value is None:
            return None
        aware = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return aware.astimezone(timezone.utc).isoformat(timespec="milliseconds")

    def process_result_value(self, value: Optional[str], dialect: Dialect) -> Optional[datetime]:
        if value is None:
            return None
        read = datetime.fromisoformat(value)
        return read.replace(tzinfo=timezone.utc) if read.tzinfo is None else read.astimezone(timezone.utc)


@compiles(UtcDateTime)
def utc_date_time_ddl(type_: UtcDateTime, compiler: Any, **kw: Any) -> str:
    return "DATETIME"


${UTC_NOW}class Base(DeclarativeBase):
    type_annotation_map = {datetime: UtcDateTime}


class Row(Base):
    __tablename__ = "Row"

    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(default=utc_now, server_default=text("CURRENT_TIMESTAMP"))
    seen: Mapped[Optional[datetime]] = mapped_column(default=utc_now, onupdate=utc_now)

    __table_args__ = (
        {"sqlite_autoincrement": True},
    )
`)
  })

  it('makes a MySQL Float a DOUBLE, as Prisma does, and keeps a @db.Float a FLOAT', () => {
    const models = [
      makeModel('t', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'amount', type: 'Float' }),
        makeField({ name: 'ratio', type: 'Float', nativeType: ['Float', []] }),
      ]),
    ]

    expect(generateSingleFile(models, [], [], 'mysql')).toBe(`from sqlalchemy import Double, Float
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    type_annotation_map = {float: Double}


class T(Base):
    __tablename__ = "t"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    amount: Mapped[float]
    ratio: Mapped[float] = mapped_column(Float)

    __table_args__ = (
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  it('gives MySQL DATETIME its precision and undoes the session zone on a TIMESTAMP', () => {
    const models = [
      makeModel('Row', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'at', type: 'DateTime', ...now }),
        makeField({ name: 'ts', type: 'DateTime', nativeType: ['Timestamp', ['3']], ...now }),
        makeField({ name: 'ts0', type: 'DateTime', nativeType: ['Timestamp', []], ...now }),
        makeField({ name: 'dt6', type: 'DateTime', nativeType: ['DateTime', ['6']] }),
      ]),
    ]

    expect(generateSingleFile(models, [], [], 'mysql'))
      .toBe(`from sqlalchemy import BindParameter, ColumnElement, DateTime, Dialect, TypeDecorator, func, text
from sqlalchemy.dialects.mysql import DATETIME, TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


class UtcDateTime(TypeDecorator[datetime]):
    impl: type[DateTime] = DATETIME
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        if value is None or value.tzinfo is None:
            return value
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        return None if value is None else value.replace(tzinfo=timezone.utc)


class UtcTimestamp(UtcDateTime):
    impl = TIMESTAMP
    cache_ok = True

    def bind_expression(self, value: BindParameter[datetime]) -> ColumnElement[datetime]:
        return func.convert_tz(value, "+00:00", text("@@session.time_zone"), type_=self)

    def column_expression(self, column: ColumnElement[datetime]) -> ColumnElement[datetime]:
        return func.convert_tz(column, text("@@session.time_zone"), "+00:00", type_=self)


${UTC_NOW}class Base(DeclarativeBase):
    type_annotation_map = {datetime: UtcDateTime(fsp=3)}


class Row(Base):
    __tablename__ = "Row"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    at: Mapped[datetime] = mapped_column(default=utc_now, server_default=text("CURRENT_TIMESTAMP(3)"))
    ts: Mapped[datetime] = mapped_column(UtcTimestamp(fsp=3), default=utc_now, server_default=text("CURRENT_TIMESTAMP(3)"))
    ts0: Mapped[datetime] = mapped_column(UtcTimestamp(), default=utc_now, server_default=text("CURRENT_TIMESTAMP"))
    dt6: Mapped[datetime] = mapped_column(UtcDateTime(fsp=6))

    __table_args__ = (
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  // No column is read through UtcDateTime, so the module leaves it out; a TIME keeps its precision
  // as Prisma Migrate writes it, TIME(0) where none is given.
  it('gives a MySQL TIME its precision and leaves out UtcDateTime where no column uses it', () => {
    const models = [
      makeModel('Shift', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []] }),
        makeField({ name: 'starts', type: 'DateTime', nativeType: ['Time', ['3']] }),
        makeField({ name: 'ends', type: 'DateTime', isRequired: false, nativeType: ['Time', []] }),
      ]),
    ]

    expect(generateSingleFile(models, [], [], 'mysql')).toBe(`from sqlalchemy import Date, Time
from sqlalchemy.dialects.mysql import TIME
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import date, time as time_type


class Base(DeclarativeBase):
    pass


class Shift(Base):
    __tablename__ = "Shift"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    day: Mapped[date] = mapped_column(Date)
    starts: Mapped[time_type] = mapped_column(TIME(fsp=3))
    ends: Mapped[Optional[time_type]] = mapped_column(Time)

    __table_args__ = (
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  it('reads lists, dates and times, and their defaults, in UTC on PostgreSQL', () => {
    const models = [
      makeModel('Row', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'stamps', type: 'DateTime', isList: true }),
        makeField({ name: 'days', type: 'DateTime', isList: true, nativeType: ['Date', []] }),
        makeField({
          name: 'd',
          type: 'DateTime',
          nativeType: ['Date', []],
          hasDefaultValue: true,
          default: '2024-01-15T00:00:00.000Z',
        }),
        makeField({
          name: 't',
          type: 'DateTime',
          nativeType: ['Time', ['3']],
          hasDefaultValue: true,
          default: '1970-01-01T10:30:00.000Z',
        }),
        makeField({ name: 'dn', type: 'DateTime', nativeType: ['Date', []], ...now }),
        makeField({
          name: 'tz',
          type: 'DateTime',
          nativeType: ['Timetz', ['3']],
          isUpdatedAt: true,
        }),
      ]),
    ]

    expect(generateSingleFile(models, [], [], 'postgresql'))
      .toBe(`from sqlalchemy import ARRAY, Date, Dialect, MetaData, TypeDecorator, text
from sqlalchemy.dialects.postgresql import TIME, TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, date, time as time_type, timezone


${UTC_DATE_TIME}${UTC_NOW}${UTC_BASE}

class Row(Base):
    __tablename__ = "Row"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    stamps: Mapped[list[datetime]] = mapped_column(ARRAY(UtcDateTime(precision=3)), nullable=True)
    days: Mapped[list[date]] = mapped_column(ARRAY(Date), nullable=True)
    d: Mapped[date] = mapped_column(Date, default=date.fromisoformat("2024-01-15"), server_default=text("'2024-01-15'"))
    t: Mapped[time_type] = mapped_column(TIME(precision=3), default=time_type.fromisoformat("10:30:00.000"), server_default=text("'10:30:00'"))
    dn: Mapped[date] = mapped_column(Date, default=lambda: utc_now().date(), server_default=text("CURRENT_TIMESTAMP"))
    tz: Mapped[time_type] = mapped_column(TIME(precision=3, timezone=True), default=lambda: utc_now().timetz(), onupdate=lambda: utc_now().timetz())
`)
  })
})

describe('schemas from the wild', () => {
  it('maps a model with no key by its first unique, and keeps the relations to it', () => {
    const models = [
      makeModel('User', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'sessions',
          type: 'Session',
          kind: 'object',
          isList: true,
          relationName: 'SessionToUser',
        }),
      ]),
      makeModel('Session', [
        makeField({ name: 'sessionToken', type: 'String', isUnique: true }),
        makeField({ name: 'userId', type: 'String' }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'SessionToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'Session',
        type: 'unique',
        isDefinedOnField: true,
        fields: [{ name: 'sessionToken' }],
      },
    ]

    expect(generateSingleFile(models, [], indexes))
      .toBe(`from sqlalchemy import ForeignKey, Index, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    __tablename__ = "User"

    id: Mapped[str] = mapped_column(primary_key=True)

    sessions: Mapped[list["Session"]] = relationship(cascade="all, delete", passive_deletes=True, back_populates="user")

class Session(Base):
    __tablename__ = "Session"

    session_token: Mapped[str] = mapped_column("sessionToken")
    user_id: Mapped[str] = mapped_column("userId", ForeignKey("User.id", ondelete="CASCADE", onupdate="CASCADE", name="Session_userId_fkey"))

    __table_args__ = (
        Index("Session_sessionToken_key", "sessionToken", unique=True),
    )

    __mapper_args__ = {"primary_key": [session_token]}

    user: Mapped["User"] = relationship(back_populates="sessions")
`)
  })

  it('maps a model with no key and no single unique by its first compound unique', () => {
    const models = [
      makeModel(
        'VerificationToken',
        [
          makeField({ name: 'identifier', type: 'String' }),
          makeField({ name: 'token', type: 'String' }),
        ],
        { uniqueFields: [['identifier', 'token']] },
      ),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'VerificationToken',
        type: 'unique',
        isDefinedOnField: false,
        fields: [{ name: 'identifier' }, { name: 'token' }],
      },
    ]

    expect(generateSingleFile(models, [], indexes))
      .toBe(`from sqlalchemy import Index, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class VerificationToken(Base):
    __tablename__ = "VerificationToken"

    identifier: Mapped[str] = mapped_column()
    token: Mapped[str] = mapped_column()

    __table_args__ = (
        Index("VerificationToken_identifier_token_key", "identifier", "token", unique=True),
    )

    __mapper_args__ = {"primary_key": [identifier, token]}
`)
  })

  it('leaves out an index or a unique that lists an @ignore field', () => {
    // Prisma leaves the @ignore field out of the model's fields, and keeps it in the indexes.
    const models = [
      makeModel(
        'RoleAssignment',
        [
          makeField({ name: 'id', type: 'String', isId: true }),
          makeField({ name: 'systemRole', type: 'String', dbName: 'system_role' }),
        ],
        { dbName: 'role_assignments' },
      ),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'RoleAssignment',
        type: 'unique',
        isDefinedOnField: false,
        dbName: 'role_assignments_user_org_role_key',
        fields: [{ name: 'deprecatedOwnerOrgId' }, { name: 'systemRole' }],
      },
      {
        model: 'RoleAssignment',
        type: 'normal',
        isDefinedOnField: false,
        dbName: 'role_assignments_owner_org_id_idx',
        fields: [{ name: 'deprecatedOwnerOrgId' }],
      },
      {
        model: 'RoleAssignment',
        type: 'normal',
        isDefinedOnField: false,
        fields: [{ name: 'systemRole' }],
      },
    ]

    expect(generateSingleFile(models, [], indexes))
      .toBe(`from sqlalchemy import Index, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class RoleAssignment(Base):
    __tablename__ = "role_assignments"

    id: Mapped[str] = mapped_column(primary_key=True)
    system_role: Mapped[str]

    __table_args__ = (
        Index("role_assignments_system_role_idx", "system_role"),
    )
`)
  })

  it('names the foreign keys where two tables reference each other', () => {
    const models = [
      makeModel(
        'User',
        [
          makeField({ name: 'id', type: 'Int', isId: true }),
          makeField({ name: 'movedToProfileId', type: 'Int', isRequired: false }),
          makeField({
            name: 'movedToProfile',
            type: 'Profile',
            kind: 'object',
            isRequired: false,
            relationName: 'moved_to_profile',
            relationFromFields: ['movedToProfileId'],
            relationToFields: ['id'],
            relationOnDelete: 'SetNull',
          }),
          makeField({
            name: 'profiles',
            type: 'Profile',
            kind: 'object',
            isList: true,
            relationName: 'ProfileToUser',
          }),
        ],
        { dbName: 'users' },
      ),
      makeModel('Profile', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'userId', type: 'Int' }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'ProfileToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
        makeField({
          name: 'movedFromUser',
          type: 'User',
          kind: 'object',
          isRequired: false,
          relationName: 'moved_to_profile',
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from typing import Optional


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    moved_to_profile_id: Mapped[Optional[int]] = mapped_column("movedToProfileId", ForeignKey("Profile.id", ondelete="SET NULL", onupdate="CASCADE", name="users_movedToProfileId_fkey"))

    moved_to_profile: Mapped[Optional["Profile"]] = relationship(foreign_keys="User.moved_to_profile_id", back_populates="moved_from_user")
    profiles: Mapped[list["Profile"]] = relationship(foreign_keys="Profile.user_id", cascade="all, delete", passive_deletes=True, back_populates="user")

class Profile(Base):
    __tablename__ = "Profile"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    user_id: Mapped[int] = mapped_column("userId", ForeignKey("users.id", ondelete="CASCADE", onupdate="CASCADE", name="Profile_userId_fkey"))

    user: Mapped["User"] = relationship(foreign_keys="Profile.user_id", back_populates="profiles")
    moved_from_user: Mapped[Optional["User"]] = relationship(foreign_keys="User.moved_to_profile_id", back_populates="moved_to_profile")
`)
  })

  it('numbers a field whose snake_case name another field already has', () => {
    const models = [
      makeModel('Account', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'createdAt', type: 'Int' }),
        makeField({ name: 'created_at', type: 'Int', isRequired: false }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(`from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[str] = mapped_column(primary_key=True)
    created_at1: Mapped[int] = mapped_column("createdAt")
    created_at: Mapped[Optional[int]]
`)
  })

  it('gives a field named after a name of the module a trailing underscore', () => {
    const models = [
      makeModel('Record', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'text', type: 'String' }),
        makeField({
          name: 'capturedAt',
          type: 'DateTime',
          isRequired: false,
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
      ]),
    ]

    expect(generateSingleFile(models))
      .toBe(`from sqlalchemy import Dialect, MetaData, Text, TypeDecorator, text
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


class UtcDateTime(TypeDecorator[datetime]):
    impl = TIMESTAMP
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        if value is None or value.tzinfo is None:
            return value
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        return None if value is None else value.replace(tzinfo=timezone.utc)


def utc_now() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {datetime: UtcDateTime(precision=3), str: Text}


class Record(Base):
    __tablename__ = "Record"

    id: Mapped[str] = mapped_column(primary_key=True)
    text_: Mapped[str] = mapped_column("text")
    captured_at: Mapped[Optional[datetime]] = mapped_column("capturedAt", default=utc_now, server_default=text("CURRENT_TIMESTAMP"))
`)
  })

  it('renames a model named after a class of the module, keeping its table', () => {
    const models = [
      makeModel('Base', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'tables',
          type: 'Table',
          kind: 'object',
          isList: true,
          relationName: 'BaseToTable',
        }),
      ]),
      makeModel('Table', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'baseId', type: 'String' }),
        makeField({
          name: 'base',
          type: 'Base',
          kind: 'object',
          relationName: 'BaseToTable',
          relationFromFields: ['baseId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]

    expect(generateSingleFile(models)).toBe(`from sqlalchemy import ForeignKey, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Base_(Base):
    __tablename__ = "Base"

    id: Mapped[str] = mapped_column(primary_key=True)

    tables: Mapped[list["Table_"]] = relationship(cascade="all, delete", passive_deletes=True, back_populates="base")

class Table_(Base):
    __tablename__ = "Table"

    id: Mapped[str] = mapped_column(primary_key=True)
    base_id: Mapped[str] = mapped_column("baseId", ForeignKey("Base.id", ondelete="CASCADE", onupdate="CASCADE", name="Table_baseId_fkey"))

    base: Mapped["Base_"] = relationship(back_populates="tables")
`)
  })
})

describe('relationships that share a foreign-key column', () => {
  // OpenLIT's DatabaseConfig: `project_id` is the key of `project` and the first column of the
  // composite key of `environmentRef`, so two relationships copy it. Each names the others with
  // overlaps=, or configure_mappers() warns.
  it('names the relationships it overlaps on either side', () => {
    const result = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          `datasource db {
  provider = "postgresql"
}
model Project {
  id              String               @id
  environments    ProjectEnvironment[]
  databaseConfigs DatabaseConfig[]
}
model ProjectEnvironment {
  projectId       String
  name            String
  project         Project          @relation(fields: [projectId], references: [id])
  databaseConfigs DatabaseConfig[] @relation("ProjectEnvironmentDatabaseConfigs")
  @@id([projectId, name])
}
model DatabaseConfig {
  id             String              @id
  projectId      String?             @map("project_id")
  project        Project?            @relation(fields: [projectId], references: [id], onDelete: Cascade)
  environment    String              @default("production")
  environmentRef ProjectEnvironment? @relation("ProjectEnvironmentDatabaseConfigs", fields: [projectId, environment], references: [projectId, name], onDelete: Restrict)
}
`,
        ],
      ],
    })
    const { models, enums, indexes } = datamodelOf(result)
    const lines = generateSingleFile(models, enums, indexes)
      .split('\n')
      .filter((line) => line.includes('relationship('))
    expect(lines).toStrictEqual([
      '    environments: Mapped[list["ProjectEnvironment"]] = relationship(passive_deletes="all", back_populates="project")',
      '    database_configs: Mapped[list["DatabaseConfig"]] = relationship(cascade="all, delete", passive_deletes=True, overlaps="database_configs,environment_ref", back_populates="project")',
      '    project: Mapped["Project"] = relationship(back_populates="environments")',
      '    database_configs: Mapped[list["DatabaseConfig"]] = relationship(passive_deletes="all", overlaps="database_configs,project", back_populates="environment_ref")',
      '    project: Mapped[Optional["Project"]] = relationship(overlaps="database_configs,environment_ref", back_populates="database_configs")',
      '    environment_ref: Mapped[Optional["ProjectEnvironment"]] = relationship(overlaps="database_configs,project", back_populates="database_configs")',
    ])
  })
})

describe('doc comments', () => {
  it('writes the prose of /// comments as class and attribute docstrings', () => {
    const dmmf = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          `datasource db {
  provider = "postgresql"
}
/// A person.
///
/// Says """ and \\ and ends with a quote"
model User {
  /// The key.
  id    Int    @id
  /// @z.string()
  name  String
  /// Their posts.
  posts Post[]
  tone  Tone
}
model Post {
  id       Int  @id
  /// Who wrote it.
  authorId Int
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
    expect(generateSingleFile(models, enums, indexes))
      .toBe(`from sqlalchemy import Enum, ForeignKey, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class User(Base):
    """A person.

    Says \\"\\"" and \\\\ and ends with a quote\\"
    """

    __tablename__ = "User"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    """The key."""
    name: Mapped[str]
    tone: Mapped[str] = mapped_column(Enum("CALM", name="Tone"))

    posts: Mapped[list["Post"]] = relationship(passive_deletes="all", back_populates="author")
    """Their posts."""

class Post(Base):
    __tablename__ = "Post"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    author_id: Mapped[int] = mapped_column("authorId", ForeignKey("User.id", ondelete="RESTRICT", onupdate="CASCADE", name="Post_authorId_fkey"))
    """Who wrote it."""

    author: Mapped["User"] = relationship(back_populates="posts")
`)
  })
})

// A key Prisma creates with a literal DEFAULT: SQLAlchemy holds the identity it inserted, so the
// value has to be in the instance, and a composite key's column keeps its default too.
describe('a primary key with a literal default', () => {
  it('gets default= and server_default= as any column with that default', () => {
    const { models, enums, indexes } = datamodelOf(
      getDMMF({
        datamodel: [
          [
            'schema.prisma',
            `datasource db {
  provider = "postgresql"
}
model SSOConfig {
  id       String @id @default("sso_config")
  settings Json
}
model DailyErrors {
  date        String
  team_id     String @default("")
  status_code String

  @@id([date, team_id, status_code])
}`,
          ],
        ],
      }),
    )
    const code = generateSingleFile(models, enums, indexes, 'postgresql')
    expect(code).toBe(`from sqlalchemy import MetaData, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class SSOConfig(Base):
    __tablename__ = "SSOConfig"

    id: Mapped[str] = mapped_column(primary_key=True, default="sso_config", server_default=text("'sso_config'"))
    settings: Mapped[dict[str, Any]] = mapped_column(JSONB)

class DailyErrors(Base):
    __tablename__ = "DailyErrors"

    date_: Mapped[str] = mapped_column("date", primary_key=True)
    team_id: Mapped[str] = mapped_column(primary_key=True, default="", server_default=text("''"))
    status_code: Mapped[str] = mapped_column(primary_key=True)
`)
  })
})

describe('the text import', () => {
  it('is left out for a dbgenerated() with no SQL, which writes no server_default', () => {
    const { models, enums, indexes } = datamodelOf(
      getDMMF({
        datamodel: [
          [
            'schema.prisma',
            `datasource db {
  provider = "postgresql"
}
model Row {
  id Int @id @default(dbgenerated())
}`,
          ],
        ],
      }),
    )
    const code = generateSingleFile(models, enums, indexes, 'postgresql')
    expect(code).toBe(`from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Row(Base):
    __tablename__ = "Row"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
`)
  })
})

// Two relations over one foreign key column, each with a constraint of its own: both are created
// by Prisma Migrate, and the column held only the first. (#316)
describe('two foreign keys on one column', () => {
  it('writes the second relation over a column as a ForeignKeyConstraint', () => {
    const schema = `datasource db {
  provider = "postgresql"
}
model Account {
  id    Int    @id
  owned Item[] @relation("owner")
  held  Item[] @relation("holder")
}
model Item {
  id      Int     @id
  ref     Int
  owner   Account @relation("owner", fields: [ref], references: [id], map: "item_owner_fk")
  holder  Account @relation("holder", fields: [ref], references: [id], map: "item_holder_fk")
}
`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    const code = generateSingleFile(
      result.models,
      result.enums,
      result.indexes,
      'postgresql',
      new Set(),
      () => undefined,
      relationMaps(prismaBlocks(schema)),
    )
    expect(code).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    owned: Mapped[list["Item"]] = relationship(foreign_keys="Item.ref", passive_deletes="all", overlaps="held,holder", back_populates="owner")
    held: Mapped[list["Item"]] = relationship(foreign_keys="Item.ref", passive_deletes="all", overlaps="owned,owner", back_populates="holder")

class Item(Base):
    __tablename__ = "Item"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    ref: Mapped[int] = mapped_column(ForeignKey("Account.id", ondelete="RESTRICT", onupdate="CASCADE", name="item_owner_fk"))

    __table_args__ = (
        ForeignKeyConstraint(["ref"], ["Account.id"], ondelete="RESTRICT", onupdate="CASCADE", name="item_holder_fk"),
    )

    owner: Mapped["Account"] = relationship(foreign_keys="Item.ref", overlaps="held,holder", back_populates="owned")
    holder: Mapped["Account"] = relationship(foreign_keys="Item.ref", overlaps="owned,owner", back_populates="held")
`)
  })

  it('gives the column the foreign key of the relation to a table, not one to a view', () => {
    const schema = `datasource db {
  provider = "postgresql"
}
generator client {
  provider        = "prisma-client"
  previewFeatures = ["views"]
}
view Summary {
  id    Int    @unique
  items Item[]
}
model Account {
  id    Int    @id
  items Item[]
}
model Item {
  id      Int     @id
  ref     Int
  summary Summary @relation(fields: [ref], references: [id])
  account Account @relation(fields: [ref], references: [id], map: "item_account_fk")
}
`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    const code = generateSingleFile(
      result.models,
      result.enums,
      result.indexes,
      'postgresql',
      new Set(['Summary']),
      () => undefined,
      relationMaps(prismaBlocks(schema)),
    )
    expect(code).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    items: Mapped[list["Item"]] = relationship(passive_deletes="all", overlaps="items,summary", back_populates="account")

class Item(Base):
    __tablename__ = "Item"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    ref: Mapped[int] = mapped_column(ForeignKey("Account.id", ondelete="RESTRICT", onupdate="CASCADE", name="item_account_fk"))

    summary: Mapped["Summary"] = relationship(primaryjoin="foreign(Item.ref) == Summary.id", viewonly=True)
    account: Mapped["Account"] = relationship(overlaps="items,summary", back_populates="items")

class Summary(Base):
    __tablename__ = "Summary"
    # A database view: its own MetaData keeps it out of Base.metadata, so create_all(), drop_all()
    # and Alembic's autogenerate leave it alone. Read it; do not write to it.
    metadata = MetaData()

    id: Mapped[int] = mapped_column()

    __mapper_args__ = {"primary_key": [id]}

    items: Mapped[list["Item"]] = relationship(primaryjoin="foreign(Item.ref) == Summary.id", viewonly=True)
`)
  })
})

// A partial index (the `partialIndexes` preview feature) keeps its condition, which DMMF drops, as
// the dialect's keyword to Index(): a partial unique is no plain unique index.
describe('partial indexes', () => {
  function partialCode(provider: string, models: string) {
    const schema = `datasource db {
  provider = "${provider}"
}
generator client {
  provider        = "prisma-client"
  previewFeatures = ["partialIndexes"]
}
${models}`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    return generateSingleFile(
      result.models,
      result.enums,
      result.indexes,
      provider,
      new Set(),
      partialIndexWhere(prismaBlocks(schema), provider),
    )
  }

  // DMMF leaves isUnique off a @unique with a partial unique beside it, so the key of a model
  // without an @id was lost and SQLAlchemy refused to map the class. (#287)
  it('keys a model without an @id by a @unique that has a partial unique beside it', () => {
    const code = partialCode(
      'postgresql',
      `
model A {
  email String  @unique
  alive Boolean

  @@unique([email], where: raw("alive"), map: "a_email_alive")
}
`,
    )
    expect(code).toBe(`from sqlalchemy import Index, MetaData, Text, literal_column
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class A(Base):
    __tablename__ = "A"

    email: Mapped[str] = mapped_column()
    alive: Mapped[bool]

    __table_args__ = (
        Index("A_email_key", "email", unique=True),
        Index("a_email_alive", "email", unique=True, postgresql_where=literal_column("(alive)")),
    )

    __mapper_args__ = {"primary_key": [email]}
`)
  })

  it('writes a Boolean as 1 or 0 and a name in brackets on SQL Server, which has no boolean literal', () => {
    expect(
      partialCode(
        'sqlserver',
        `model Account {
  id    Int     @id
  alive Boolean
  n     Int

  @@index([n], where: { alive: true })
}
`,
      ),
    ).toBe(`from sqlalchemy import Index, MetaData, literal_column
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    alive: Mapped[bool]
    n: Mapped[int]

    __table_args__ = (
        Index("Account_n_idx", "n", mssql_where=literal_column("([alive] = 1)")),
    )
`)
  })

  it('writes postgresql_where=literal_column(...) on PostgreSQL', () => {
    expect(
      partialCode(
        'postgresql',
        `model Account {
  id     Int     @id
  email  String  @unique(where: raw("note IS NULL"))
  alive  Boolean
  n      Int
  note   String?
  tag    String

  @@unique([n], where: raw("note <> 'a\\"b' AND tag::text <> ':x' AND tag <> ':ab:'"), map: "account_n_key")
  @@index([alive], where: { alive: true })
  @@index([tag], where: { note: "it's", n: { not: 5 } })
  @@index([n])
}`,
      ),
    ).toBe(`from sqlalchemy import Index, MetaData, Text, literal_column
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    email: Mapped[str]
    alive: Mapped[bool]
    n: Mapped[int]
    note: Mapped[Optional[str]]
    tag: Mapped[str]

    __table_args__ = (
        Index("Account_email_key", "email", unique=True, postgresql_where=literal_column("(note IS NULL)")),
        Index("Account_alive_idx", "alive", postgresql_where=literal_column("(\\"alive\\" = true)")),
        Index("Account_tag_idx", "tag", postgresql_where=literal_column("(\\"note\\" = 'it''s' AND \\"n\\" != 5)")),
        Index("Account_n_idx", "n"),
        Index("account_n_key", "n", unique=True, postgresql_where=literal_column("(note <> 'a\\"b' AND tag::text <> ':x' AND tag <> ':ab:')")),
    )
`)
  })

  it('writes sqlite_where=literal_column(...) on SQLite', () => {
    expect(
      partialCode(
        'sqlite',
        `model Account {
  id    Int     @id
  email String
  alive Boolean

  @@unique([email], where: { alive: true })
}`,
      ),
    ).toBe(`from sqlalchemy import Index, Text, literal_column
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    type_annotation_map = {str: Text}


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str]
    alive: Mapped[bool]

    __table_args__ = (
        Index("Account_email_key", "email", unique=True, sqlite_where=literal_column("(\\"alive\\" = true)")),
        {"sqlite_autoincrement": True},
    )
`)
  })
})

// A column MySQL indexes by a prefix (`length:`) keeps it, as Prisma Migrate writes it, `note`(100),
// in a literal_column(): mysql_length would be read by `.name`, which a descending column beside it
// does not have. A TEXT column cannot be indexed without one.
describe('index prefix length', () => {
  it('writes each prefixed column with its prefix on MySQL, ascending or descending', () => {
    const schema = `datasource db {
  provider = "mysql"
}

model LogEntry {
  id    Int    @id
  note  String @db.Text
  title String @db.VarChar(255)
  code  String @unique(length: 50) @db.Text
  short String @db.VarChar(20)
  data  Bytes
  bin   Bytes  @db.VarBinary(20)

  @@index([note(length: 100)])
  @@index([title(length: 20, sort: Desc), note(length: 10)])
  @@index([short(length: 30)])
  @@index([data(length: 200)])
  @@index([bin(length: 30)])
}
`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    expect(generateSingleFile(result.models, result.enums, result.indexes, 'mysql'))
      .toBe(`from sqlalchemy import Index, String, Text, VARBINARY, literal_column
from sqlalchemy.dialects.mysql import LONGBLOB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    type_annotation_map = {bytes: LONGBLOB}


class LogEntry(Base):
    __tablename__ = "LogEntry"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    note: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(String(255))
    code: Mapped[str] = mapped_column(Text)
    short: Mapped[str] = mapped_column(String(20))
    data: Mapped[bytes]
    bin: Mapped[bytes] = mapped_column(VARBINARY(20))

    __table_args__ = (
        Index("LogEntry_code_key", literal_column("\`code\`(50)"), unique=True),
        Index("LogEntry_note_idx", literal_column("\`note\`(100)")),
        Index("LogEntry_title_note_idx", literal_column("\`title\`(20)").desc(), literal_column("\`note\`(10)")),
        Index("LogEntry_short_idx", "short"),
        Index("LogEntry_data_idx", literal_column("\`data\`(200)")),
        Index("LogEntry_bin_idx", "bin"),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })
})

// A column sorted descending (`sort: Desc`) keeps its order: a name alone cannot carry it, so the
// column is written quoted as the dialect quotes it, with .desc(). `sort: Asc` stays a name.
describe('descending index columns', () => {
  function sortCode(provider: string, models: string) {
    const schema = `datasource db {
  provider = "${provider}"
}
${models}`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    return generateSingleFile(result.models, result.enums, result.indexes, provider)
  }

  const LOG_ENTRY = `model LogEntry {
  id        Int      @id
  uuid      String
  action    String
  timestamp DateTime @map("logged_at")
  score     Int      @unique(sort: Desc)
  rank      Int

  @@index([uuid, action, timestamp(sort: Desc)], map: "log_entry_uuid_idx")
  @@unique([action(sort: Asc), rank(sort: Desc)])
  @@index([rank(sort: Asc)])
}`

  it('escapes an index name and a column name for Python, ascending or descending', () => {
    const code = sortCode(
      'postgresql',
      `model Odd {
  id Int    @id
  a  String @map("a\\"b")
  b  String @map("c\\\\d")

  @@index([a, b(sort: Desc)], map: "odd\\"idx")
}`,
    )
    expect(code).toBe(`from sqlalchemy import Index, MetaData, Text, literal_column
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Odd(Base):
    __tablename__ = "Odd"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    a: Mapped[str] = mapped_column("a"b")
    b: Mapped[str] = mapped_column("c\\d")

    __table_args__ = (
        Index("odd\\"idx", "a\\"b", literal_column("\\"c\\\\d\\"").desc()),
    )
`)
  })

  it('writes a descending column in double quotes on PostgreSQL', () => {
    expect(sortCode('postgresql', LOG_ENTRY))
      .toBe(`from sqlalchemy import Dialect, Index, MetaData, Text, TypeDecorator, literal_column
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


${UTC_DATE_TIME}class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {datetime: UtcDateTime(precision=3), str: Text}


class LogEntry(Base):
    __tablename__ = "LogEntry"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    uuid: Mapped[str]
    action: Mapped[str]
    timestamp: Mapped[datetime] = mapped_column("logged_at")
    score: Mapped[int]
    rank: Mapped[int]

    __table_args__ = (
        Index("LogEntry_score_key", literal_column("\\"score\\"").desc(), unique=True),
        Index("log_entry_uuid_idx", "uuid", "action", literal_column("\\"logged_at\\"").desc()),
        Index("LogEntry_rank_idx", "rank"),
        Index("LogEntry_action_rank_key", "action", literal_column("\\"rank\\"").desc(), unique=True),
    )
`)
  })

  it('writes a descending column in backticks on MySQL', () => {
    expect(sortCode('mysql', LOG_ENTRY))
      .toBe(`from sqlalchemy import Dialect, Index, String, TypeDecorator, literal_column
from sqlalchemy.dialects.mysql import DATETIME
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


class UtcDateTime(TypeDecorator[datetime]):
    impl = DATETIME
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        if value is None or value.tzinfo is None:
            return value
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        return None if value is None else value.replace(tzinfo=timezone.utc)


class Base(DeclarativeBase):
    type_annotation_map = {datetime: UtcDateTime(fsp=3), str: String(191)}


class LogEntry(Base):
    __tablename__ = "LogEntry"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    uuid: Mapped[str]
    action: Mapped[str]
    timestamp: Mapped[datetime] = mapped_column("logged_at")
    score: Mapped[int]
    rank: Mapped[int]

    __table_args__ = (
        Index("LogEntry_score_key", literal_column("\`score\`").desc(), unique=True),
        Index("log_entry_uuid_idx", "uuid", "action", literal_column("\`logged_at\`").desc()),
        Index("LogEntry_rank_idx", "rank"),
        Index("LogEntry_action_rank_key", "action", literal_column("\`rank\`").desc(), unique=True),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  it('writes a descending column in brackets on SQL Server', () => {
    expect(sortCode('sqlserver', LOG_ENTRY))
      .toBe(`from sqlalchemy import Dialect, Index, MetaData, Text, TypeDecorator, literal_column
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Optional
from datetime import datetime, timezone


class UtcDateTime(TypeDecorator[datetime]):
    impl = TIMESTAMP
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        if value is None or value.tzinfo is None:
            return value
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        return None if value is None else value.replace(tzinfo=timezone.utc)


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {datetime: UtcDateTime(precision=3), str: Text}


class LogEntry(Base):
    __tablename__ = "LogEntry"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    uuid: Mapped[str]
    action: Mapped[str]
    timestamp: Mapped[datetime] = mapped_column("logged_at")
    score: Mapped[int]
    rank: Mapped[int]

    __table_args__ = (
        Index("LogEntry_score_key", literal_column("[score]").desc(), unique=True),
        Index("log_entry_uuid_idx", "uuid", "action", literal_column("[logged_at]").desc()),
        Index("LogEntry_rank_idx", "rank"),
        Index("LogEntry_action_rank_key", "action", literal_column("[rank]").desc(), unique=True),
    )
`)
  })

  it('writes a descending column in double quotes on SQLite', () => {
    expect(sortCode('sqlite', LOG_ENTRY))
      .toBe(`from sqlalchemy import Dialect, Index, String, Text, TypeDecorator, literal_column
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any, Optional
from datetime import datetime, timezone


class UtcDateTime(TypeDecorator[datetime]):
    impl = String
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[str]:
        if value is None:
            return None
        aware = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return aware.astimezone(timezone.utc).isoformat(timespec="milliseconds")

    def process_result_value(self, value: Optional[str], dialect: Dialect) -> Optional[datetime]:
        if value is None:
            return None
        read = datetime.fromisoformat(value)
        return read.replace(tzinfo=timezone.utc) if read.tzinfo is None else read.astimezone(timezone.utc)


@compiles(UtcDateTime)
def utc_date_time_ddl(type_: UtcDateTime, compiler: Any, **kw: Any) -> str:
    return "DATETIME"


class Base(DeclarativeBase):
    type_annotation_map = {datetime: UtcDateTime, str: Text}


class LogEntry(Base):
    __tablename__ = "LogEntry"

    id: Mapped[int] = mapped_column(primary_key=True)
    uuid: Mapped[str]
    action: Mapped[str]
    timestamp: Mapped[datetime] = mapped_column("logged_at")
    score: Mapped[int]
    rank: Mapped[int]

    __table_args__ = (
        Index("LogEntry_score_key", literal_column("\\"score\\"").desc(), unique=True),
        Index("log_entry_uuid_idx", "uuid", "action", literal_column("\\"logged_at\\"").desc()),
        Index("LogEntry_rank_idx", "rank"),
        Index("LogEntry_action_rank_key", "action", literal_column("\\"rank\\"").desc(), unique=True),
        {"sqlite_autoincrement": True},
    )
`)
  })
})

describe('composite key column order', () => {
  function keyCode(provider: string, models: string) {
    const schema = `datasource db {
  provider = "${provider}"
}
${models}`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    return generateSingleFile(result.models, result.enums, result.indexes, provider)
  }

  it('spells out a key whose @@id order is not the field order', () => {
    expect(
      keyCode(
        'postgresql',
        `model pairs {
  a Int
  b Int
  c Int
  d Int
  @@id([b, a])
}`,
      ),
    ).toBe(`from sqlalchemy import MetaData, PrimaryKeyConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Pairs(Base):
    __tablename__ = "pairs"

    a: Mapped[int] = mapped_column(primary_key=True)
    b: Mapped[int] = mapped_column(primary_key=True)
    c: Mapped[int]
    d: Mapped[int]

    __table_args__ = (
        PrimaryKeyConstraint("b", "a"),
    )
`)
  })

  it('leaves a key whose @@id order is the field order to its columns', () => {
    const code = keyCode(
      'postgresql',
      `model pairs {
  a Int
  b Int
  c Int
  @@id([a, b])
}`,
    )
    expect(code).toBe(`from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Pairs(Base):
    __tablename__ = "pairs"

    a: Mapped[int] = mapped_column(primary_key=True)
    b: Mapped[int] = mapped_column(primary_key=True)
    c: Mapped[int]
`)
  })

  it('names the database columns, ahead of the indexes and the table options, on MySQL', () => {
    expect(
      keyCode(
        'mysql',
        `model Membership {
  orgId  Int @map("org_id")
  userId Int @map("user_id")
  role   String
  @@id([userId, orgId])
  @@index([role, orgId])
}`,
      ),
    ).toBe(`from sqlalchemy import Index, PrimaryKeyConstraint, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    type_annotation_map = {str: String(191)}


class Membership(Base):
    __tablename__ = "Membership"

    org_id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(primary_key=True)
    role: Mapped[str]

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "org_id"),
        Index("Membership_role_org_id_idx", "role", "org_id"),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  it('keeps the order of a key a composite foreign key references', () => {
    expect(
      keyCode(
        'sqlite',
        `model Version {
  docId  Int
  number Int
  notes  Note[]
  @@id([number, docId])
}
model Note {
  id      Int     @id
  number  Int
  docId   Int
  version Version @relation(fields: [number, docId], references: [number, docId])
}`,
      ),
    ).toBe(`from sqlalchemy import ForeignKey, ForeignKeyConstraint, PrimaryKeyConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Version(Base):
    __tablename__ = "Version"

    doc_id: Mapped[int] = mapped_column("docId", primary_key=True)
    number: Mapped[int] = mapped_column(primary_key=True)

    __table_args__ = (
        PrimaryKeyConstraint("number", "docId"),
    )

    notes: Mapped[list["Note"]] = relationship(passive_deletes="all", back_populates="version")

class Note(Base):
    __tablename__ = "Note"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[int]
    doc_id: Mapped[int] = mapped_column("docId")

    __table_args__ = (
        ForeignKeyConstraint(["number", "docId"], ["Version.number", "Version.docId"], ondelete="RESTRICT", onupdate="CASCADE", name="Note_number_docId_fkey"),
        {"sqlite_autoincrement": True},
    )

    version: Mapped["Version"] = relationship(back_populates="notes")
`)
  })
})

// An index's method (`type:`) and its columns' operator classes (`ops:`) on PostgreSQL are given to
// Index() as postgresql_using and postgresql_ops, which metadata.create_all() writes after USING and
// after each column; without them it would make a B-tree with the default operator classes.
describe('index methods and operator classes', () => {
  function methodCode(provider: string, models: string) {
    const schema = `datasource db {
  provider = "${provider}"
}
generator client {
  provider        = "prisma-client"
  previewFeatures = ["partialIndexes"]
}
${models}`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    return generateSingleFile(
      result.models,
      result.enums,
      result.indexes,
      provider,
      new Set(),
      partialIndexWhere(prismaBlocks(schema), provider),
    )
  }

  const DOC = `model Doc {
  id    Int      @id
  tags  String[]
  data  Json
  title String   @map("doc_title")
  body  String

  @@index([tags], map: "doc_tags_gin", type: Gin)
  @@index([data(ops: JsonbPathOps)], map: "doc_data_gin", type: Gin)
  @@index([title(ops: raw("gin_trgm_ops"))], map: "doc_title_trgm", type: Gin)
  @@index([body], type: Hash)
  @@index([id], type: BTree)
}`

  it('writes the method and the operator classes on PostgreSQL', () => {
    expect(methodCode('postgresql', DOC)).toBe(`from sqlalchemy import ARRAY, Index, MetaData, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Doc(Base):
    __tablename__ = "Doc"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    tags: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=True)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB)
    title: Mapped[str] = mapped_column("doc_title")
    body: Mapped[str]

    __table_args__ = (
        Index("doc_tags_gin", "tags", postgresql_using="gin"),
        Index("doc_data_gin", "data", postgresql_using="gin", postgresql_ops={"data": "jsonb_path_ops"}),
        Index("doc_title_trgm", "doc_title", postgresql_using="gin", postgresql_ops={"doc_title": "gin_trgm_ops"}),
        Index("Doc_body_idx", "body", postgresql_using="hash"),
        Index("Doc_id_idx", "id"),
    )
`)
  })

  it('writes them on CockroachDB, whose dialect in SQLAlchemy is PostgreSQL', () => {
    expect(
      methodCode(
        'cockroachdb',
        `model Doc {
  id   Int  @id
  data Json

  @@index([data], map: "doc_data_gin", type: Gin)
}`,
      ),
    ).toBe(`from sqlalchemy import Index, MetaData
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class Doc(Base):
    __tablename__ = "Doc"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB)

    __table_args__ = (
        Index("doc_data_gin", "data", postgresql_using="gin"),
    )
`)
  })

  it('writes them with a partial condition, a descending column and a unique', () => {
    expect(
      methodCode(
        'postgresql',
        `model Account {
  id    Int      @id
  email String
  name  String
  tags  String[]
  alive Boolean

  @@index([tags(ops: ArrayOps)], where: { alive: true }, map: "account_tags_gin", type: Gin)
  @@index([email, name(ops: raw("text_pattern_ops"), sort: Desc)], map: "account_name_idx")
  @@unique([email], where: { alive: true }, map: "account_email_key")
}`,
      ),
    ).toBe(`from sqlalchemy import ARRAY, Index, MetaData, Text, literal_column
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Account(Base):
    __tablename__ = "Account"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    email: Mapped[str]
    name: Mapped[str]
    tags: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=True)
    alive: Mapped[bool]

    __table_args__ = (
        Index("account_tags_gin", "tags", postgresql_using="gin", postgresql_ops={"tags": "array_ops"}, postgresql_where=literal_column("(\\"alive\\" = true)")),
        Index("account_name_idx", "email", literal_column("\\"name\\" text_pattern_ops").desc()),
        Index("account_email_key", "email", unique=True, postgresql_where=literal_column("(\\"alive\\" = true)")),
    )
`)
  })
})

describe('foreign key names', () => {
  function fkCode(models: string) {
    const schema = `datasource db {
  provider = "postgresql"
}
${models}`
    const result = datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
    return generateSingleFile(
      result.models,
      result.enums,
      result.indexes,
      'postgresql',
      new Set(),
      () => undefined,
      relationMaps(prismaBlocks(schema)),
    )
  }

  it('names a single-column foreign key as its @relation(map:) says', () => {
    expect(
      fkCode(`model auth_group {
  id          Int                      @id
  permissions auth_group_permissions[]
}
model auth_group_permissions {
  id       Int        @id
  group_id Int
  group    auth_group @relation(fields: [group_id], references: [id], map: "auth_group_permissions_group_id_b120cbf9_fk_auth_group_id")
}`),
    ).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class AuthGroup(Base):
    __tablename__ = "auth_group"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    permissions: Mapped[list["AuthGroupPermissions"]] = relationship(passive_deletes="all", back_populates="group")

class AuthGroupPermissions(Base):
    __tablename__ = "auth_group_permissions"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    group_id: Mapped[int] = mapped_column(ForeignKey("auth_group.id", ondelete="RESTRICT", onupdate="CASCADE", name="auth_group_permissions_group_id_b120cbf9_fk_auth_group_id"))

    group: Mapped["AuthGroup"] = relationship(back_populates="permissions")
`)
  })

  // The name is written as a Python string: a quote or a backslash in it is escaped.
  it('escapes a @relation(map:) name for Python', () => {
    expect(
      fkCode(`model a {
  id Int @id
  bs b[]
}
model b {
  id   Int @id
  a_id Int
  a    a   @relation(fields: [a_id], references: [id], map: "fk_\\"q\\\\b'")
}`),
    ).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class A(Base):
    __tablename__ = "a"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    bs: Mapped[list["B"]] = relationship(passive_deletes="all", back_populates="a")

class B(Base):
    __tablename__ = "b"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    a_id: Mapped[int] = mapped_column(ForeignKey("a.id", ondelete="RESTRICT", onupdate="CASCADE", name="fk_\\"q\\\\b'"))

    a: Mapped["A"] = relationship(back_populates="bs")
`)
  })

  it('names a composite foreign key as its @relation(map:) says', () => {
    expect(
      fkCode(`model Org {
  region String
  code   String
  teams  Team[]
  @@id([region, code])
}
model Team {
  id     Int    @id
  region String
  code   String
  org    Org    @relation(fields: [region, code], references: [region, code], map: "team_org_fk")
}`),
    ).toBe(`from sqlalchemy import ForeignKey, ForeignKeyConstraint, MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Org(Base):
    __tablename__ = "Org"

    region: Mapped[str] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(primary_key=True)

    teams: Mapped[list["Team"]] = relationship(passive_deletes="all", back_populates="org")

class Team(Base):
    __tablename__ = "Team"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    region: Mapped[str]
    code: Mapped[str]

    __table_args__ = (
        ForeignKeyConstraint(["region", "code"], ["Org.region", "Org.code"], ondelete="RESTRICT", onupdate="CASCADE", name="team_org_fk"),
    )

    org: Mapped["Org"] = relationship(back_populates="teams")
`)
  })

  it('names a foreign key with no map: as Prisma Migrate does', () => {
    expect(
      fkCode(`model auth_group {
  id          Int                      @id
  permissions auth_group_permissions[]
}
model auth_group_permissions {
  id       Int        @id
  group_id Int
  group    auth_group @relation(fields: [group_id], references: [id])
}`),
    ).toBe(`from sqlalchemy import ForeignKey, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})


class AuthGroup(Base):
    __tablename__ = "auth_group"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)

    permissions: Mapped[list["AuthGroupPermissions"]] = relationship(passive_deletes="all", back_populates="group")

class AuthGroupPermissions(Base):
    __tablename__ = "auth_group_permissions"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    group_id: Mapped[int] = mapped_column(ForeignKey("auth_group.id", ondelete="RESTRICT", onupdate="CASCADE", name="auth_group_permissions_group_id_fkey"))

    group: Mapped["AuthGroup"] = relationship(back_populates="permissions")
`)
  })
})

// SQLAlchemy's PrimaryKeyConstraint takes plain columns: a MySQL key on a column prefix is the
// module's PrefixedPrimaryKey, whose DDL writes the prefix for MySQL and MariaDB.
describe('a MySQL primary key on a column prefix', () => {
  const prefixed = `model Doc {
  key  String @id(length: 100) @db.Text
  body String
}
model Pair {
  a String @db.Text
  b Int

  @@id([a(length: 50), b])
}`

  it('declares PrefixedPrimaryKey once and keys each model on it', () => {
    const code = generateFor('mysql', prefixed)
    expect(code).toBe(`from sqlalchemy import PrimaryKeyConstraint, String, Text
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any


class PrefixedPrimaryKey(PrimaryKeyConstraint):
    """A primary key MySQL keys on a prefix of a column, as Prisma Migrate writes \`@id(length: N)\`."""


PrefixedPrimaryKey.argument_for("mysql", "length", None)


@compiles(PrefixedPrimaryKey, "mysql", "mariadb")
def _prefixed_primary_key(constraint: PrefixedPrimaryKey, compiler: Any, **kw: Any) -> str:
    lengths = constraint.dialect_options["mysql"]["length"] or {}
    columns = ", ".join(
        f"{compiler.preparer.quote(column.name)}({lengths[column.name]})"
        if column.name in lengths
        else compiler.preparer.quote(column.name)
        for column in constraint.columns
    )
    return f"PRIMARY KEY ({columns})"


class Base(DeclarativeBase):
    type_annotation_map = {str: String(191)}


class Doc(Base):
    __tablename__ = "Doc"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    body: Mapped[str]

    __table_args__ = (
        PrefixedPrimaryKey("key", mysql_length={"key": 100}),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )

class Pair(Base):
    __tablename__ = "Pair"

    a: Mapped[str] = mapped_column(Text, primary_key=True)
    b: Mapped[int] = mapped_column(primary_key=True)

    __table_args__ = (
        PrefixedPrimaryKey("a", "b", mysql_length={"a": 50}),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })

  it('leaves a length that covers the column, and every other provider, a plain key', () => {
    const whole = generateFor(
      'mysql',
      'model Whole {\n  code String @id(length: 20) @db.VarChar(20)\n}',
    )
    expect(whole).toBe(`from sqlalchemy import String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Whole(Base):
    __tablename__ = "Whole"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)

    __table_args__ = (
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)

    // The same key, with its length, written for PostgreSQL, which keys no prefix.
    const { models, enums, indexes } = datamodelOf(
      getDMMF({
        datamodel: [['schema.prisma', `datasource db {\n  provider = "mysql"\n}\n${prefixed}`]],
      }),
    )
    expect(generateSingleFile(models, enums, indexes, 'postgresql'))
      .toBe(`from sqlalchemy import MetaData, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={"pk": "%(table_name)s_pkey"})
    type_annotation_map = {str: Text}


class Doc(Base):
    __tablename__ = "Doc"

    key: Mapped[str] = mapped_column(primary_key=True)
    body: Mapped[str]

class Pair(Base):
    __tablename__ = "Pair"

    a: Mapped[str] = mapped_column(primary_key=True)
    b: Mapped[int] = mapped_column(primary_key=True)
`)
  })

  it('renames a model named after the class', () => {
    const code = generateFor(
      'mysql',
      'model PrefixedPrimaryKey {\n  id String @id(length: 50) @db.Text\n}',
    )
    expect(code).toBe(`from sqlalchemy import PrimaryKeyConstraint, Text
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from typing import Any


class PrefixedPrimaryKey(PrimaryKeyConstraint):
    """A primary key MySQL keys on a prefix of a column, as Prisma Migrate writes \`@id(length: N)\`."""


PrefixedPrimaryKey.argument_for("mysql", "length", None)


@compiles(PrefixedPrimaryKey, "mysql", "mariadb")
def _prefixed_primary_key(constraint: PrefixedPrimaryKey, compiler: Any, **kw: Any) -> str:
    lengths = constraint.dialect_options["mysql"]["length"] or {}
    columns = ", ".join(
        f"{compiler.preparer.quote(column.name)}({lengths[column.name]})"
        if column.name in lengths
        else compiler.preparer.quote(column.name)
        for column in constraint.columns
    )
    return f"PRIMARY KEY ({columns})"


class Base(DeclarativeBase):
    pass


class PrefixedPrimaryKey_(Base):
    __tablename__ = "PrefixedPrimaryKey"

    id: Mapped[str] = mapped_column(Text, primary_key=True)

    __table_args__ = (
        PrefixedPrimaryKey("id", mysql_length={"id": 50}),
        {"mysql_charset": "utf8mb4", "mysql_collate": "utf8mb4_unicode_ci", "mariadb_charset": "utf8mb4", "mariadb_collate": "utf8mb4_unicode_ci"},
    )
`)
  })
})

// A column that only a ForeignKeyConstraint in __table_args__ names keeps a bare annotation, which
// binds no name in the class body: the many-to-one side names its columns as strings.
describe('foreign_keys of a many-to-one', () => {
  it('names columns as strings, where a column of two foreign keys binds no name', () => {
    const code = generateFor(
      'postgresql',
      `model groups {
  id             Int      @id @default(autoincrement())
  is_root        Boolean?
  parent_id      Int?
  parent_is_root Boolean?
  single_level   groups?  @relation("single_level", fields: [parent_id, parent_is_root], references: [id, is_root], map: "fk_groups_single_level_subgroup")
  subgroups      groups[] @relation("single_level")
  parent         groups?  @relation("parent", fields: [parent_id], references: [id], map: "fk_rails_parent")
  children       groups[] @relation("parent")

  @@unique([id, is_root])
}`,
    )
    expect(code.split('\n').filter((line) => line.includes('relationship('))).toStrictEqual([
      '    single_level: Mapped[Optional["Groups"]] = relationship(remote_side="[Groups.id, Groups.is_root]", foreign_keys="[Groups.parent_id, Groups.parent_is_root]", overlaps="children,parent", back_populates="subgroups")',
      '    parent: Mapped[Optional["Groups"]] = relationship(remote_side=[id], foreign_keys="Groups.parent_id", overlaps="single_level,subgroups", back_populates="children")',
      '    subgroups: Mapped[list["Groups"]] = relationship(foreign_keys="[Groups.parent_id, Groups.parent_is_root]", overlaps="children,parent", back_populates="single_level")',
      '    children: Mapped[list["Groups"]] = relationship(foreign_keys="Groups.parent_id", overlaps="single_level,subgroups", back_populates="parent")',
    ])
  })
})
