import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { djangoCode } from '../generator/django.js'
import {
  djangoAttrName,
  djangoProblems,
  findNameConflicts,
  prismaTypeToDjangoField,
} from './django.js'

describe('prismaTypeToDjangoField', () => {
  it('maps String to TextField', () => {
    expect(prismaTypeToDjangoField('String')).toBe('TextField')
  })

  it('maps Int to IntegerField', () => {
    expect(prismaTypeToDjangoField('Int')).toBe('IntegerField')
  })

  it('maps BigInt to BigIntegerField', () => {
    expect(prismaTypeToDjangoField('BigInt')).toBe('BigIntegerField')
  })

  it('maps Float to FloatField', () => {
    expect(prismaTypeToDjangoField('Float')).toBe('FloatField')
  })

  it('maps Decimal to DecimalField', () => {
    expect(prismaTypeToDjangoField('Decimal')).toBe('DecimalField')
  })

  it('maps Boolean to BooleanField', () => {
    expect(prismaTypeToDjangoField('Boolean')).toBe('BooleanField')
  })

  it('maps DateTime to DateTimeField', () => {
    expect(prismaTypeToDjangoField('DateTime')).toBe('DateTimeField')
  })

  it('maps Json to JSONField', () => {
    expect(prismaTypeToDjangoField('Json')).toBe('JSONField')
  })

  it('maps Bytes to BinaryField', () => {
    expect(prismaTypeToDjangoField('Bytes')).toBe('BinaryField')
  })

  it('maps unknown type to TextField', () => {
    expect(prismaTypeToDjangoField('Unknown')).toBe('TextField')
  })
})

describe('djangoAttrName', () => {
  it('keeps a plain name', () => {
    expect(djangoAttrName('title')).toBe('title')
  })

  it('renames a Python keyword with the inspectdb _field suffix', () => {
    expect(djangoAttrName('async')).toBe('async_field')
  })

  it('renames Django reserved names', () => {
    expect(djangoAttrName('pk')).toBe('pk_field')
    expect(djangoAttrName('objects')).toBe('objects_field')
    expect(djangoAttrName('self')).toBe('self_field')
  })

  it('keeps Python soft keywords', () => {
    expect(djangoAttrName('type')).toBe('type')
    expect(djangoAttrName('match')).toBe('match')
  })
})

// What a field class that can make Prisma's column declares, on PostgreSQL.
const COLUMN_TYPE_METHODS = `    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "postgresql":
            return self.db_column_type
        return super().db_type(connection)`

/** The Native class of a Django field, as the generator writes it for PostgreSQL. */
function nativeField(base: string) {
  return `class Native${base}(models.${base}):  # type: ignore[type-arg]
${COLUMN_TYPE_METHODS}`
}

// The field every zoneless DateTime column is declared with, as the generator
// writes it once per file.
// cspell:ignore datetimefield
const UTC_DATETIME_FIELD = `class _UtcInstant(models.Func):
    template = "%(expressions)s"
    output_field = models.DateTimeField()

    def as_postgresql(self, compiler: Any, connection: BaseDatabaseWrapper, **extra_context: Any) -> Any:
        return self.as_sql(compiler, connection, template="(%(expressions)s AT TIME ZONE 'UTC')", **extra_context)


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
${COLUMN_TYPE_METHODS}

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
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
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())

    def get_transform(self, lookup_name: str) -> Any:
        transform = super().get_transform(lookup_name)
        return None if transform is None else lambda lhs: transform(_UtcInstant(lhs))`

// The field a PostgreSQL @db.Money is declared with, as the generator writes it once per file.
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

// The field an enum list is declared with on PostgreSQL, as the generator writes it once per file.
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

/** The datamodel `getDMMF` parsed, or its parse error thrown. */
function datamodelOf(result: ReturnType<typeof getDMMF>) {
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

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

describe('findNameConflicts', () => {
  it('accepts enums whose classes stay distinct', () => {
    const enums: DMMF.DatamodelEnum[] = [
      { name: 'Role', dbName: null, values: [{ name: 'A', dbName: null }] },
      { name: 'Status', dbName: null, values: [{ name: 'B', dbName: null }] },
    ]

    expect(findNameConflicts(enums)).toStrictEqual([])
  })

  it('reports two enums that produce one Python class', () => {
    const enums: DMMF.DatamodelEnum[] = [
      { name: 'user_role', dbName: null, values: [{ name: 'A', dbName: null }] },
      { name: 'UserRole', dbName: null, values: [{ name: 'B', dbName: null }] },
    ]

    expect(findNameConflicts(enums)).toStrictEqual([
      'enums user_role and UserRole both produce the Python class UserRole. Rename one of them.',
    ])
  })
})

describe('djangoCode', () => {
  it('generates a model with scalar fields and literal defaults', () => {
    const models = [
      makeModel('User', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'name', type: 'String', default: 'anonymous' }),
        makeField({ name: 'age', type: 'Int', isRequired: false }),
        makeField({ name: 'score', type: 'Float', default: -2.5 }),
        makeField({ name: 'active', type: 'Boolean', default: true }),
        makeField({ name: 'bio', type: 'String', isRequired: false }),
        makeField({ name: 'email', type: 'String', isUnique: true }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class User(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.TextField(default="anonymous", db_default="anonymous")
    age = models.IntegerField(null=True)
    score = models.FloatField(default=-2.5, db_default=-2.5)
    active = models.BooleanField(default=True, db_default=True)
    bio = models.TextField(null=True)
    email = models.TextField(unique=True)

    class Meta:
        db_table = "User"
`,
    )
  })

  it('camelCases columns to snake_case and honors @map/@@map', () => {
    const models = [
      makeModel(
        'BlogPost',
        [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            default: { name: 'autoincrement', args: [] },
          }),
          makeField({ name: 'viewCount', type: 'Int' }),
          makeField({ name: 'createdAt', type: 'DateTime', dbName: 'created_on' }),
        ],
        { dbName: 'blog_posts' },
      ),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


${UTC_DATETIME_FIELD}


class BlogPost(models.Model):
    id = models.AutoField(primary_key=True)
    view_count = models.IntegerField(db_column="viewCount")
    created_at = UtcDateTimeField(db_column_type="timestamp(3)", db_column="created_on")

    class Meta:
        db_table = "blog_posts"
`,
    )
  })

  it('uses BigAutoField for a BigInt autoincrement primary key', () => {
    const models = [
      makeModel('Sequence', [
        makeField({
          name: 'id',
          type: 'BigInt',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'name', type: 'String' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Sequence(models.Model):
    id = models.BigAutoField(primary_key=True)
    name = models.TextField()

    class Meta:
        db_table = "Sequence"
`,
    )
  })

  it('uses SmallAutoField for a @db.SmallInt autoincrement primary key', () => {
    const models = [
      makeModel('Tiny', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
          nativeType: ['SmallInt', []],
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Tiny(models.Model):
    id = models.SmallAutoField(primary_key=True)

    class Meta:
        db_table = "Tiny"
`,
    )
  })

  it('generates a uuid string primary key with a serializable helper', () => {
    const models = [
      makeModel('Session', [
        makeField({ name: 'id', type: 'String', isId: true, default: { name: 'uuid', args: [] } }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `import uuid

from django.db import models


def uuid4_str() -> str:
    return str(uuid.uuid4())


class Session(models.Model):
    id = models.TextField(primary_key=True, default=uuid4_str)

    class Meta:
        db_table = "Session"
`,
    )
  })

  it('generates uuid7 and ulid helpers and a native UUIDField', () => {
    const models = [
      makeModel('Event', [
        makeField({ name: 'id', type: 'String', isId: true, default: { name: 'uuid', args: [7] } }),
      ]),
      makeModel('Ticket', [
        makeField({ name: 'id', type: 'String', isId: true, default: { name: 'ulid', args: [] } }),
      ]),
      makeModel('Device', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          default: { name: 'uuid', args: [] },
          nativeType: ['Uuid', []],
        }),
      ]),
      makeModel('Beacon', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          default: { name: 'uuid', args: [7] },
          nativeType: ['Uuid', []],
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `import uuid

import uuid6
from django.db import models
from ulid import ULID


def uuid7_str() -> str:
    return str(uuid6.uuid7())


def ulid_str() -> str:
    return str(ULID())


class Event(models.Model):
    id = models.TextField(primary_key=True, default=uuid7_str)

    class Meta:
        db_table = "Event"


class Ticket(models.Model):
    id = models.TextField(primary_key=True, default=ulid_str)

    class Meta:
        db_table = "Ticket"


class Device(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)

    class Meta:
        db_table = "Device"


class Beacon(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid6.uuid7)

    class Meta:
        db_table = "Beacon"
`,
    )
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

    expect(djangoCode(models, enums, indexes)).toBe(
      `from functools import partial

import cuid  # type: ignore[import-untyped, unused-ignore]
import cuid2
import nanoid
from django.db import models


def cuid_str() -> str:
    return str(cuid.cuid())


def cuid2_str() -> str:
    return cuid2.create_id()


def nanoid_str(size: int = 21) -> str:
    return nanoid.generate(size=size)


class Profile(models.Model):
    id = models.TextField(primary_key=True, default=cuid_str)
    slug = models.TextField(default=cuid_str)

    class Meta:
        db_table = "Profile"


class Badge(models.Model):
    id = models.TextField(primary_key=True, default=cuid2_str)
    token = models.TextField(default=cuid2_str)

    class Meta:
        db_table = "Badge"


class Link(models.Model):
    id = models.TextField(primary_key=True, default=nanoid_str)
    code = models.TextField(default=nanoid_str)

    class Meta:
        db_table = "Link"


class Coupon(models.Model):
    id = models.TextField(primary_key=True, default=partial(nanoid_str, size=10))
    code = models.TextField(default=partial(nanoid_str, size=16))

    class Meta:
        db_table = "Coupon"
`,
    )
  })

  it('renames a field that would hide the helper of an id a later line makes', () => {
    const models = [
      makeModel('Token', [
        makeField({ name: 'id', type: 'String', isId: true, default: { name: 'cuid', args: [1] } }),
        makeField({ name: 'cuidStr', type: 'String' }),
        makeField({ name: 'nanoidStr', type: 'String' }),
        makeField({ name: 'partial', type: 'String' }),
        makeField({ name: 'code', type: 'String', default: { name: 'nanoid', args: [8] } }),
        makeField({ name: 'ref', type: 'String', default: { name: 'cuid', args: [1] } }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from functools import partial

import cuid  # type: ignore[import-untyped, unused-ignore]
import nanoid
from django.db import models


def cuid_str() -> str:
    return str(cuid.cuid())


def nanoid_str(size: int = 21) -> str:
    return nanoid.generate(size=size)


class Token(models.Model):
    id = models.TextField(primary_key=True, default=cuid_str)
    cuid_str_field = models.TextField(db_column="cuidStr")
    nanoid_str_field = models.TextField(db_column="nanoidStr")
    partial_field = models.TextField(db_column="partial")
    code = models.TextField(default=partial(nanoid_str, size=8))
    ref = models.TextField(default=cuid_str)

    class Meta:
        db_table = "Token"
`,
    )
  })

  it('pins a string primary key the model gives no default to None so an unset one fails loudly', () => {
    const models = [
      makeModel('Badge', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'code', type: 'String' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Badge(models.Model):
    id = models.TextField(primary_key=True, default=None)
    code = models.TextField()

    class Meta:
        db_table = "Badge"
`,
    )
  })

  it('does not pin an integer primary key to None', () => {
    const models = [
      makeModel('Fixed', [makeField({ name: 'id', type: 'Int', isId: true })]),
      makeModel('Uuid', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          nativeType: ['Uuid', []],
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Fixed(models.Model):
    id = models.IntegerField(primary_key=True)

    class Meta:
        db_table = "Fixed"


class Uuid(models.Model):
    id = models.UUIDField(primary_key=True)

    class Meta:
        db_table = "Uuid"
`,
    )
  })

  it('maps native types to their Django fields', () => {
    const models = [
      makeModel('NativeGrid', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'code', type: 'String', nativeType: ['Char', ['3']] }),
        makeField({ name: 'label', type: 'String', nativeType: ['VarChar', ['32']] }),
        makeField({ name: 'blurb', type: 'String', nativeType: ['VarChar', []] }),
        makeField({ name: 'notes', type: 'String', nativeType: ['Text', []] }),
        makeField({ name: 'tiny', type: 'Int', nativeType: ['SmallInt', []] }),
        makeField({ name: 'ident', type: 'Int', nativeType: ['Oid', []] }),
        makeField({ name: 'single', type: 'Float', nativeType: ['Real', []] }),
        makeField({ name: 'double', type: 'Float', nativeType: ['DoublePrecision', []] }),
        makeField({ name: 'wealth', type: 'Decimal', nativeType: ['Money', []] }),
        makeField({ name: 'exact', type: 'Decimal', nativeType: ['Decimal', ['38', '12']] }),
        makeField({ name: 'blobby', type: 'Bytes', nativeType: ['ByteA', []] }),
        makeField({ name: 'doc', type: 'Json', nativeType: ['JsonB', []] }),
        makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []] }),
        makeField({ name: 'clock', type: 'DateTime', nativeType: ['Time', ['3']] }),
        makeField({ name: 'zoned', type: 'DateTime', nativeType: ['Timestamptz', ['6']] }),
        makeField({ name: 'address', type: 'String', nativeType: ['Inet', []] }),
        makeField({ name: 'mask', type: 'String', nativeType: ['Bit', ['8']] }),
        makeField({ name: 'markup', type: 'String', nativeType: ['Xml', []] }),
        makeField({ name: 'bigCount', type: 'BigInt', nativeType: ['BigInt', []] }),
        makeField({ name: 'flagged', type: 'Boolean', nativeType: ['Boolean', []] }),
        makeField({ name: 'mystery', type: 'String', nativeType: ['SomethingNew', []] }),
        makeField({ name: 'letter', type: 'String', nativeType: ['Char', []] }),
        makeField({ name: 'bits', type: 'String', nativeType: ['VarBit', []] }),
        makeField({ name: 'handle', type: 'String', nativeType: ['Citext', []] }),
        makeField({ name: 'rank', type: 'Decimal', nativeType: ['Decimal', []] }),
        makeField({ name: 'stamp', type: 'DateTime', nativeType: ['Timestamp', ['0']] }),
        makeField({ name: 'plainStamp', type: 'DateTime', nativeType: ['Timestamp', []] }),
        makeField({ name: 'instant', type: 'DateTime' }),
        makeField({ name: 'exactZoned', type: 'DateTime', nativeType: ['Timestamptz', ['3']] }),
        makeField({ name: 'wallClock', type: 'DateTime', nativeType: ['Time', []] }),
        makeField({ name: 'zonedClock', type: 'DateTime', nativeType: ['Timetz', ['2']] }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


${['CharField', 'TextField', 'FloatField', 'BigIntegerField', 'DecimalField', 'TimeField', 'DateTimeField'].map((base) => nativeField(base)).join('\n\n\n')}


${UTC_DATETIME_FIELD}


${MONEY_FIELD}


class NativeGrid(models.Model):
    id = models.AutoField(primary_key=True)
    code = NativeCharField(max_length=3, db_column_type="char(3)")
    label = models.CharField(max_length=32)
    blurb = models.CharField()
    notes = models.TextField()
    tiny = models.SmallIntegerField()
    ident = NativeBigIntegerField(db_column_type="oid", validators=[MinValueValidator(0), MaxValueValidator(4294967295)])
    single = NativeFloatField(db_column_type="real")
    double = models.FloatField()
    wealth = MoneyField(max_digits=65, decimal_places=30)
    exact = models.DecimalField(max_digits=38, decimal_places=12)
    blobby = models.BinaryField()
    doc = models.JSONField()
    day = models.DateField()
    clock = NativeTimeField(db_column_type="time(3)")
    zoned = models.DateTimeField()
    address = models.GenericIPAddressField()
    mask = NativeTextField(db_column_type="bit(8)")
    markup = NativeTextField(db_column_type="xml")
    big_count = models.BigIntegerField(db_column="bigCount")
    flagged = models.BooleanField()
    mystery = models.TextField()
    letter = NativeCharField(max_length=1, db_column_type="char(1)")
    bits = NativeTextField(db_column_type="varbit")
    handle = NativeTextField(db_column_type="citext")
    rank = NativeDecimalField(max_digits=65, decimal_places=30, db_column_type="decimal")
    stamp = UtcDateTimeField(db_column_type="timestamp(0)")
    plain_stamp = UtcDateTimeField(db_column_type="timestamp", db_column="plainStamp")
    instant = UtcDateTimeField(db_column_type="timestamp(3)")
    exact_zoned = NativeDateTimeField(db_column_type="timestamptz(3)", db_column="exactZoned")
    wall_clock = models.TimeField(db_column="wallClock")
    zoned_clock = NativeTimeField(db_column_type="timetz(2)", db_column="zonedClock")

    class Meta:
        db_table = "NativeGrid"
`,
    )
  })

  it('leaves an autoincrement oid key and a money list to Django', () => {
    const fields = [
      makeField({
        name: 'id',
        type: 'Int',
        isId: true,
        nativeType: ['Oid', []],
        default: { name: 'autoincrement', args: [] },
      }),
      makeField({ name: 'prices', type: 'Decimal', isList: true, nativeType: ['Money', []] }),
    ]
    expect(djangoCode([makeModel('Ledger', fields)]))
      .toBe(`from django.contrib.postgres.fields import ArrayField
from django.db import models


class Ledger(models.Model):
    id = models.AutoField(primary_key=True)
    prices = ArrayField(models.DecimalField(max_digits=65, decimal_places=30))

    class Meta:
        db_table = "Ledger"
`)
  })

  it('leaves an autoincrement @unique standing in for a key to Django, and declares nothing for a foreign key column', () => {
    const owner = makeModel('Owner', [
      makeField({
        name: 'id',
        type: 'Int',
        isUnique: true,
        nativeType: ['Oid', []],
        default: { name: 'autoincrement', args: [] },
      }),
    ])
    const pet = makeModel('Pet', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'ownerId', type: 'Int', nativeType: ['Oid', []] }),
      makeField({
        name: 'owner',
        kind: 'object',
        type: 'Owner',
        relationName: 'OwnerToPet',
        relationFromFields: ['ownerId'],
        relationToFields: ['id'],
      }),
    ])
    const code = djangoCode([owner, pet])
    expect(code).toBe(`from django.db import models


class Owner(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Owner"


class Pet(models.Model):
    id = models.TextField(primary_key=True, default=None)
    owner = models.ForeignKey("Owner", on_delete=models.RESTRICT, related_name="+", db_column="ownerId", db_index=False)

    class Meta:
        db_table = "Pet"
`)
  })

  it('declares a non-key autoincrement column with an auto field of its own', () => {
    const autoincrement = { name: 'autoincrement', args: [] }
    const metric = makeModel('Metric', [
      makeField({ name: 'id', type: 'Int', isId: true, default: autoincrement }),
      makeField({ name: 'serial', type: 'Int', isUnique: true, default: autoincrement }),
      makeField({ name: 'big', type: 'BigInt', default: autoincrement }),
      makeField({
        name: 'small',
        type: 'Int',
        nativeType: ['SmallInt', []],
        default: autoincrement,
      }),
    ])
    const autoField = (
      name: string,
      base: string,
      internal: string,
    ) => `class ${name}(models.${base}):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "${internal}"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)`
    expect(djangoCode([metric])).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


${autoField('AutoIncrementField', 'IntegerField', 'AutoField')}


${autoField('BigAutoIncrementField', 'BigIntegerField', 'BigAutoField')}


${autoField('SmallAutoIncrementField', 'SmallIntegerField', 'SmallAutoField')}


class Metric(models.Model):
    id = models.AutoField(primary_key=True)
    serial = AutoIncrementField(unique=True)
    big = BigAutoIncrementField()
    small = SmallAutoIncrementField()

    class Meta:
        db_table = "Metric"
`)

    // CockroachDB: Prisma takes autoincrement on a BigInt only, which Django's auto field makes
    // unique_rowid() there.
    const cockroach = djangoCode([metric], [], [], 'cockroachdb')
    expect(cockroach).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class AutoIncrementField(models.IntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "AutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "int4"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class BigAutoIncrementField(models.BigIntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "BigAutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "int8"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class SmallAutoIncrementField(models.SmallIntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "SmallAutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "int2"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class Metric(models.Model):
    id = models.AutoField(primary_key=True)
    serial = AutoIncrementField(unique=True)
    big = BigAutoIncrementField()
    small = SmallAutoIncrementField()

    class Meta:
        db_table = "Metric"
`)

    // MySQL keeps the column's own type, unsigned included, and makes it AUTO_INCREMENT.
    const unsigned = makeModel('Seq', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({
        name: 'seq',
        type: 'Int',
        isUnique: true,
        nativeType: ['UnsignedInt', []],
        default: autoincrement,
      }),
    ])
    const mysql = djangoCode([unsigned], [], [], 'mysql')
    expect(mysql).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class PositiveAutoIncrementField(models.PositiveIntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor != "mysql":
            return super().db_type(connection)
        return f"{self.db_column_type or models.PositiveIntegerField().db_type(connection)} AUTO_INCREMENT"

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> Any:
        if connection.vendor == "mysql" and self.db_column_type is not None:
            return self.db_column_type
        return models.PositiveIntegerField().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class Seq(models.Model):
    id = models.CharField(max_length=191, primary_key=True, default=None)
    seq = PositiveAutoIncrementField(unique=True)

    class Meta:
        db_table = "Seq"
`)
  })

  it('leaves an optional autoincrement column a nullable field, as an identity cannot be NULL', () => {
    const model = makeModel('Opt', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({
        name: 'seq',
        type: 'Int',
        isRequired: false,
        isUnique: true,
        default: { name: 'autoincrement', args: [] },
      }),
    ])
    const code = djangoCode([model])
    expect(code).toBe(`from django.db import models


class Opt(models.Model):
    id = models.TextField(primary_key=True, default=None)
    seq = models.IntegerField(null=True, unique=True)

    class Meta:
        db_table = "Opt"
`)
  })

  it('reports a MySQL autoincrement column that only an @@index covers', () => {
    const autoincrement = { name: 'autoincrement', args: [] }
    const model = (fields: DMMF.Field[], overrides?: Partial<DMMF.Model>) =>
      makeModel(
        'Seq',
        [makeField({ name: 'id', type: 'String', isId: true }), ...fields],
        overrides,
      )
    const indexed = model([makeField({ name: 'seq', type: 'Int', default: autoincrement })])
    expect(djangoProblems([indexed], 'mysql')).toStrictEqual([
      'model Seq: seq is autoincrement and only @@index-ed, which MySQL refuses when Django creates the table before the index; make it @unique or lead a @@unique with it',
    ])
    expect(djangoProblems([indexed], 'postgresql')).toStrictEqual([])
    const unique = model([
      makeField({ name: 'seq', type: 'Int', isUnique: true, default: autoincrement }),
    ])
    expect(djangoProblems([unique], 'mysql')).toStrictEqual([])
    const leading = model(
      [
        makeField({ name: 'seq', type: 'Int', default: autoincrement }),
        makeField({ name: 'kind', type: 'String' }),
      ],
      { uniqueFields: [['seq', 'kind']] },
    )
    expect(djangoProblems([leading], 'mysql')).toStrictEqual([])
  })

  it('declares a compound-key autoincrement member with an auto field, and leaves a foreign key column alone', () => {
    const autoincrement = { name: 'autoincrement', args: [] }
    const pair = makeModel(
      'Pair',
      [
        makeField({ name: 'a', type: 'Int', default: autoincrement }),
        makeField({ name: 'b', type: 'String' }),
      ],
      { primaryKey: { name: null, fields: ['a', 'b'] } },
    )
    expect(djangoCode([pair])).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class AutoIncrementField(models.IntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "AutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class Pair(models.Model):
    pk = models.CompositePrimaryKey("a", "b")
    a = AutoIncrementField()
    b = models.TextField()

    class Meta:
        db_table = "Pair"
`)
    const owner = makeModel('Owner', [
      makeField({ name: 'id', type: 'Int', isId: true, default: autoincrement }),
    ])
    const pet = makeModel('Pet', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'ownerId', type: 'Int', isUnique: true, default: autoincrement }),
      makeField({
        name: 'owner',
        kind: 'object',
        type: 'Owner',
        relationName: 'OwnerToPet',
        relationFromFields: ['ownerId'],
        relationToFields: ['id'],
      }),
    ])
    expect(djangoCode([owner, pet])).toBe(`from django.db import models


class Owner(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Owner"


class Pet(models.Model):
    id = models.TextField(primary_key=True, default=None)
    owner = models.ForeignKey("Owner", on_delete=models.RESTRICT, related_name="+", db_column="ownerId", db_index=False)

    class Meta:
        db_table = "Pet"
`)
  })

  it('makes a CockroachDB column as Prisma does, and leaves Django its own elsewhere', () => {
    const fields = [
      makeField({ name: 'id', type: 'String', isId: true, nativeType: ['Char', ['3']] }),
      makeField({ name: 'single', type: 'Float', nativeType: ['Float4', []] }),
      makeField({ name: 'instant', type: 'DateTime' }),
    ]
    const cockroach = djangoCode([makeModel('Grid', fields)], [], [], 'cockroachdb')
    expect(cockroach).toBe(`from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


class NativeCharField(models.CharField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class NativeFloatField(models.FloatField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class _UtcInstant(models.Func):
    template = "%(expressions)s"
    output_field = models.DateTimeField()

    def as_cockroachdb(self, compiler: Any, connection: BaseDatabaseWrapper, **extra_context: Any) -> Any:
        return self.as_sql(compiler, connection, template="(%(expressions)s AT TIME ZONE 'UTC')", **extra_context)


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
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
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())

    def get_transform(self, lookup_name: str) -> Any:
        transform = super().get_transform(lookup_name)
        return None if transform is None else lambda lhs: transform(_UtcInstant(lhs))


class Grid(models.Model):
    id = NativeCharField(max_length=3, db_column_type="char(3)", primary_key=True, default=None)
    single = NativeFloatField(db_column_type="float4")
    instant = UtcDateTimeField(db_column_type="timestamp(3)")

    class Meta:
        db_table = "Grid"
`)

    // SQLite makes Django's own columns: no db_column_type, and no Native class.
    const sqlite = djangoCode([makeModel('Grid', fields)], [], [], 'sqlite')
    expect(sqlite).toBe(`from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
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
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())


class Grid(models.Model):
    id = models.CharField(max_length=3, primary_key=True, default=None)
    single = models.FloatField()
    instant = UtcDateTimeField()

    class Meta:
        db_table = "Grid"
`)
  })

  it("makes CockroachDB's integer and string columns as Prisma does, foreign keys included", () => {
    const source = `datasource db {
  provider = "cockroachdb"
}
model Shelf {
  id     Int    @id @default(sequence())
  slot   Int    @unique @db.Int2 @default(sequence())
  plain  Int
  sized  Int    @db.Int4
  small  Int    @db.Int2
  counts Int[]
  label  String @db.String(10)
  note   String @db.String
  kind   String @db.CatalogSingleChar
  ratio  Float  @db.Float8
  books  Book[]
}
model Book {
  id      BigInt @id @default(autoincrement())
  shelfId Int
  shelf   Shelf  @relation(fields: [shelfId], references: [id])
}`
    const { models } = datamodelOf(getDMMF({ datamodel: [['schema.prisma', source]] }))
    const cockroach = djangoCode(models, [], [], 'cockroachdb', source)
    expect(cockroach).toBe(`from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class NativeCharField(models.CharField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class NativeIntegerField(models.IntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class AutoIncrementField(models.IntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "AutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "int4"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class SmallAutoIncrementField(models.SmallIntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "SmallAutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "int2"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class Shelf(models.Model):
    id = AutoIncrementField(identity=True, primary_key=True)
    slot = SmallAutoIncrementField(identity=True, unique=True)
    plain = NativeIntegerField(db_column_type="int4")
    sized = NativeIntegerField(db_column_type="int4")
    small = models.SmallIntegerField()
    counts = ArrayField(NativeIntegerField(db_column_type="int4"))
    label = models.CharField(max_length=10)
    note = models.TextField()
    kind = NativeCharField(max_length=1, db_column_type="\\"char\\"")
    ratio = models.FloatField()

    class Meta:
        db_table = "Shelf"


class Book(models.Model):
    id = models.BigAutoField(primary_key=True)
    shelf = models.ForeignKey("Shelf", on_delete=models.RESTRICT, related_name="books", db_column="shelfId", db_index=False)

    class Meta:
        db_table = "Book"
`)
    // The foreign key takes its column type from the key it points at (Django's rel_db_type), so
    // shelfId is an int4 too.

    // PostgreSQL's integer is Prisma's Int already.
    const plain = makeModel('Shelf', [makeField({ name: 'id', type: 'Int', isId: true })])
    expect(djangoCode([plain], [], [], 'postgresql')).toBe(`from django.db import models


class Shelf(models.Model):
    id = models.IntegerField(primary_key=True)

    class Meta:
        db_table = "Shelf"
`)
  })

  it("makes Prisma's MySQL columns for the types Django has no field for", () => {
    const source = `datasource db {
  provider = "mysql"
}
model T {
  id   Int      @id @default(autoincrement())
  b    Boolean  @db.TinyInt
  bit1 Boolean  @db.Bit(1)
  bits Bytes    @db.Bit(8)
  dt   DateTime @default(now())
  dt0  DateTime @db.DateTime
  dt6  DateTime @db.DateTime(6)
  ts   DateTime @db.Timestamp @default(now())
  ts3  DateTime @db.Timestamp(3)
  t0   DateTime @db.Time
  t6   DateTime @db.Time(6)
  y    Int      @db.Year
  ti   Int      @db.TinyInt
  mi   Int      @db.MediumInt
  f    Float    @db.Float
  c    String   @db.Char(10)
  tt   String   @db.TinyText
  tx   String   @db.Text
  mt   String   @db.MediumText
  lt   String   @db.LongText
  vb   Bytes    @db.VarBinary(10)
  bn   Bytes    @db.Binary(4)
  bl   Bytes    @db.Blob
  tb   Bytes    @db.TinyBlob
  mb   Bytes    @db.MediumBlob
}
model U {
  id Int @id @default(autoincrement()) @db.UnsignedInt
  vs V[]
}
model V {
  id  Int @id @default(autoincrement())
  uId Int @db.UnsignedInt
  u   U   @relation(fields: [uId], references: [id])
}`
    const { models } = datamodelOf(getDMMF({ datamodel: [['schema.prisma', source]] }))
    const code = djangoCode(models, [], [], 'mysql', source)
    // Each column as `prisma migrate diff` writes it (8.1.0-dev.9): BOOLEAN, BIT(1), BIT(8),
    // DATETIME(3), DATETIME, DATETIME(6), TIMESTAMP, TIMESTAMP(3), TIME, TIME(6), YEAR, TINYINT,
    // MEDIUMINT, FLOAT, CHAR(10), TINYTEXT, TEXT, MEDIUMTEXT, LONGTEXT, VARBINARY(10), BINARY(4),
    // BLOB, TINYBLOB, MEDIUMBLOB; the ones Django makes as Prisma does keep Django's own field.
    expect(code).toBe(`from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


def _truncated_microsecond(microsecond: int, column_type: str) -> int:
    step: int = 10 ** (6 - int(column_type.partition("(")[2].rstrip(")") or 0))
    return microsecond // step * step


class NativeCharField(models.CharField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class NativeTextField(models.TextField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class NativeSmallIntegerField(models.SmallIntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class NativeIntegerField(models.IntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class NativeFloatField(models.FloatField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class NativeBinaryField(models.BinaryField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class NativeTimeField(models.TimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def get_db_prep_save(self, value: Any, connection: BaseDatabaseWrapper) -> Any:
        value = self.get_prep_value(value)
        if connection.vendor == "mysql" and self.db_column_type is not None and hasattr(value, "microsecond"):
            value = value.replace(microsecond=_truncated_microsecond(value.microsecond, self.db_column_type))
        return super().get_db_prep_save(value, connection)


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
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
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())

    def get_db_prep_save(self, value: Any, connection: BaseDatabaseWrapper) -> Any:
        value = self.get_prep_value(value)
        if connection.vendor == "mysql" and self.db_column_type is not None and hasattr(value, "microsecond"):
            value = value.replace(microsecond=_truncated_microsecond(value.microsecond, self.db_column_type))
        return super().get_db_prep_save(value, connection)


class BitBooleanField(models.BooleanField):  # type: ignore[type-arg]
    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        return "bit(1)" if connection.vendor == "mysql" else super().db_type(connection)

    def from_db_value(self, value: Any, expression: Any, connection: BaseDatabaseWrapper) -> Any:
        return int.from_bytes(value, "big") != 0 if isinstance(value, bytes) else value


class PositiveAutoField(models.AutoField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "PositiveIntegerField"

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor == "mysql":
            return f"{self.db_column_type or models.PositiveIntegerField().db_type(connection)} AUTO_INCREMENT"
        return models.AutoField().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        return connection.data_types_suffix.get("AutoField")

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor == "mysql":
            return self.db_column_type or models.PositiveIntegerField().db_type(connection)
        return models.IntegerField().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class T(models.Model):
    id = models.AutoField(primary_key=True)
    b = models.BooleanField()
    bit1 = BitBooleanField()
    bits = NativeBinaryField(db_column_type="bit(8)")
    dt = UtcDateTimeField(db_column_type="datetime(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP(3)", []))
    dt0 = UtcDateTimeField(db_column_type="datetime")
    dt6 = UtcDateTimeField()
    ts = UtcDateTimeField(db_column_type="timestamp", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    ts3 = UtcDateTimeField(db_column_type="timestamp(3)")
    t0 = NativeTimeField(db_column_type="time")
    t6 = models.TimeField()
    y = NativeIntegerField(db_column_type="year", validators=[MinValueValidator(1901), MaxValueValidator(2155)])
    ti = NativeSmallIntegerField(db_column_type="tinyint", validators=[MinValueValidator(-128), MaxValueValidator(127)])
    mi = NativeIntegerField(db_column_type="mediumint", validators=[MinValueValidator(-8388608), MaxValueValidator(8388607)])
    f = NativeFloatField(db_column_type="float")
    c = NativeCharField(max_length=10, db_column_type="char(10)")
    tt = NativeTextField(db_column_type="tinytext")
    tx = NativeTextField(db_column_type="text")
    mt = NativeTextField(db_column_type="mediumtext")
    lt = models.TextField()
    vb = NativeBinaryField(db_column_type="varbinary(10)")
    bn = NativeBinaryField(db_column_type="binary(4)")
    bl = NativeBinaryField(db_column_type="blob")
    tb = NativeBinaryField(db_column_type="tinyblob")
    mb = NativeBinaryField(db_column_type="mediumblob")

    class Meta:
        db_table = "T"


class U(models.Model):
    id = PositiveAutoField(primary_key=True)

    class Meta:
        db_table = "U"


class V(models.Model):
    id = models.AutoField(primary_key=True)
    u = models.ForeignKey("U", on_delete=models.RESTRICT, related_name="vs", db_column="uId", db_index=False)

    class Meta:
        db_table = "V"
`)

    // mysqlclient reads a bit(1) as bytes, which Django's boolean converter leaves as they are.

    // An unsigned key is INTEGER UNSIGNED NOT NULL AUTO_INCREMENT, and so is the foreign key to it
    // (without AUTO_INCREMENT). Django reads a key back after an insert on MySQL only for an
    // AutoField, and finds no row past the signed range for one with AutoField's internal type.
  })

  it("declares a CockroachDB sequence() column, a key or not, with an auto field that makes Prisma's identity", () => {
    const source = `datasource db {
  provider = "cockroachdb"
}
model Ledger {
  id      Int     @id @default(sequence())
  serial  Int     @unique @default(sequence())
  total   BigInt  @default(sequence())
  slot    Int     @db.Int2 @default(sequence())
  ticket  BigInt  @unique @default(autoincrement())
  spare   Int?    @default(sequence())
  entries Entry[]
}
model Entry {
  line     Int    @default(sequence())
  ledgerId Int
  ledger   Ledger @relation(fields: [ledgerId], references: [id])

  @@id([line, ledgerId])
}`
    const { models } = datamodelOf(getDMMF({ datamodel: [['schema.prisma', source]] }))
    const autoField = (
      name: string,
      base: string,
      internal: string,
      identity: string,
    ) => `class ${name}(models.${base}):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "${internal}"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "${identity}"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)`
    // Prisma makes each sequence() column INT4 / INT8 / INT2 NOT NULL GENERATED BY DEFAULT AS
    // IDENTITY, where Django's auto field is DEFAULT unique_rowid(), as autoincrement() is on a
    // BigInt. An optional one stays a nullable field, as an optional autoincrement() one does.
    expect(djangoCode(models, [], [], 'cockroachdb', source)).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class NativeIntegerField(models.IntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


${autoField('AutoIncrementField', 'IntegerField', 'AutoField', 'int4')}


${autoField('BigAutoIncrementField', 'BigIntegerField', 'BigAutoField', 'int8')}


${autoField('SmallAutoIncrementField', 'SmallIntegerField', 'SmallAutoField', 'int2')}


class Ledger(models.Model):
    id = AutoIncrementField(identity=True, primary_key=True)
    serial = AutoIncrementField(identity=True, unique=True)
    total = BigAutoIncrementField(identity=True)
    slot = SmallAutoIncrementField(identity=True)
    ticket = BigAutoIncrementField(unique=True)
    spare = NativeIntegerField(db_column_type="int4", null=True)

    class Meta:
        db_table = "Ledger"


class Entry(models.Model):
    pk = models.CompositePrimaryKey("line", "ledger_id")
    line = AutoIncrementField(identity=True)
    ledger = models.ForeignKey("Ledger", on_delete=models.RESTRICT, related_name="entries", db_column="ledgerId", db_index=False)

    class Meta:
        db_table = "Entry"
`)
  })

  it('leaves a CockroachDB sequence() list out of the identity', () => {
    const models = [
      makeModel('Ledger', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'marks',
          type: 'Int',
          isList: true,
          default: { name: 'sequence', args: [] },
        }),
      ]),
    ]
    const code = djangoCode(models, [], [], 'cockroachdb')
    expect(code).toBe(`from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


class NativeIntegerField(models.IntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class Ledger(models.Model):
    id = NativeIntegerField(db_column_type="int4", primary_key=True)
    marks = ArrayField(NativeIntegerField(db_column_type="int4"))

    class Meta:
        db_table = "Ledger"
`)
  })

  it('keeps loading the migrations an earlier CockroachDB schema made of a sequence() or autoincrement() column', () => {
    const code = (body: string) => {
      const source = `datasource db {\n  provider = "cockroachdb"\n}\n${body}`
      const { models } = datamodelOf(getDMMF({ datamodel: [['schema.prisma', source]] }))
      return djangoCode(models, [], [], 'cockroachdb', source)
    }
    // Before its identity, a sequence() key was a NativeIntegerField, which the migration that made
    // it names, so the class stays declared beside the key's own.
    const ledger = code(`model Ledger {
  id   Int    @id @default(sequence())
  name String
}`)
    expect(ledger).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class NativeIntegerField(models.IntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class AutoIncrementField(models.IntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "AutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "int4"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class Ledger(models.Model):
    id = AutoIncrementField(identity=True, primary_key=True)
    name = models.TextField()

    class Meta:
        db_table = "Ledger"
`)

    // A migration made while a sequence() column was there passes identity=True, so every
    // auto-increment class takes it, whether or not a column of the schema uses it now.
    const ticket = code(`model Ticket {
  id     Int    @id
  number BigInt @unique @default(autoincrement())
}`)
    expect(ticket).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class NativeIntegerField(models.IntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class BigAutoIncrementField(models.BigIntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, identity: bool = False, **kwargs: Any) -> None:
        self.identity = identity
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.identity:
            kwargs["identity"] = True
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "BigAutoField"

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        return value if prepared else self.get_prep_value(value)

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "int8"
        return super().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.identity and connection.vendor == "cockroachdb":
            return "GENERATED BY DEFAULT AS IDENTITY"
        return None if connection.vendor == "sqlite" else connection.data_types_suffix.get(self.get_internal_type())

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class Ticket(models.Model):
    id = NativeIntegerField(db_column_type="int4", primary_key=True)
    number = BigAutoIncrementField(unique=True)

    class Meta:
        db_table = "Ticket"
`)

    // An oid is no integer identity: it keeps its column type and its range.
    expect(
      code(`model Handle {
  id  Int @id
  oid Int @db.Oid @default(sequence())
}`),
    ).toBe(`from typing import Any

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


class NativeIntegerField(models.IntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class NativeBigIntegerField(models.BigIntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "cockroachdb":
            return self.db_column_type
        return super().db_type(connection)


class Handle(models.Model):
    id = NativeIntegerField(db_column_type="int4", primary_key=True)
    oid = NativeBigIntegerField(db_column_type="oid", validators=[MinValueValidator(0), MaxValueValidator(4294967295)])

    class Meta:
        db_table = "Handle"
`)
  })

  it("makes Prisma's MySQL tinyint and mediumint autoincrement columns, signed or not", () => {
    const source = `datasource db {
  provider = "mysql"
}
model A {
  id Int @id @default(autoincrement()) @db.UnsignedTinyInt
  cs C[]
}
model D {
  id Int @id @default(autoincrement()) @db.TinyInt
  es E[]
}
model F {
  id Int @id @default(autoincrement()) @db.MediumInt
}
model C {
  id  Int @id
  aId Int @db.UnsignedTinyInt
  a   A   @relation(fields: [aId], references: [id])
  seq Int @unique @default(autoincrement()) @db.UnsignedMediumInt
}
model E {
  id  String @id @db.VarChar(10)
  dId Int    @db.TinyInt
  d   D      @relation(fields: [dId], references: [id])
  seq Int    @unique @default(autoincrement()) @db.TinyInt
}`
    const { models } = datamodelOf(getDMMF({ datamodel: [['schema.prisma', source]] }))
    const code = djangoCode(models, [], [], 'mysql', source)
    // Prisma makes TINYINT UNSIGNED, TINYINT and MEDIUMINT NOT NULL AUTO_INCREMENT keys, a foreign key
    // TINYINT UNSIGNED / TINYINT, and MEDIUMINT UNSIGNED / TINYINT AUTO_INCREMENT columns.
    expect(code).toBe(`from typing import Any

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import DatabaseDefault


class NativeAutoField(models.AutoField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor != "mysql":
            return super().db_type(connection)
        return f"{self.db_column_type or models.IntegerField().db_type(connection)} AUTO_INCREMENT"

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> Any:
        if connection.vendor == "mysql" and self.db_column_type is not None:
            return self.db_column_type
        return models.IntegerField().db_type(connection)


class PositiveSmallAutoField(models.SmallAutoField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def get_internal_type(self) -> str:
        return "PositiveSmallIntegerField"

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor == "mysql":
            return f"{self.db_column_type or models.PositiveSmallIntegerField().db_type(connection)} AUTO_INCREMENT"
        return models.SmallAutoField().db_type(connection)

    def db_type_suffix(self, connection: BaseDatabaseWrapper) -> str | None:
        return connection.data_types_suffix.get("SmallAutoField")

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor == "mysql":
            return self.db_column_type or models.PositiveSmallIntegerField().db_type(connection)
        return models.SmallIntegerField().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None


class SmallAutoIncrementField(models.SmallIntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor != "mysql":
            return super().db_type(connection)
        return f"{self.db_column_type or models.SmallIntegerField().db_type(connection)} AUTO_INCREMENT"

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> Any:
        if connection.vendor == "mysql" and self.db_column_type is not None:
            return self.db_column_type
        return models.SmallIntegerField().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class PositiveAutoIncrementField(models.PositiveIntegerField):  # type: ignore[type-arg]
    db_returning = True

    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        kwargs["blank"] = True
        kwargs["default"] = None
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        del kwargs["blank"]
        kwargs.pop("default", None)
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if connection.vendor != "mysql":
            return super().db_type(connection)
        return f"{self.db_column_type or models.PositiveIntegerField().db_type(connection)} AUTO_INCREMENT"

    def rel_db_type(self, connection: BaseDatabaseWrapper) -> Any:
        if connection.vendor == "mysql" and self.db_column_type is not None:
            return self.db_column_type
        return models.PositiveIntegerField().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        value = super().pre_save(model_instance, add)
        if value is not None and not isinstance(value, DatabaseDefault):
            return value
        if add:
            return DatabaseDefault(models.Value(None), output_field=self)
        return models.F(self.attname)


class A(models.Model):
    id = PositiveSmallAutoField(db_column_type="tinyint unsigned", validators=[MinValueValidator(0), MaxValueValidator(255)], primary_key=True)

    class Meta:
        db_table = "A"


class D(models.Model):
    id = NativeAutoField(db_column_type="tinyint", validators=[MinValueValidator(-128), MaxValueValidator(127)], primary_key=True)

    class Meta:
        db_table = "D"


class F(models.Model):
    id = NativeAutoField(db_column_type="mediumint", validators=[MinValueValidator(-8388608), MaxValueValidator(8388607)], primary_key=True)

    class Meta:
        db_table = "F"


class C(models.Model):
    id = models.IntegerField(primary_key=True)
    a = models.ForeignKey("A", on_delete=models.RESTRICT, related_name="cs", db_column="aId", db_index=False)
    seq = PositiveAutoIncrementField(db_column_type="mediumint unsigned", validators=[MinValueValidator(0), MaxValueValidator(16777215)], unique=True)

    class Meta:
        db_table = "C"


class E(models.Model):
    id = models.CharField(max_length=10, primary_key=True, default=None)
    d = models.ForeignKey("D", on_delete=models.RESTRICT, related_name="es", db_column="dId", db_index=False)
    seq = SmallAutoIncrementField(db_column_type="tinyint", validators=[MinValueValidator(-128), MaxValueValidator(127)], unique=True)

    class Meta:
        db_table = "E"
`)

    // An optional one is a plain nullable field of Prisma's column, with no CHECK.
    const optional = makeModel('Opt', [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({
        name: 'tiny',
        type: 'Int',
        isRequired: false,
        isUnique: true,
        nativeType: ['UnsignedTinyInt', []],
        default: { name: 'autoincrement', args: [] },
      }),
    ])
    expect(djangoCode([optional], [], [], 'mysql')).toBe(`from typing import Any

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


class NativePositiveSmallIntegerField(models.PositiveSmallIntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)


class Opt(models.Model):
    id = models.CharField(max_length=191, primary_key=True, default=None)
    tiny = NativePositiveSmallIntegerField(db_column_type="tinyint unsigned", validators=[MinValueValidator(0), MaxValueValidator(255)], null=True, unique=True)

    class Meta:
        db_table = "Opt"
`)
  })

  it("makes MySQL's unsigned integers Django's positive fields", () => {
    const models = [
      makeModel('Counter', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'ut', type: 'Int', nativeType: ['UnsignedTinyInt', []] }),
        makeField({ name: 'us', type: 'Int', nativeType: ['UnsignedSmallInt', []] }),
        makeField({ name: 'um', type: 'Int', nativeType: ['UnsignedMediumInt', []] }),
        makeField({ name: 'ui', type: 'Int', nativeType: ['UnsignedInt', []] }),
        makeField({ name: 'ub', type: 'BigInt', nativeType: ['UnsignedBigInt', []] }),
        makeField({ name: 'ch', type: 'String', nativeType: ['Char', []] }),
      ]),
    ]

    expect(djangoCode(models, undefined, undefined, 'mysql')).toBe(`from typing import Any

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


class NativeCharField(models.CharField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class NativePositiveSmallIntegerField(models.PositiveSmallIntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)


class NativePositiveIntegerField(models.PositiveIntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)


class NativePositiveBigIntegerField(models.PositiveBigIntegerField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def db_check(self, connection: BaseDatabaseWrapper) -> str | None:
        return None if connection.vendor == "mysql" else super().db_check(connection)


class Counter(models.Model):
    id = models.IntegerField(primary_key=True)
    ut = NativePositiveSmallIntegerField(db_column_type="tinyint unsigned", validators=[MinValueValidator(0), MaxValueValidator(255)])
    us = NativePositiveSmallIntegerField()
    um = NativePositiveIntegerField(db_column_type="mediumint unsigned", validators=[MinValueValidator(0), MaxValueValidator(16777215)])
    ui = NativePositiveIntegerField()
    ub = NativePositiveBigIntegerField()
    ch = NativeCharField(max_length=1, db_column_type="char(1)")

    class Meta:
        db_table = "Counter"
`)
    // Prisma's unsigned columns have no CHECK, which Django's positive fields add on MySQL.
  })

  it('renames Python keywords with db_column and keeps soft keywords', () => {
    const models = [
      makeModel('Keyword', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'type', type: 'String' }),
        makeField({ name: 'async', type: 'String' }),
        makeField({ name: 'yield', type: 'String' }),
        makeField({ name: 'self', type: 'String' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Keyword(models.Model):
    id = models.AutoField(primary_key=True)
    type = models.TextField()
    async_field = models.TextField(db_column="async")
    yield_field = models.TextField(db_column="yield")
    self_field = models.TextField(db_column="self")

    class Meta:
        db_table = "Keyword"
`,
    )
  })

  it('fills now() in Python and stamps @updatedAt on save() and update()', () => {
    const models = [
      makeModel('Stamped', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          dbName: 'created_at',
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', dbName: 'updated_at', isUpdatedAt: true }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any, TypeVar

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


${UTC_DATETIME_FIELD}


class UtcAutoNowDateTimeField(UtcDateTimeField):
    def stamp(self) -> datetime:
        return now_milliseconds()

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        if not self.auto_now:
            return super().pre_save(model_instance, add)
        value = self.stamp()
        setattr(model_instance, self.attname, value)
        return value


${AUTO_NOW_QUERY_SET}


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Stamped(models.Model):
    id = models.AutoField(primary_key=True)
    created_at = UtcDateTimeField(db_column_type="timestamp(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    updated_at = UtcAutoNowDateTimeField(db_column_type="timestamp(3)", auto_now=True)
    objects = AutoNowQuerySet.as_manager()

    class Meta:
        db_table = "Stamped"
`,
    )
  })

  it('emits db_default=RawSQL for dbgenerated defaults', () => {
    const models = [
      makeModel('Computed', [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          default: { name: 'dbgenerated', args: ['gen_random_uuid()'] },
          nativeType: ['Uuid', []],
        }),
        makeField({
          name: 'when',
          type: 'DateTime',
          default: { name: 'dbgenerated', args: ["now() + interval '1 day'"] },
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


${UTC_DATETIME_FIELD}


class Computed(models.Model):
    id = models.UUIDField(primary_key=True, db_default=RawSQL("gen_random_uuid()", []))
    when = UtcDateTimeField(db_column_type="timestamp(3)", db_default=RawSQL("now() + interval '1 day'", []))

    class Meta:
        db_table = "Computed"
`,
    )
  })

  it("writes now()'s DEFAULT at the precision of MySQL's column, and none on a date or a time", () => {
    const now = { name: 'now', args: [] }
    const models = [
      makeModel('Clock', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'at', type: 'DateTime', default: now }),
        makeField({
          name: 'stamp',
          type: 'DateTime',
          nativeType: ['Timestamp', ['0']],
          default: now,
        }),
        makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []], default: now }),
        makeField({ name: 'opens', type: 'DateTime', nativeType: ['Time', ['3']], default: now }),
      ]),
    ]

    // Prisma's column is datetime(3) for a DateTime, timestamp(0) here, and MySQL takes
    // CURRENT_TIMESTAMP only at the column's own precision.
    expect(djangoCode(models, [], [], 'mysql')).toBe(
      `from datetime import date, datetime, time
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


def _truncated_microsecond(microsecond: int, column_type: str) -> int:
    step: int = 10 ** (6 - int(column_type.partition("(")[2].rstrip(")") or 0))
    return microsecond // step * step


class NativeTimeField(models.TimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def get_db_prep_save(self, value: Any, connection: BaseDatabaseWrapper) -> Any:
        value = self.get_prep_value(value)
        if connection.vendor == "mysql" and self.db_column_type is not None and hasattr(value, "microsecond"):
            value = value.replace(microsecond=_truncated_microsecond(value.microsecond, self.db_column_type))
        return super().get_db_prep_save(value, connection)


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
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
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())

    def get_db_prep_save(self, value: Any, connection: BaseDatabaseWrapper) -> Any:
        value = self.get_prep_value(value)
        if connection.vendor == "mysql" and self.db_column_type is not None and hasattr(value, "microsecond"):
            value = value.replace(microsecond=_truncated_microsecond(value.microsecond, self.db_column_type))
        return super().get_db_prep_save(value, connection)


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


def utc_today() -> date:
    return datetime.now(dt_timezone.utc).date()


def utc_time() -> time:
    now = datetime.now(dt_timezone.utc)
    return now.replace(microsecond=now.microsecond // 1000 * 1000).time()


class Clock(models.Model):
    id = models.AutoField(primary_key=True)
    at = UtcDateTimeField(db_column_type="datetime(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP(3)", []))
    stamp = UtcDateTimeField(db_column_type="timestamp(0)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP(0)", []))
    day = models.DateField(default=utc_today)
    opens = NativeTimeField(db_column_type="time(3)", default=utc_time)

    class Meta:
        db_table = "Clock"
`,
    )
  })

  it('writes now() and a literal on a date or a time column as the UTC date or time', () => {
    const models = [
      makeModel('Opening', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'day',
          type: 'DateTime',
          nativeType: ['Date', []],
          default: { name: 'now', args: [] },
        }),
        makeField({
          name: 'opens',
          type: 'DateTime',
          nativeType: ['Time', ['3']],
          default: { name: 'now', args: [] },
        }),
        makeField({
          name: 'since',
          type: 'DateTime',
          nativeType: ['Date', []],
          default: '2024-01-15T00:00:00.000Z',
        }),
        makeField({
          name: 'closes',
          type: 'DateTime',
          nativeType: ['Time', ['3']],
          default: '1970-01-01T18:30:00.250Z',
        }),
        makeField({
          name: 'holidays',
          type: 'DateTime',
          nativeType: ['Date', []],
          isList: true,
          default: ['2024-12-25T00:00:00.000Z'],
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import date, datetime, time
from datetime import timezone as dt_timezone
from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL


${nativeField('TimeField')}


def utc_today() -> date:
    return datetime.now(dt_timezone.utc).date()


def utc_time() -> time:
    now = datetime.now(dt_timezone.utc)
    return now.replace(microsecond=now.microsecond // 1000 * 1000).time()


def opening_holidays_default() -> list[date]:
    return [date(2024, 12, 25)]


class Opening(models.Model):
    id = models.AutoField(primary_key=True)
    day = models.DateField(default=utc_today, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    opens = NativeTimeField(db_column_type="time(3)", default=utc_time, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    since = models.DateField(default=date(2024, 1, 15))
    closes = NativeTimeField(db_column_type="time(3)", default=time(18, 30, 0, 250000))
    holidays = ArrayField(models.DateField(), default=opening_holidays_default)

    class Meta:
        db_table = "Opening"
`,
    )
  })

  it('stamps an @updatedAt date or time with the UTC date or time of day', () => {
    const models = [
      makeModel('Shift', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []], isUpdatedAt: true }),
        makeField({
          name: 'clock',
          type: 'DateTime',
          nativeType: ['Time', ['3']],
          isUpdatedAt: true,
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import date, datetime, time
from datetime import timezone as dt_timezone
from typing import Any, TypeVar

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


${nativeField('TimeField')}


class UtcDateField(models.DateField):  # type: ignore[type-arg]
    def stamp(self) -> date:
        return utc_today()

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        if not self.auto_now:
            return super().pre_save(model_instance, add)
        value = self.stamp()
        setattr(model_instance, self.attname, value)
        return value


class UtcTimeField(NativeTimeField):
    def stamp(self) -> time:
        return utc_time()

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        if not self.auto_now:
            return super().pre_save(model_instance, add)
        value = self.stamp()
        setattr(model_instance, self.attname, value)
        return value


${AUTO_NOW_QUERY_SET}


def utc_today() -> date:
    return datetime.now(dt_timezone.utc).date()


def utc_time() -> time:
    now = datetime.now(dt_timezone.utc)
    return now.replace(microsecond=now.microsecond // 1000 * 1000).time()


class Shift(models.Model):
    id = models.AutoField(primary_key=True)
    day = UtcDateField(auto_now=True)
    clock = UtcTimeField(db_column_type="time(3)", auto_now=True)
    objects = AutoNowQuerySet.as_manager()

    class Meta:
        db_table = "Shift"
`,
    )
  })

  it('stamps an @updatedAt timestamptz in milliseconds', () => {
    const fields = [
      makeField({
        name: 'id',
        type: 'Int',
        isId: true,
        default: { name: 'autoincrement', args: [] },
      }),
      makeField({
        name: 'seen',
        type: 'DateTime',
        nativeType: ['Timestamptz', ['3']],
        isUpdatedAt: true,
      }),
    ]
    const code = djangoCode([makeModel('Visit', fields)], [], [], 'postgresql')
    expect(code).toBe(`from datetime import datetime
from typing import Any, TypeVar

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


class NativeDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "postgresql":
            return self.db_column_type
        return super().db_type(connection)


class AutoNowDateTimeField(NativeDateTimeField):
    def stamp(self) -> datetime:
        return now_milliseconds()

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        if not self.auto_now:
            return super().pre_save(model_instance, add)
        value = self.stamp()
        setattr(model_instance, self.attname, value)
        return value


_M = TypeVar("_M", bound=models.Model)


class AutoNowQuerySet(models.QuerySet[_M]):
    def update(self, **kwargs: Any) -> int:
        for field in self.model._meta.concrete_fields:
            if getattr(field, "auto_now", False):
                kwargs.setdefault(field.name, getattr(field, "stamp", timezone.now)())
        return super().update(**kwargs)


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Visit(models.Model):
    id = models.AutoField(primary_key=True)
    seen = AutoNowDateTimeField(db_column_type="timestamptz(3)", auto_now=True)
    objects = AutoNowQuerySet.as_manager()

    class Meta:
        db_table = "Visit"
`)
  })

  it('keeps a timestamptz as Django has it and holds every other DateTime in UTC', () => {
    const fields = [
      makeField({
        name: 'id',
        type: 'Int',
        isId: true,
        default: { name: 'autoincrement', args: [] },
      }),
      makeField({ name: 'plain', type: 'DateTime' }),
      makeField({
        name: 'zoned',
        type: 'DateTime',
        nativeType: ['Timestamptz', ['3']],
        default: { name: 'now', args: [] },
      }),
    ]
    expect(djangoCode([makeModel('Clock', fields)], [], [], 'postgresql')).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


${nativeField('DateTimeField')}


${UTC_DATETIME_FIELD}


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Clock(models.Model):
    id = models.AutoField(primary_key=True)
    plain = UtcDateTimeField(db_column_type="timestamp(3)")
    zoned = NativeDateTimeField(db_column_type="timestamptz(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))

    class Meta:
        db_table = "Clock"
`,
    )
    // Only PostgreSQL's timestamptz keeps a zone: a MySQL TIMESTAMP is held in
    // UTC as a DATETIME is.
    const mysql = [
      ...fields.slice(0, 2),
      makeField({ name: 'stamped', type: 'DateTime', nativeType: ['Timestamp', ['3']] }),
    ]
    expect(djangoCode([makeModel('Clock', mysql)], [], [], 'mysql'))
      .toBe(`from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


def _truncated_microsecond(microsecond: int, column_type: str) -> int:
    step: int = 10 ** (6 - int(column_type.partition("(")[2].rstrip(")") or 0))
    return microsecond // step * step


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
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
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())

    def get_db_prep_save(self, value: Any, connection: BaseDatabaseWrapper) -> Any:
        value = self.get_prep_value(value)
        if connection.vendor == "mysql" and self.db_column_type is not None and hasattr(value, "microsecond"):
            value = value.replace(microsecond=_truncated_microsecond(value.microsecond, self.db_column_type))
        return super().get_db_prep_save(value, connection)


class Clock(models.Model):
    id = models.AutoField(primary_key=True)
    plain = UtcDateTimeField(db_column_type="datetime(3)")
    stamped = UtcDateTimeField(db_column_type="timestamp(3)")

    class Meta:
        db_table = "Clock"
`)
  })

  it('writes a String with no native type as CharField(max_length=191) on MySQL', () => {
    // Prisma creates VARCHAR(191) there; a TextField is longtext, which MySQL
    // refuses in a key without a key length.
    const fields = [
      makeField({ name: 'id', type: 'String', isId: true }),
      makeField({ name: 'email', type: 'String', isRequired: false, isUnique: true }),
      makeField({ name: 'bio', type: 'String', nativeType: ['Text', []] }),
      makeField({ name: 'code', type: 'String', nativeType: ['VarChar', ['8']] }),
    ]
    expect(djangoCode([makeModel('User', fields)], [], [], 'mysql')).toBe(`from typing import Any

from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


class NativeTextField(models.TextField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "mysql":
            return self.db_column_type
        return super().db_type(connection)


class User(models.Model):
    id = models.CharField(max_length=191, primary_key=True, default=None)
    email = models.CharField(max_length=191, null=True, unique=True)
    bio = NativeTextField(db_column_type="text")
    code = models.CharField(max_length=8)

    class Meta:
        db_table = "User"
`)
    expect(djangoCode([makeModel('User', fields)], [], [], 'postgresql'))
      .toBe(`from django.db import models


class User(models.Model):
    id = models.TextField(primary_key=True, default=None)
    email = models.TextField(null=True, unique=True)
    bio = models.TextField()
    code = models.CharField(max_length=8)

    class Meta:
        db_table = "User"
`)
  })

  it('handles BigInt, Decimal, DateTime and escaped string defaults', () => {
    const models = [
      makeModel('Torture', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'bigPos', type: 'BigInt', default: '9007199254740993' }),
        makeField({ name: 'precise', type: 'Decimal', default: 12_345.6789 }),
        makeField({ name: 'exactStr', type: 'Decimal', default: '99.5' }),
        makeField({ name: 'born', type: 'DateTime', default: '2020-02-29T23:59:59.999+00:00' }),
        makeField({
          name: 'quoted',
          type: 'String',
          default: 'it\'s a "quote" and a \\ backslash',
        }),
        makeField({ name: 'empty', type: 'String', default: '' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


${UTC_DATETIME_FIELD}


class Torture(models.Model):
    id = models.AutoField(primary_key=True)
    big_pos = models.BigIntegerField(db_column="bigPos", default=9007199254740993, db_default=9007199254740993)
    precise = models.DecimalField(max_digits=65, decimal_places=30, default=Decimal("12345.6789"), db_default=Decimal("12345.6789"))
    exact_str = models.DecimalField(max_digits=65, decimal_places=30, db_column="exactStr", default=Decimal("99.5"), db_default=Decimal("99.5"))
    born = UtcDateTimeField(db_column_type="timestamp(3)", default=datetime.fromisoformat("2020-02-29T23:59:59.999+00:00"))
    quoted = models.TextField(default="it's a \\"quote\\" and a \\\\ backslash", db_default="it's a \\"quote\\" and a \\\\ backslash")
    empty = models.TextField(default="", db_default="")

    class Meta:
        db_table = "Torture"
`,
    )
  })

  it('routes every JSON default through a callable', () => {
    const models = [
      makeModel('Payload', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'jsonObj', type: 'Json', default: '{"a":1,"b":[true,null,"x"]}' }),
        makeField({ name: 'jsonArr', type: 'Json', default: '[]' }),
        makeField({ name: 'jsonEmptyObj', type: 'Json', default: '{}' }),
        makeField({ name: 'jsonList', type: 'Json', default: '[1,2]' }),
        makeField({ name: 'jsonStr', type: 'Json', default: '"quoted"' }),
        makeField({ name: 'jsonNum', type: 'Json', default: '1.5' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from typing import Any

from django.db import models


def payload_json_obj_default() -> dict[str, Any]:
    return {"a": 1, "b": [True, None, "x"]}


def payload_json_list_default() -> list[Any]:
    return [1, 2]


def payload_json_str_default() -> str:
    return "quoted"


def payload_json_num_default() -> float:
    return 1.5


class Payload(models.Model):
    id = models.AutoField(primary_key=True)
    json_obj = models.JSONField(db_column="jsonObj", default=payload_json_obj_default)
    json_arr = models.JSONField(db_column="jsonArr", default=list)
    json_empty_obj = models.JSONField(db_column="jsonEmptyObj", default=dict)
    json_list = models.JSONField(db_column="jsonList", default=payload_json_list_default)
    json_str = models.JSONField(db_column="jsonStr", default=payload_json_str_default)
    json_num = models.JSONField(db_column="jsonNum", default=payload_json_num_default)

    class Meta:
        db_table = "Payload"
`,
    )
  })

  it('maps scalar lists to ArrayField with callable defaults', () => {
    const models = [
      makeModel('Inventory', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'tags', type: 'String', isList: true, default: [] }),
        makeField({ name: 'codes', type: 'Int', isList: true, default: [1, 2, 3] }),
        makeField({ name: 'labels', type: 'String', isList: true, default: ['a', 'b'] }),
        makeField({ name: 'weights', type: 'Float', isList: true }),
        makeField({ name: 'flags', type: 'Boolean', isList: true }),
        makeField({ name: 'stamps', type: 'DateTime', isList: true }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


${UTC_DATETIME_FIELD}


def inventory_codes_default() -> list[int]:
    return [1, 2, 3]


def inventory_labels_default() -> list[str]:
    return ["a", "b"]


class Inventory(models.Model):
    id = models.AutoField(primary_key=True)
    tags = ArrayField(models.TextField(), default=list, db_default=[])
    codes = ArrayField(models.IntegerField(), default=inventory_codes_default)
    labels = ArrayField(models.TextField(), default=inventory_labels_default)
    weights = ArrayField(models.FloatField())
    flags = ArrayField(models.BooleanField())
    stamps = ArrayField(UtcDateTimeField(db_column_type="timestamp(3)"))

    class Meta:
        db_table = "Inventory"
`,
    )
  })

  it('generates TextChoices with @map values and enum fields in every position', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Visibility',
        dbName: 'visibility_level',
        values: [
          { name: 'PUBLIC', dbName: 'public' },
          { name: 'PRIVATE', dbName: 'private' },
          { name: 'LINK_ONLY', dbName: 'link_only' },
        ],
      },
    ]
    const models = [
      makeModel('Board', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'visibility', type: 'Visibility', kind: 'enum', default: 'LINK_ONLY' }),
        makeField({ name: 'fallback', type: 'Visibility', kind: 'enum', isRequired: false }),
        makeField({ name: 'audiences', type: 'Visibility', kind: 'enum', isList: true }),
      ]),
    ]

    expect(djangoCode(models, enums)).toBe(
      `from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


${ENUM_ARRAY_FIELD}


class Visibility(models.TextChoices):
    PUBLIC = "public"
    PRIVATE = "private"
    LINK_ONLY = "link_only"


class Board(models.Model):
    id = models.AutoField(primary_key=True)
    visibility = models.TextField(choices=Visibility.choices, default=Visibility.LINK_ONLY, db_default=Visibility.LINK_ONLY)
    fallback = models.TextField(choices=Visibility.choices, null=True)
    audiences = EnumArrayField(models.TextField(choices=Visibility.choices), db_enum="\\"visibility_level\\"")

    class Meta:
        db_table = "Board"
`,
    )
  })

  it('generates a ForeignKey with related_name and referential actions', () => {
    const models = [
      makeModel('Author', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'AuthorToPost',
        }),
      ]),
      makeModel('Post', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'authorId', type: 'Int', dbName: 'author_id' }),
        makeField({
          name: 'author',
          type: 'Author',
          kind: 'object',
          relationName: 'AuthorToPost',
          relationFromFields: ['authorId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Author(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Author"


class Post(models.Model):
    id = models.AutoField(primary_key=True)
    author = models.ForeignKey("Author", on_delete=models.CASCADE, related_name="posts", db_index=False)

    class Meta:
        db_table = "Post"
`,
    )
  })

  it('applies Prisma implicit referential actions and maps every explicit one', () => {
    const models = [
      makeModel('Parent', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'strict',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'strict',
        }),
        makeField({
          name: 'loose',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'loose',
        }),
        makeField({
          name: 'noacts',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'noact',
        }),
        makeField({
          name: 'restricts',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'restrict',
        }),
        makeField({
          name: 'defaults',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'setdefault',
        }),
      ]),
      makeModel('Child', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'strictId', type: 'Int' }),
        makeField({
          name: 'strict',
          type: 'Parent',
          kind: 'object',
          relationName: 'strict',
          relationFromFields: ['strictId'],
          relationToFields: ['id'],
        }),
        makeField({ name: 'looseId', type: 'Int', isRequired: false }),
        makeField({
          name: 'loose',
          type: 'Parent',
          kind: 'object',
          isRequired: false,
          relationName: 'loose',
          relationFromFields: ['looseId'],
          relationToFields: ['id'],
        }),
        makeField({ name: 'noActionId', type: 'Int' }),
        makeField({
          name: 'noAction',
          type: 'Parent',
          kind: 'object',
          relationName: 'noact',
          relationFromFields: ['noActionId'],
          relationToFields: ['id'],
          relationOnDelete: 'NoAction',
        }),
        makeField({ name: 'restrictId', type: 'Int' }),
        makeField({
          name: 'restrict',
          type: 'Parent',
          kind: 'object',
          relationName: 'restrict',
          relationFromFields: ['restrictId'],
          relationToFields: ['id'],
          relationOnDelete: 'Restrict',
        }),
        makeField({ name: 'setDefaultId', type: 'Int', default: 1 }),
        makeField({
          name: 'setDefault',
          type: 'Parent',
          kind: 'object',
          relationName: 'setdefault',
          relationFromFields: ['setDefaultId'],
          relationToFields: ['id'],
          relationOnDelete: 'SetDefault',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Parent(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Parent"


class Child(models.Model):
    id = models.AutoField(primary_key=True)
    strict = models.ForeignKey("Parent", on_delete=models.RESTRICT, related_name="strict", db_column="strictId", db_index=False)
    loose = models.ForeignKey("Parent", on_delete=models.SET_NULL, related_name="loose", db_column="looseId", null=True, db_index=False)
    no_action = models.ForeignKey("Parent", on_delete=models.DO_NOTHING, related_name="noacts", db_column="noActionId", db_index=False)
    restrict = models.ForeignKey("Parent", on_delete=models.RESTRICT, related_name="restricts", db_column="restrictId", db_index=False)
    set_default = models.ForeignKey("Parent", on_delete=models.SET_DEFAULT, related_name="defaults", db_column="setDefaultId", db_index=False, default=1, db_default=1)

    class Meta:
        db_table = "Child"
`,
    )
  })

  it('generates a OneToOneField for a unique-FK relation', () => {
    const models = [
      makeModel('Account', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'profile',
          type: 'Profile',
          kind: 'object',
          isRequired: false,
          relationName: 'AccountToProfile',
        }),
      ]),
      makeModel('Profile', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'accountId', type: 'Int', isUnique: true }),
        makeField({
          name: 'account',
          type: 'Account',
          kind: 'object',
          relationName: 'AccountToProfile',
          relationFromFields: ['accountId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Account(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Account"


class Profile(models.Model):
    id = models.AutoField(primary_key=True)
    account = models.OneToOneField("Account", on_delete=models.CASCADE, related_name="profile", db_column="accountId")

    class Meta:
        db_table = "Profile"
`,
    )
  })

  it('generates a self-referential ForeignKey', () => {
    const models = [
      makeModel('Category', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'name', type: 'String' }),
        makeField({ name: 'parentId', type: 'Int', isRequired: false }),
        makeField({
          name: 'parent',
          type: 'Category',
          kind: 'object',
          isRequired: false,
          relationName: 'tree',
          relationFromFields: ['parentId'],
          relationToFields: ['id'],
        }),
        makeField({
          name: 'children',
          type: 'Category',
          kind: 'object',
          isList: true,
          relationName: 'tree',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Category(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.TextField()
    parent = models.ForeignKey("self", on_delete=models.SET_NULL, related_name="children", db_column="parentId", null=True, db_index=False)

    class Meta:
        db_table = "Category"
`,
    )
  })

  it('generates a self-referential OneToOneField', () => {
    const models = [
      makeModel('Monarch', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'successorId', type: 'Int', isRequired: false, isUnique: true }),
        makeField({
          name: 'successor',
          type: 'Monarch',
          kind: 'object',
          isRequired: false,
          relationName: 'succession',
          relationFromFields: ['successorId'],
          relationToFields: ['id'],
        }),
        makeField({
          name: 'predecessor',
          type: 'Monarch',
          kind: 'object',
          isRequired: false,
          relationName: 'succession',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Monarch(models.Model):
    id = models.AutoField(primary_key=True)
    successor = models.OneToOneField("self", on_delete=models.SET_NULL, related_name="predecessor", db_column="successorId", null=True)

    class Meta:
        db_table = "Monarch"
`,
    )
  })

  it('generates to_field and db_column for a non-id unique reference', () => {
    const models = [
      makeModel('Handle', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'slug', type: 'String', isUnique: true }),
        makeField({
          name: 'claims',
          type: 'Claim',
          kind: 'object',
          isList: true,
          relationName: 'HandleToClaim',
        }),
      ]),
      makeModel('Claim', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'slug', type: 'String' }),
        makeField({
          name: 'handle',
          type: 'Handle',
          kind: 'object',
          relationName: 'HandleToClaim',
          relationFromFields: ['slug'],
          relationToFields: ['slug'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Handle(models.Model):
    id = models.AutoField(primary_key=True)
    slug = models.TextField(unique=True)

    class Meta:
        db_table = "Handle"


class Claim(models.Model):
    id = models.AutoField(primary_key=True)
    handle = models.ForeignKey("Handle", on_delete=models.CASCADE, related_name="claims", to_field="slug", db_column="slug", db_index=False)

    class Meta:
        db_table = "Claim"
`,
    )
  })

  it('generates a composite primary key over foreign keys', () => {
    const models = [
      makeModel('Account', [
        makeField({ name: 'id', type: 'String', isId: true, default: { name: 'uuid', args: [] } }),
        makeField({
          name: 'followers',
          type: 'Follow',
          kind: 'object',
          isList: true,
          relationName: 'following',
        }),
        makeField({
          name: 'following',
          type: 'Follow',
          kind: 'object',
          isList: true,
          relationName: 'follower',
        }),
      ]),
      makeModel(
        'Follow',
        [
          makeField({ name: 'followerId', type: 'String' }),
          makeField({ name: 'followingId', type: 'String' }),
          makeField({
            name: 'follower',
            type: 'Account',
            kind: 'object',
            relationName: 'follower',
            relationFromFields: ['followerId'],
            relationToFields: ['id'],
            relationOnDelete: 'Cascade',
          }),
          makeField({
            name: 'following',
            type: 'Account',
            kind: 'object',
            relationName: 'following',
            relationFromFields: ['followingId'],
            relationToFields: ['id'],
            relationOnDelete: 'Cascade',
          }),
        ],
        {
          primaryKey: {
            name: null,
            fields: ['followerId', 'followingId'],
          } as unknown as DMMF.PrimaryKey,
        },
      ),
    ]

    expect(djangoCode(models)).toBe(
      `import uuid

from django.db import models


def uuid4_str() -> str:
    return str(uuid.uuid4())


class Account(models.Model):
    id = models.TextField(primary_key=True, default=uuid4_str)

    class Meta:
        db_table = "Account"


class Follow(models.Model):
    pk = models.CompositePrimaryKey("follower_id", "following_id")
    follower = models.ForeignKey("Account", on_delete=models.CASCADE, related_name="following", db_column="followerId", db_index=False)
    following = models.ForeignKey("Account", on_delete=models.CASCADE, related_name="followers", db_column="followingId", db_index=False)

    class Meta:
        db_table = "Follow"
`,
    )
  })

  it('generates a composite primary key over scalars and falls back on a composite FK', () => {
    const models = [
      makeModel(
        'GridCell',
        [
          makeField({ name: 'x', type: 'Int' }),
          makeField({ name: 'y', type: 'Int' }),
          makeField({
            name: 'marks',
            type: 'Mark',
            kind: 'object',
            isList: true,
            relationName: 'cell',
          }),
        ],
        { primaryKey: { name: null, fields: ['x', 'y'] } as unknown as DMMF.PrimaryKey },
      ),
      makeModel('Mark', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'x', type: 'Int' }),
        makeField({ name: 'y', type: 'Int' }),
        makeField({
          name: 'cell',
          type: 'GridCell',
          kind: 'object',
          relationName: 'cell',
          relationFromFields: ['x', 'y'],
          relationToFields: ['x', 'y'],
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class GridCell(models.Model):
    pk = models.CompositePrimaryKey("x", "y")
    x = models.IntegerField()
    y = models.IntegerField()

    class Meta:
        db_table = "GridCell"


class Mark(models.Model):
    id = models.AutoField(primary_key=True)
    x = models.IntegerField()
    y = models.IntegerField()

    class Meta:
        db_table = "Mark"
`,
    )
  })

  it('generates an implicit many-to-many through model with the Prisma join table', () => {
    const models = [
      makeModel('Post', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'tags',
          type: 'Tag',
          kind: 'object',
          isList: true,
          relationName: 'PostToTag',
        }),
      ]),
      makeModel('Tag', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostToTag',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Post(models.Model):
    id = models.AutoField(primary_key=True)
    tags: "models.ManyToManyField[Tag, PostToTag]" = models.ManyToManyField("Tag", through="PostToTag", related_name="posts")

    class Meta:
        db_table = "Post"


class Tag(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Tag"


class PostToTag(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Post", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Tag", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_PostToTag"
        indexes = [
            models.Index(fields=["b"]),
        ]
`,
    )
  })

  it('uses the relation name for a named many-to-many join table', () => {
    const models = [
      makeModel('Actor', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'films',
          type: 'Film',
          kind: 'object',
          isList: true,
          relationName: 'cast',
        }),
      ]),
      makeModel('Film', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'actors',
          type: 'Actor',
          kind: 'object',
          isList: true,
          relationName: 'cast',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Actor(models.Model):
    id = models.AutoField(primary_key=True)
    films: "models.ManyToManyField[Film, Cast]" = models.ManyToManyField("Film", through="Cast", related_name="actors")

    class Meta:
        db_table = "Actor"


class Film(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Film"


class Cast(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Actor", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Film", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_cast"
        indexes = [
            models.Index(fields=["b"]),
        ]
`,
    )
  })

  it('adds through_fields for a self-referential many-to-many', () => {
    const models = [
      makeModel('User', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'friends',
          type: 'User',
          kind: 'object',
          isList: true,
          relationName: 'friendship',
        }),
        makeField({
          name: 'friendOf',
          type: 'User',
          kind: 'object',
          isList: true,
          relationName: 'friendship',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class User(models.Model):
    id = models.AutoField(primary_key=True)
    friends: "models.ManyToManyField[User, Friendship]" = models.ManyToManyField("User", through="Friendship", through_fields=("a", "b"), related_name="friend_of")

    class Meta:
        db_table = "User"


class Friendship(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("User", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("User", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_friendship"
        indexes = [
            models.Index(fields=["b"]),
        ]
`,
    )
  })

  it('emits unique constraints and indexes in Meta', () => {
    const models = [
      makeModel(
        'Article',
        [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            default: { name: 'autoincrement', args: [] },
          }),
          makeField({ name: 'slug', type: 'String' }),
          makeField({ name: 'locale', type: 'String' }),
          makeField({ name: 'viewCount', type: 'Int', dbName: 'view_count' }),
        ],
        { uniqueFields: [['slug', 'locale']] },
      ),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'Article',
        type: 'normal',
        fields: [{ name: 'viewCount' }],
      } as unknown as DMMF.Index,
      {
        model: 'Article',
        type: 'normal',
        fields: [{ name: 'slug' }],
        dbName: 'article_slug_idx',
      } as unknown as DMMF.Index,
      {
        model: 'Other',
        type: 'normal',
        fields: [{ name: 'slug' }],
      } as unknown as DMMF.Index,
    ]

    expect(djangoCode(models, undefined, indexes)).toBe(
      `from django.db import models


class Article(models.Model):
    id = models.AutoField(primary_key=True)
    slug = models.TextField()
    locale = models.TextField()
    view_count = models.IntegerField()

    class Meta:
        db_table = "Article"
        constraints = [
            models.UniqueConstraint(fields=["slug", "locale"], name="Article_slug_locale_key"),
        ]
        indexes = [
            models.Index(fields=["view_count"]),
            models.Index(fields=["slug"], name="article_slug_idx"),
        ]
`,
    )
  })

  it('drops an index name Django would reject and lets it derive one', () => {
    const models = [
      makeModel('Article', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'slug', type: 'String' }),
        makeField({ name: 'locale', type: 'String' }),
      ]),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'Article',
        type: 'normal',
        fields: [{ name: 'slug' }],
        dbName: 'a_deliberately_very_long_index_name_over_thirty',
      } as unknown as DMMF.Index,
      {
        model: 'Article',
        type: 'normal',
        fields: [{ name: 'locale' }],
        dbName: '_leading_underscore',
      } as unknown as DMMF.Index,
    ]

    expect(djangoCode(models, undefined, indexes)).toBe(
      `from django.db import models


class Article(models.Model):
    id = models.AutoField(primary_key=True)
    slug = models.TextField()
    locale = models.TextField()

    class Meta:
        db_table = "Article"
        indexes = [
            models.Index(fields=["slug"]),
            models.Index(fields=["locale"]),
        ]
`,
    )
  })

  it('references a ForeignKey by relation attribute in constraints and indexes', () => {
    const models = [
      makeModel('Author', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'AuthorToPost',
        }),
      ]),
      makeModel(
        'Post',
        [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            default: { name: 'autoincrement', args: [] },
          }),
          makeField({ name: 'title', type: 'String' }),
          makeField({ name: 'authorId', type: 'Int', dbName: 'author_id' }),
          makeField({
            name: 'author',
            type: 'Author',
            kind: 'object',
            relationName: 'AuthorToPost',
            relationFromFields: ['authorId'],
            relationToFields: ['id'],
            relationOnDelete: 'Cascade',
          }),
        ],
        { uniqueFields: [['authorId', 'title']] },
      ),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'Post',
        type: 'normal',
        fields: [{ name: 'authorId' }],
      } as unknown as DMMF.Index,
    ]

    expect(djangoCode(models, undefined, indexes)).toBe(
      `from django.db import models


class Author(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Author"


class Post(models.Model):
    id = models.AutoField(primary_key=True)
    title = models.TextField()
    author = models.ForeignKey("Author", on_delete=models.CASCADE, related_name="posts", db_index=False)

    class Meta:
        db_table = "Post"
        constraints = [
            models.UniqueConstraint(fields=["author", "title"], name="Post_author_id_title_key"),
        ]
        indexes = [
            models.Index(fields=["author"]),
        ]
`,
    )
  })

  it('skips a model with no primary key', () => {
    const models = [
      makeModel('NoPk', [makeField({ name: 'value', type: 'String' })]),
      makeModel('WithPk', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class WithPk(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "WithPk"
`,
    )
  })

  it('emits no imports or default helpers for a model it skips', () => {
    const models = [
      makeModel('NoPk', [
        makeField({ name: 'email', type: 'String', isUnique: true, isRequired: false }),
        makeField({ name: 'bag', type: 'String', isList: true, default: ['z'] }),
      ]),
      makeModel('WithPk', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class WithPk(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "WithPk"
`,
    )
  })

  it('keys a model with no @id by its first required @unique', () => {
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
        makeField({ name: 'nickname', type: 'String', isUnique: true, isRequired: false }),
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

    expect(djangoCode(models)).toBe(
      `from django.db import models


class User(models.Model):
    id = models.TextField(primary_key=True, default=None)

    class Meta:
        db_table = "User"


class Session(models.Model):
    nickname = models.TextField(null=True, unique=True)
    session_token = models.TextField(primary_key=True, db_column="sessionToken", default=None)
    user = models.ForeignKey("User", on_delete=models.CASCADE, related_name="sessions", db_column="userId", db_index=False)

    class Meta:
        db_table = "Session"
`,
    )
  })

  it('keys a model with no @id and no @unique by its first @@unique', () => {
    const models = [
      makeModel(
        'VerificationToken',
        [
          makeField({ name: 'identifier', type: 'String' }),
          makeField({ name: 'token', type: 'String' }),
          makeField({ name: 'expires', type: 'Int' }),
        ],
        { uniqueFields: [['identifier', 'token']] },
      ),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class VerificationToken(models.Model):
    pk = models.CompositePrimaryKey("identifier", "token")
    identifier = models.TextField()
    token = models.TextField()
    expires = models.IntegerField()

    class Meta:
        db_table = "VerificationToken"
        constraints = [
            models.UniqueConstraint(fields=["identifier", "token"], name="VerificationToken_identifier_token_key"),
        ]
`,
    )
  })

  it('keys a model by a @unique foreign key column', () => {
    const models = [
      makeModel('User', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'profile',
          type: 'Profile',
          kind: 'object',
          isRequired: false,
          relationName: 'ProfileToUser',
        }),
      ]),
      makeModel('Profile', [
        makeField({ name: 'userId', type: 'String', isUnique: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'ProfileToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ]),
      makeModel('Avatar', [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'profileUserId', type: 'String' }),
        makeField({
          name: 'profile',
          type: 'Profile',
          kind: 'object',
          relationName: 'AvatarToProfile',
          relationFromFields: ['profileUserId'],
          relationToFields: ['userId'],
          relationOnDelete: 'Cascade',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class User(models.Model):
    id = models.TextField(primary_key=True, default=None)

    class Meta:
        db_table = "User"


class Profile(models.Model):
    user = models.OneToOneField("User", on_delete=models.CASCADE, related_name="profile", primary_key=True, db_column="userId")

    class Meta:
        db_table = "Profile"


class Avatar(models.Model):
    id = models.IntegerField(primary_key=True)
    profile = models.ForeignKey("Profile", on_delete=models.CASCADE, related_name="+", db_column="profileUserId", db_index=False)

    class Meta:
        db_table = "Avatar"
`,
    )
  })

  it('writes a one-column @@id as the field primary key', () => {
    const models = [
      makeModel(
        'ProfileBuilderState2',
        [
          makeField({ name: 'profileBuilderId', type: 'String' }),
          makeField({ name: 'updatedAt', type: 'Int' }),
        ],
        { primaryKey: { name: null, fields: ['profileBuilderId'] } },
      ),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class ProfileBuilderState2(models.Model):
    profile_builder_id = models.TextField(primary_key=True, db_column="profileBuilderId", default=None)
    updated_at = models.IntegerField(db_column="updatedAt")

    class Meta:
        db_table = "ProfileBuilderState2"
`,
    )
  })

  it('leaves out an @@index or @@unique that lists an @ignore field', () => {
    // An @ignore field is absent from the DMMF model but still named by the
    // model's uniqueFields and by the indexes.
    const models = [
      makeModel(
        'RoleAssignment',
        [
          makeField({ name: 'id', type: 'Int', isId: true }),
          makeField({ name: 'userId', type: 'String' }),
          makeField({ name: 'systemRole', type: 'String', dbName: 'system_role' }),
        ],
        {
          dbName: 'role_assignments',
          uniqueFields: [
            ['userId', 'deprecatedOwnerOrgId', 'systemRole'],
            ['userId', 'systemRole'],
          ],
        },
      ),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'RoleAssignment',
        type: 'unique',
        isDefinedOnField: false,
        dbName: 'role_assignments_user_org_role_key',
        fields: [{ name: 'userId' }, { name: 'deprecatedOwnerOrgId' }, { name: 'systemRole' }],
      },
      {
        model: 'RoleAssignment',
        type: 'normal',
        isDefinedOnField: false,
        dbName: 'role_assignments_owner_org_id_idx',
        algorithm: 'Gin',
        fields: [{ name: 'deprecatedOwnerOrgId' }],
      },
      {
        model: 'RoleAssignment',
        type: 'normal',
        isDefinedOnField: false,
        dbName: 'role_assignments_user_idx',
        fields: [{ name: 'userId' }],
      },
    ]

    expect(djangoCode(models, [], indexes)).toBe(
      `from django.db import models


class RoleAssignment(models.Model):
    id = models.IntegerField(primary_key=True)
    user_id = models.TextField(db_column="userId")
    system_role = models.TextField()

    class Meta:
        db_table = "role_assignments"
        constraints = [
            models.UniqueConstraint(fields=["user_id", "system_role"], name="role_assignments_userId_system_role_key"),
        ]
        indexes = [
            models.Index(fields=["user_id"], name="role_assignments_user_idx"),
        ]
`,
    )
  })

  it('renames a field that would hide a module-level name a later line reads', () => {
    const models = [
      makeModel('Organization', [
        makeField({ name: 'id', type: 'String', isId: true, default: { name: 'uuid', args: [] } }),
        makeField({ name: 'models', type: 'String', isList: true }),
        makeField({ name: 'nowMilliseconds', type: 'String', isRequired: false }),
        makeField({ name: 'uuid', type: 'String', default: { name: 'uuid', args: [] } }),
        makeField({ name: 'list', type: 'String', isList: true, default: [] }),
        makeField({ name: 'tags', type: 'String', isList: true, default: [] }),
        makeField({
          name: 'externalId',
          type: 'String',
          nativeType: ['Uuid', []],
          default: { name: 'uuid', args: [] },
        }),
        makeField({ name: 'createdAt', type: 'DateTime', default: { name: 'now', args: [] } }),
        makeField({ name: 'date', type: 'String' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `import uuid
from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


${UTC_DATETIME_FIELD}


def uuid4_str() -> str:
    return str(uuid.uuid4())


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Organization(models.Model):
    id = models.TextField(primary_key=True, default=uuid4_str)
    models_field = ArrayField(models.TextField(), db_column="models")
    now_milliseconds_field = models.TextField(null=True, db_column="nowMilliseconds")
    uuid_field = models.TextField(db_column="uuid", default=uuid4_str)
    list_field = ArrayField(models.TextField(), db_column="list", default=list, db_default=[])
    tags = ArrayField(models.TextField(), default=list, db_default=[])
    external_id = models.UUIDField(db_column="externalId", default=uuid.uuid4)
    created_at = UtcDateTimeField(db_column_type="timestamp(3)", db_column="createdAt", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    date = models.TextField()

    class Meta:
        db_table = "Organization"
`,
    )
  })

  it('PascalCases a snake_case model name and keeps the table verbatim', () => {
    const models = [
      makeModel('order_line_item', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'sku_code', type: 'String' }),
        makeField({ name: 'qty', type: 'Int', default: 1 }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class OrderLineItem(models.Model):
    id = models.AutoField(primary_key=True)
    sku_code = models.TextField()
    qty = models.IntegerField(default=1, db_default=1)

    class Meta:
        db_table = "order_line_item"
`,
    )
  })

  it('writes the literal default of a primary key, as Prisma creates the column with it', () => {
    const models = [
      makeModel('Fixed', [makeField({ name: 'id', type: 'Int', isId: true, default: 1 })]),
      makeModel('SsoConfig', [
        makeField({ name: 'id', type: 'String', isId: true, default: 'sso_config' }),
        makeField({ name: 'enabled', type: 'Boolean', default: false }),
      ]),
      makeModel('Blank', [makeField({ name: 'id', type: 'String', isId: true, default: '' })]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Fixed(models.Model):
    id = models.IntegerField(primary_key=True, default=1, db_default=1)

    class Meta:
        db_table = "Fixed"


class SsoConfig(models.Model):
    id = models.TextField(primary_key=True, default="sso_config", db_default="sso_config")
    enabled = models.BooleanField(default=False, db_default=False)

    class Meta:
        db_table = "SsoConfig"


class Blank(models.Model):
    id = models.TextField(primary_key=True, default="", db_default="")

    class Meta:
        db_table = "Blank"
`,
    )
  })

  it('writes the literal default of a one-column @@id and of a composite key column', () => {
    const models = [
      makeModel('Setting', [makeField({ name: 'key', type: 'String', default: 'main' })], {
        primaryKey: { name: null, fields: ['key'] } as unknown as DMMF.PrimaryKey,
      }),
      makeModel(
        'Membership',
        [
          makeField({ name: 'teamId', type: 'String', default: '' }),
          makeField({ name: 'userId', type: 'Int' }),
        ],
        { primaryKey: { name: null, fields: ['teamId', 'userId'] } as unknown as DMMF.PrimaryKey },
      ),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Setting(models.Model):
    key = models.TextField(primary_key=True, default="main", db_default="main")

    class Meta:
        db_table = "Setting"


class Membership(models.Model):
    pk = models.CompositePrimaryKey("team_id", "user_id")
    team_id = models.TextField(db_column="teamId", default="", db_default="")
    user_id = models.IntegerField(db_column="userId")

    class Meta:
        db_table = "Membership"
`,
    )
  })

  it('writes the literal default of a primary key that is also a foreign key', () => {
    const models = [
      makeModel('Org', [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'profile',
          type: 'OrgProfile',
          kind: 'object',
          relationName: 'OrgProfile',
          isRequired: false,
        }),
      ]),
      makeModel('OrgProfile', [
        makeField({ name: 'orgId', type: 'String', isId: true, default: 'default' }),
        makeField({
          name: 'org',
          type: 'Org',
          kind: 'object',
          relationName: 'OrgProfile',
          relationFromFields: ['orgId'],
          relationToFields: ['id'],
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Org(models.Model):
    id = models.TextField(primary_key=True, default=None)

    class Meta:
        db_table = "Org"


class OrgProfile(models.Model):
    org = models.OneToOneField("Org", on_delete=models.RESTRICT, related_name="profile", primary_key=True, db_column="orgId", default="default", db_default="default")

    class Meta:
        db_table = "OrgProfile"
`,
    )
  })

  it('leaves the function default of a primary key to the database or the generator', () => {
    const models = [
      makeModel('Counter', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
      ]),
      makeModel('Token', [
        makeField({ name: 'id', type: 'String', isId: true, default: { name: 'cuid', args: [] } }),
      ]),
    ]

    const code = djangoCode(models)
    expect(code).toBe(`import cuid  # type: ignore[import-untyped, unused-ignore]
from django.db import models


def cuid_str() -> str:
    return str(cuid.cuid())


class Counter(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Counter"


class Token(models.Model):
    id = models.TextField(primary_key=True, default=cuid_str)

    class Meta:
        db_table = "Token"
`)
  })

  it('escapes keywords used as enum value names with a trailing underscore', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Answer',
        dbName: null,
        values: [
          { name: 'None', dbName: null },
          { name: 'YES', dbName: null },
        ],
      },
    ]
    const models = [
      makeModel('Quiz', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'answer', type: 'Answer', kind: 'enum', default: 'None' }),
      ]),
    ]

    expect(djangoCode(models, enums)).toBe(
      `from django.db import models


class Answer(models.TextChoices):
    None_ = "None"
    YES = "YES"


class Quiz(models.Model):
    id = models.AutoField(primary_key=True)
    answer = models.TextField(choices=Answer.choices, default=Answer.None_, db_default=Answer.None_)

    class Meta:
        db_table = "Quiz"
`,
    )
  })
  it('escapes enum value names Django Choices reserves', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Kind',
        dbName: null,
        values: [
          { name: 'choices', dbName: null },
          { name: 'labels', dbName: null },
          { name: 'values', dbName: null },
          { name: 'names', dbName: null },
          { name: 'mro', dbName: null },
          { name: 'label', dbName: null },
        ],
      },
    ]
    const models = [
      makeModel('Doc', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'kind', type: 'Kind', kind: 'enum', default: 'choices' }),
      ]),
    ]

    expect(djangoCode(models, enums)).toBe(
      `from django.db import models


class Kind(models.TextChoices):
    choices_ = "choices"
    labels_ = "labels"
    values_ = "values"
    names_ = "names"
    mro_ = "mro"
    label = "label"


class Doc(models.Model):
    id = models.AutoField(primary_key=True)
    kind = models.TextField(choices=Kind.choices, default=Kind.choices_, db_default=Kind.choices_)

    class Meta:
        db_table = "Doc"
`,
    )
  })

  it('folds a column name Django rejects into an accepted spelling', () => {
    const models = [
      makeModel('Edge', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'trailing_', type: 'String' }),
        makeField({ name: 'dunder__name', type: 'String' }),
        makeField({ name: 'both__ends_', type: 'String' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Edge(models.Model):
    id = models.AutoField(primary_key=True)
    trailing_field = models.TextField(db_column="trailing_")
    dunder_name = models.TextField(db_column="dunder__name")
    both_ends_field = models.TextField(db_column="both__ends_")

    class Meta:
        db_table = "Edge"
`,
    )
  })

  it('parses Json list default elements and imports Any for them', () => {
    const models = [
      makeModel('Doc', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'bag', type: 'Json', isList: true, default: ['{"a":1}', '[1,2]'] }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.db import models


def doc_bag_default() -> list[Any]:
    return [{"a": 1}, [1, 2]]


class Doc(models.Model):
    id = models.AutoField(primary_key=True)
    bag = ArrayField(models.JSONField(), default=doc_bag_default)

    class Meta:
        db_table = "Doc"
`,
    )
  })

  it('emits Decimal, DateTime, BigInt and Boolean scalar-list default elements', () => {
    const models = [
      makeModel('Inventory', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'decs', type: 'Decimal', isList: true, default: ['1.5'] }),
        makeField({
          name: 'stamps',
          type: 'DateTime',
          isList: true,
          default: ['2020-02-29T23:59:59.999+00:00'],
        }),
        makeField({ name: 'bigs', type: 'BigInt', isList: true, default: ['9007199254740993'] }),
        makeField({ name: 'flags', type: 'Boolean', isList: true, default: [true, false] }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from datetime import datetime
from datetime import timezone as dt_timezone
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


${UTC_DATETIME_FIELD}


def inventory_decs_default() -> list[Decimal]:
    return [Decimal("1.5")]


def inventory_stamps_default() -> list[datetime]:
    return [datetime.fromisoformat("2020-02-29T23:59:59.999+00:00")]


def inventory_bigs_default() -> list[int]:
    return [9007199254740993]


def inventory_flags_default() -> list[bool]:
    return [True, False]


class Inventory(models.Model):
    id = models.AutoField(primary_key=True)
    decs = ArrayField(models.DecimalField(max_digits=65, decimal_places=30), default=inventory_decs_default)
    stamps = ArrayField(UtcDateTimeField(db_column_type="timestamp(3)"), default=inventory_stamps_default)
    bigs = ArrayField(models.BigIntegerField(), default=inventory_bigs_default)
    flags = ArrayField(models.BooleanField(), default=inventory_flags_default)

    class Meta:
        db_table = "Inventory"
`,
    )
  })
  it('steps a through model aside when a model already owns its class name', () => {
    const models = [
      makeModel('Cast', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
      ]),
      makeModel('Actor', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'films',
          type: 'Film',
          kind: 'object',
          isList: true,
          relationName: 'cast',
        }),
      ]),
      makeModel('Film', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'actors',
          type: 'Actor',
          kind: 'object',
          isList: true,
          relationName: 'cast',
        }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class Cast(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Cast"


class Actor(models.Model):
    id = models.AutoField(primary_key=True)
    films: "models.ManyToManyField[Film, CastThrough]" = models.ManyToManyField("Film", through="CastThrough", related_name="actors")

    class Meta:
        db_table = "Actor"


class Film(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Film"


class CastThrough(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Actor", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Film", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_cast"
        indexes = [
            models.Index(fields=["b"]),
        ]
`,
    )
  })

  it('steps a through model aside when an enum already owns its class name', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Cast',
        dbName: null,
        values: [{ name: 'A', dbName: null }],
      },
    ]
    const models = [
      makeModel('Actor', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'films',
          type: 'Film',
          kind: 'object',
          isList: true,
          relationName: 'cast',
        }),
      ]),
      makeModel('Film', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'actors',
          type: 'Actor',
          kind: 'object',
          isList: true,
          relationName: 'cast',
        }),
      ]),
    ]

    expect(djangoCode(models, enums)).toBe(
      `from django.db import models


class Cast(models.TextChoices):
    A = "A"


class Actor(models.Model):
    id = models.AutoField(primary_key=True)
    films: "models.ManyToManyField[Film, CastThrough]" = models.ManyToManyField("Film", through="CastThrough", related_name="actors")

    class Meta:
        db_table = "Actor"


class Film(models.Model):
    id = models.AutoField(primary_key=True)

    class Meta:
        db_table = "Film"


class CastThrough(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Actor", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Film", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_cast"
        indexes = [
            models.Index(fields=["b"]),
        ]
`,
    )
  })

  it('carries index sort order, algorithm and an explicit unique name', () => {
    const models = [
      makeModel(
        'Sorted',
        [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            default: { name: 'autoincrement', args: [] },
          }),
          makeField({ name: 'a', type: 'String' }),
          makeField({ name: 'b', type: 'String' }),
          makeField({ name: 'c', type: 'String' }),
          makeField({ name: 'd', type: 'String' }),
        ],
        { uniqueFields: [['a', 'b']] },
      ),
    ]
    const indexes: DMMF.Index[] = [
      {
        model: 'Sorted',
        type: 'normal',
        isDefinedOnField: false,
        fields: [
          { name: 'a', sortOrder: 'desc' },
          { name: 'b', sortOrder: 'asc' },
        ],
      } as unknown as DMMF.Index,
      {
        model: 'Sorted',
        type: 'normal',
        isDefinedOnField: false,
        algorithm: 'Hash',
        fields: [{ name: 'c' }],
      } as unknown as DMMF.Index,
      {
        model: 'Sorted',
        type: 'normal',
        isDefinedOnField: false,
        algorithm: 'Gin',
        fields: [{ name: 'd' }],
      } as unknown as DMMF.Index,
      {
        model: 'Sorted',
        type: 'unique',
        isDefinedOnField: false,
        dbName: 'custom_unique_name',
        fields: [{ name: 'a' }, { name: 'b' }],
      } as unknown as DMMF.Index,
    ]

    expect(djangoCode(models, undefined, indexes)).toBe(
      `from django.contrib.postgres.indexes import GinIndex, HashIndex
from django.db import models


class Sorted(models.Model):
    id = models.AutoField(primary_key=True)
    a = models.TextField()
    b = models.TextField()
    c = models.TextField()
    d = models.TextField()

    class Meta:
        db_table = "Sorted"
        constraints = [
            models.UniqueConstraint(fields=["a", "b"], name="custom_unique_name"),
        ]
        indexes = [
            models.Index(fields=["-a", "b"]),
            HashIndex(fields=["c"]),
            GinIndex(fields=["d"]),
        ]
`,
    )
  })

  it('steps aside when two field names fold onto one attribute', () => {
    const models = [
      makeModel('M', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'value_', type: 'String' }),
        makeField({ name: 'value_field', type: 'String' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class M(models.Model):
    id = models.AutoField(primary_key=True)
    value_field = models.TextField(db_column="value_")
    value_field_2 = models.TextField(db_column="value_field")

    class Meta:
        db_table = "M"
`,
    )
  })

  it('gives each model its own default helper when the names would collide', () => {
    const models = [
      makeModel('Foo', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'barBaz', type: 'Json', default: '{"a":1}' }),
      ]),
      makeModel('FooBar', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'baz', type: 'Json', default: '{"b":2}' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from typing import Any

from django.db import models


def foo_bar_baz_default() -> dict[str, Any]:
    return {"a": 1}


def foo_bar_baz_default_2() -> dict[str, Any]:
    return {"b": 2}


class Foo(models.Model):
    id = models.AutoField(primary_key=True)
    bar_baz = models.JSONField(db_column="barBaz", default=foo_bar_baz_default)

    class Meta:
        db_table = "Foo"


class FooBar(models.Model):
    id = models.AutoField(primary_key=True)
    baz = models.JSONField(default=foo_bar_baz_default_2)

    class Meta:
        db_table = "FooBar"
`,
    )
  })

  it('maps an enum list default to its TextChoices members', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'V',
        dbName: null,
        values: [
          { name: 'PUBLIC', dbName: 'public' },
          { name: 'PRIVATE', dbName: 'private' },
        ],
      },
    ]
    const models = [
      makeModel('B', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'vs',
          type: 'V',
          kind: 'enum',
          isList: true,
          default: ['PUBLIC', 'PRIVATE'],
        }),
      ]),
    ]

    expect(djangoCode(models, enums)).toBe(
      `from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


${ENUM_ARRAY_FIELD}


def b_vs_default() -> list[str]:
    return [V.PUBLIC, V.PRIVATE]


class V(models.TextChoices):
    PUBLIC = "public"
    PRIVATE = "private"


class B(models.Model):
    id = models.AutoField(primary_key=True)
    vs = EnumArrayField(models.TextField(choices=V.choices), db_enum="\\"V\\"", default=b_vs_default)

    class Meta:
        db_table = "B"
`,
    )
  })

  it('decodes a base64 Bytes default into a bytes literal', () => {
    const models = [
      makeModel('B', [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'raw', type: 'Bytes', default: 'AQID' }),
      ]),
    ]

    expect(djangoCode(models)).toBe(
      `from django.db import models


class B(models.Model):
    id = models.AutoField(primary_key=True)
    raw = models.BinaryField(default=b"\\x01\\x02\\x03")

    class Meta:
        db_table = "B"
`,
    )
  })
})

describe('djangoCode on what Django refuses', () => {
  const djangoFor = (schema: string) => {
    const result = getDMMF({
      datamodel: [['schema.prisma', `datasource db {\n  provider = "postgresql"\n}\n${schema}`]],
    })
    const { models, enums, indexes } = datamodelOf(result)
    return djangoCode(models, enums, indexes)
  }

  // typebot's RuntimeMediaIdCache: the relation is optional, its key is not, and the key is part
  // of the composite primary key, which models.E042 refuses to hold a null=True field.
  it('makes a ForeignKey nullable as its key is, not as the relation is', () => {
    const code = djangoFor(`
model PublicTypebot {
  id     String                @id
  caches RuntimeMediaIdCache[]
}

model RuntimeMediaIdCache {
  provider        String
  url             String
  publicTypebot   PublicTypebot? @relation(fields: [publicTypebotId], references: [id], onDelete: Cascade)
  publicTypebotId String

  @@unique([publicTypebotId, provider, url])
}

model Credential {
  id     Int             @id
  caches CalendarCache[]
}

model CalendarCache {
  credentialId Int
  key          String
  credential   Credential? @relation(fields: [credentialId], references: [id])

  @@id([credentialId, key])
}
`)
    // Prisma's implicit action follows the key too: Restrict, not SetNull, over a required column.
    expect(code).toBe(`from django.db import models


class PublicTypebot(models.Model):
    id = models.TextField(primary_key=True, default=None)

    class Meta:
        db_table = "PublicTypebot"


class RuntimeMediaIdCache(models.Model):
    pk = models.CompositePrimaryKey("public_typebot_id", "provider", "url")
    provider = models.TextField()
    url = models.TextField()
    public_typebot = models.ForeignKey("PublicTypebot", on_delete=models.CASCADE, related_name="caches", db_column="publicTypebotId", db_index=False)

    class Meta:
        db_table = "RuntimeMediaIdCache"
        constraints = [
            models.UniqueConstraint(fields=["public_typebot", "provider", "url"], name="RuntimeMediaIdCache_publicTypebotId_provider_url_key"),
        ]


class Credential(models.Model):
    id = models.IntegerField(primary_key=True)

    class Meta:
        db_table = "Credential"


class CalendarCache(models.Model):
    pk = models.CompositePrimaryKey("credential_id", "key")
    credential = models.ForeignKey("Credential", on_delete=models.RESTRICT, related_name="caches", db_column="credentialId", db_index=False)
    key = models.TextField()

    class Meta:
        db_table = "CalendarCache"
`)
  })

  // TextChoices is a str: a member named `replace` assigns a string over str.replace, which mypy
  // --strict refuses.
  it('steps an enum member aside from a method of str, keeping the value stored', () => {
    const code = djangoFor(`
enum Mode {
  replace
  center
  plain
}

model Script {
  id   Int  @id
  mode Mode @default(replace)
}
`)
    expect(code).toBe(`from django.db import models


class Mode(models.TextChoices):
    replace_ = "replace"
    center_ = "center"
    plain = "plain"


class Script(models.Model):
    id = models.IntegerField(primary_key=True)
    mode = models.TextField(choices=Mode.choices, default=Mode.replace_, db_default=Mode.replace_)

    class Meta:
        db_table = "Script"
`)
  })

  // postiz's mastra_messages: the map: names are too long for Django, so both indexes would be
  // given one derived name (models.E029).
  it('writes once two indexes that differ only in a name Django cannot take', () => {
    const code = djangoFor(`
model mastra_messages {
  id        String   @id
  thread_id String
  createdAt DateTime

  @@index([thread_id, createdAt(sort: Desc)], map: "public_mastra_messages_thread_id_createdat_idx")
  @@index([thread_id, createdAt(sort: Desc)], map: "mastra_messages_thread_id_createdat_idx")
}
`)
    expect(code).toBe(`from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.utils import timezone


${UTC_DATETIME_FIELD}


class MastraMessages(models.Model):
    id = models.TextField(primary_key=True, default=None)
    thread_id = models.TextField()
    created_at = UtcDateTimeField(db_column_type="timestamp(3)", db_column="createdAt")

    class Meta:
        db_table = "mastra_messages"
        indexes = [
            models.Index(fields=["thread_id", "-created_at"]),
        ]
`)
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
    expect(djangoCode(models, enums, indexes)).toBe(`from django.db import models


class Tone(models.TextChoices):
    """How loud."""

    CALM = "CALM"


class User(models.Model):
    """A person.

    Says \\"\\"" and \\\\ and ends with a quote\\"
    """

    id = models.IntegerField(primary_key=True)
    """The key."""
    name = models.TextField()
    tone = models.TextField(choices=Tone.choices)

    class Meta:
        db_table = "User"


class Post(models.Model):
    id = models.IntegerField(primary_key=True)
    author = models.ForeignKey("User", on_delete=models.RESTRICT, related_name="posts", db_column="authorId", db_index=False)
    """Who wrote it."""

    class Meta:
        db_table = "Post"
`)
  })
})

describe('djangoCode on what PostgreSQL types differently', () => {
  const djangoFor = (schema: string, provider = 'postgresql') => {
    const source = `datasource db {\n  provider = "${provider}"\n}\n${schema}`
    const result = getDMMF({ datamodel: [['schema.prisma', source]] })
    const { models, enums, indexes } = datamodelOf(result)
    return djangoCode(models, enums, indexes, provider, source)
  }

  // A notes.metadata column: psycopg 3 loads a json column itself, and JSONField.from_db_value would
  // pass the dict to json.loads.
  it('declares a @db.Json column with a field that keeps what psycopg loaded', () => {
    const code = djangoFor(`
model Note {
  id       Int   @id @default(autoincrement())
  metadata Json? @db.Json
  data     Json  @db.JsonB
  tags     Json[] @db.Json
}
`)

    expect(code).toBe(`import json
from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.core.exceptions import FieldError
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models import functions as db_functions


class PlainJSONField(models.JSONField):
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
        ]


class PlainJSONArrayField(ArrayField):  # type: ignore[type-arg]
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
        return value


class Note(models.Model):
    id = models.AutoField(primary_key=True)
    metadata = PlainJSONField(null=True)
    data = models.JSONField()
    tags = PlainJSONArrayField(PlainJSONField())

    class Meta:
        db_table = "Note"
`)
  })

  it('declares no PlainJSONArrayField for a schema with no Json[] @db.Json list', () => {
    const code = djangoFor(`
model Note {
  id       Int  @id @default(autoincrement())
  metadata Json @db.Json
  tags     Json[]
}
`)

    expect(code).toBe(`import json
from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.core.exceptions import FieldError
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models import functions as db_functions


class PlainJSONField(models.JSONField):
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
        ]


class Note(models.Model):
    id = models.AutoField(primary_key=True)
    metadata = PlainJSONField()
    tags = ArrayField(models.JSONField())

    class Meta:
        db_table = "Note"
`)
  })

  it('keeps a plain JSONField for @db.Json on MySQL, whose driver returns the text', () => {
    const code = djangoFor(
      `
model Note {
  id       Int   @id @default(autoincrement())
  metadata Json? @db.Json
}
`,
      'mysql',
    )

    expect(code).toBe(`from django.db import models


class Note(models.Model):
    id = models.AutoField(primary_key=True)
    metadata = models.JSONField(null=True)

    class Meta:
        db_table = "Note"
`)
  })

  // Cal.com's App.categories: PostgreSQL has no implicit cast from text[] to "AppCategories"[], and
  // psycopg knows no loader for the enum's array.
  it('binds and reads an enum list as the array of the enum type', () => {
    const code = djangoFor(`
enum AppCategories {
  calendar
  messaging
  other
}

model App {
  slug       String          @id
  categories AppCategories[]
}
`)

    expect(code).toBe(`from typing import Any

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper


${ENUM_ARRAY_FIELD}


class AppCategories(models.TextChoices):
    calendar = "calendar"
    messaging = "messaging"
    other = "other"


class App(models.Model):
    slug = models.TextField(primary_key=True, default=None)
    categories = EnumArrayField(models.TextField(choices=AppCategories.choices), db_enum="\\"AppCategories\\"")

    class Meta:
        db_table = "App"
`)
  })

  it('names the enum type by its @@map and its @@schema', () => {
    const source = `datasource db {
  provider = "postgresql"
  schemas  = ["public", "auth"]
}

enum Role {
  ADMIN
  MEMBER

  @@map("user_role")
  @@schema("auth")
}

enum Scope {
  READ
  WRITE

  @@schema("public")
}

model User {
  id     Int     @id
  roles  Role[]  @default([MEMBER])
  scopes Scope[]
  role   Role

  @@schema("public")
}
`
    const result = getDMMF({ datamodel: [['schema.prisma', source]] })
    const { models, enums, indexes } = datamodelOf(result)
    const code = djangoCode(models, enums, indexes, 'postgresql', source)

    expect(code.slice(code.indexOf('def user_roles_default')))
      .toBe(`def user_roles_default() -> list[str]:
    return [Role.MEMBER]


class Role(models.TextChoices):
    ADMIN = "ADMIN"
    MEMBER = "MEMBER"


class Scope(models.TextChoices):
    READ = "READ"
    WRITE = "WRITE"


class User(models.Model):
    id = models.IntegerField(primary_key=True)
    roles = EnumArrayField(models.TextField(choices=Role.choices), db_enum="\\"auth\\".\\"user_role\\"", default=user_roles_default)
    scopes = EnumArrayField(models.TextField(choices=Scope.choices), db_enum="\\"public\\".\\"Scope\\"")
    role = models.TextField(choices=Role.choices)

    class Meta:
        db_table = "User"
`)
  })

  // django-taggit's taggit_tag as `prisma db pull` writes it up: Django creates a
  // varchar_pattern_ops index of that name for each unique CharField by itself.
  it('leaves out the _like index Django creates for a unique string column', () => {
    const code = djangoFor(`
model taggit_tag {
  id   Int    @id @default(autoincrement())
  name String @unique @db.VarChar(100)
  slug String @unique @db.VarChar(100)

  @@index([name(ops: raw("varchar_pattern_ops"))], map: "taggit_tag_name_58eb2ed9_like")
  @@index([slug(ops: raw("varchar_pattern_ops"))], map: "taggit_tag_slug_6be58b2c_like")
}
`)

    expect(code).toBe(`from django.db import models


class TaggitTag(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=100, unique=True)
    slug = models.CharField(max_length=100, unique=True)

    class Meta:
        db_table = "taggit_tag"
`)
  })

  // Past PostgreSQL's 63 characters Django cuts the table and the column to 24 each.
  it('leaves out a _like index whose name Django had to shorten', () => {
    const code = djangoFor(`
model organization_membership_invitation {
  id               Int    @id @default(autoincrement())
  invitation_token String @unique @db.VarChar(64)
  url_path         String @unique

  @@index([invitation_token], map: "organization_membership__invitation_token_7b4c1edf_like")
  @@index([url_path], map: "organization_membership_invitation_url_path_2b9c6064_like")
}
`)

    expect(code).toBe(`from django.db import models


class OrganizationMembershipInvitation(models.Model):
    id = models.AutoField(primary_key=True)
    invitation_token = models.CharField(max_length=64, unique=True)
    url_path = models.TextField(unique=True)

    class Meta:
        db_table = "organization_membership_invitation"
`)
  })

  it('leaves out the _like index of a string primary key and of a one-to-one key', () => {
    const code = djangoFor(`
model Account {
  id      String   @id @map("code")
  profile Profile?

  @@index([id], map: "acct_code_32022487_like", type: BTree)
  @@map("acct")
}

model Profile {
  id        Int     @id @default(autoincrement())
  userCode  String  @unique @map("user_code")
  account   Account @relation(fields: [userCode], references: [id])

  @@index([userCode], map: "profile_user_code_7d8486b6_like")
  @@map("profile")
}
`)

    expect(code).toBe(`from django.db import models


class Account(models.Model):
    id = models.TextField(primary_key=True, db_column="code", default=None)

    class Meta:
        db_table = "acct"


class Profile(models.Model):
    id = models.AutoField(primary_key=True)
    account = models.OneToOneField("Account", on_delete=models.RESTRICT, related_name="profile", db_column="user_code")

    class Meta:
        db_table = "profile"
`)
  })

  it('keeps an index that only resembles the _like index of Django', () => {
    const code = djangoFor(`
model tag {
  id    Int    @id @default(autoincrement())
  code  String @unique
  label String
  count Int    @unique

  @@index([code], map: "tag_code_00000000_like")
  @@index([label], map: "tag_label_ecc010d4_like")
  @@index([label, code], map: "tag_code_c617073f_like")
  @@index([count], map: "tag_count_4035f2b1_like")
}
`)

    expect(code).toBe(`from django.db import models


class Tag(models.Model):
    id = models.AutoField(primary_key=True)
    code = models.TextField(unique=True)
    label = models.TextField()
    count = models.IntegerField(unique=True)

    class Meta:
        db_table = "tag"
        indexes = [
            models.Index(fields=["code"], name="tag_code_00000000_like"),
            models.Index(fields=["label"], name="tag_label_ecc010d4_like"),
            models.Index(fields=["label", "code"]),
            models.Index(fields=["count"], name="tag_count_4035f2b1_like"),
        ]
`)
  })

  it('keeps the index of that name on MySQL, where Django creates none', () => {
    const code = djangoFor(
      `
model taggit_tag {
  id   Int    @id @default(autoincrement())
  name String @unique @db.VarChar(100)

  @@index([name], map: "taggit_tag_name_58eb2ed9_like")
}
`,
      'mysql',
    )

    expect(code).toBe(`from django.db import models


class TaggitTag(models.Model):
    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=100, unique=True)

    class Meta:
        db_table = "taggit_tag"
        indexes = [
            models.Index(fields=["name"], name="taggit_tag_name_58eb2ed9_like"),
        ]
`)
  })
})

describe('views', () => {
  // A `view` is the database's own, and Prisma Migrate creates neither
  // it nor a foreign key to or from it, so neither `migrate` nor Django's delete collector may act on it.
  it('marks a view unmanaged and neither enforces nor constrains a relation to or from it', () => {
    const schema = `datasource db {
  provider = "postgresql"
}

generator client {
  provider        = "prisma-client"
  previewFeatures = ["views"]
}

model User {
  id   Int       @id
  stat UserStat?
}

view UserStat {
  userId Int     @unique
  posts  Int
  user   User    @relation(fields: [userId], references: [id])
  badges Badge[]
}

model Badge {
  id     Int      @id
  statId Int
  stat   UserStat @relation(fields: [statId], references: [userId])
}
`
    const result = getDMMF({ datamodel: [['schema.prisma', schema]] })
    const { models, enums, indexes } = datamodelOf(result)

    expect(djangoCode(models, enums, indexes, 'postgresql', schema)).toBe(
      `from django.db import models


class User(models.Model):
    id = models.IntegerField(primary_key=True)

    class Meta:
        db_table = "User"


class Badge(models.Model):
    id = models.IntegerField(primary_key=True)
    stat = models.ForeignKey("UserStat", on_delete=models.RESTRICT, related_name="badges", db_column="statId", db_index=False, db_constraint=False)

    class Meta:
        db_table = "Badge"


class UserStat(models.Model):
    user = models.OneToOneField("User", on_delete=models.DO_NOTHING, related_name="stat", primary_key=True, db_column="userId", db_constraint=False)
    posts = models.IntegerField()

    class Meta:
        db_table = "UserStat"
        managed = False
`,
    )
  })
})

describe('operator classes', () => {
  function opsDjango(models: string, provider = 'postgresql') {
    const source = `datasource db {
  provider = "${provider}"
}
${models}`
    const {
      models: dmmfModels,
      enums,
      indexes,
    } = datamodelOf(getDMMF({ datamodel: [['schema.prisma', source]] }))
    return djangoCode(dmmfModels, enums, indexes, provider, source)
  }

  // Django makes a varchar_pattern_ops twin of an indexed string column for LIKE; prisma db pull
  // writes it as an @@index with ops, which has to stay an index on that class, not a second plain
  // one.
  it('declares an index on an operator class with opclasses', () => {
    const code = opsDjango(`
model t {
  id    Int    @id
  slug  String @db.VarChar(50)
  title String
  data  Json

  @@index([slug], map: "t_slug_1234abcd")
  @@index([slug(ops: raw("varchar_pattern_ops"))], map: "t_slug_1234abcd_like")
  @@index([data(ops: JsonbPathOps)], type: Gin)
  @@index([id(sort: Desc), title(ops: raw("text_pattern_ops"))], map: "t_id_title_a_name_far_over_thirty")
  @@index([title(sort: Desc, ops: raw("text_pattern_ops"))], map: "t_title_like_a_name_far_over_thirty")
}
`)
    expect(code).toBe(`from django.contrib.postgres.indexes import GinIndex
from django.db import models


class T(models.Model):
    id = models.IntegerField(primary_key=True)
    slug = models.CharField(max_length=50)
    title = models.TextField()
    data = models.JSONField()

    class Meta:
        db_table = "t"
        indexes = [
            models.Index(fields=["slug"], name="t_slug_1234abcd"),
            models.Index(fields=["slug"], name="t_slug_1234abcd_like", opclasses=["varchar_pattern_ops"]),
            GinIndex(fields=["data"], name="t_data_idx", opclasses=["jsonb_path_ops"]),
            models.Index(fields=["-title"], name="t_title_idx", opclasses=["text_pattern_ops"]),
        ]
        # The index "t_id_title_a_name_far_over_thirty" on ("id", "title") is left out: only some of its fields have an operator class,
        # and Index.opclasses takes one per field, so it is left to a migration (e.g. RunSQL).
`)
  })

  it('does not take the name of the _like index Django makes, nor one another index has, and leaves a mixed index out', () => {
    const code = opsDjango(`
model t {
  id    Int    @id
  slug  String @unique
  title String
  n     Int

  @@index([title(ops: raw("text_pattern_ops"))], map: "t_slug_779dc315_like")
  @@index([n, title(ops: raw("text_pattern_ops"))], map: "t_n_title")
  @@index([title(ops: raw("gin_trgm_ops"))], type: Gin)
}
`)
    expect(code).toBe(`from django.contrib.postgres.indexes import GinIndex
from django.db import models


class T(models.Model):
    id = models.IntegerField(primary_key=True)
    slug = models.TextField(unique=True)
    title = models.TextField()
    n = models.IntegerField()

    class Meta:
        db_table = "t"
        indexes = [
            models.Index(fields=["title"], name="t_title_idx", opclasses=["text_pattern_ops"]),
            GinIndex(fields=["title"], name="t_title_idx_2", opclasses=["gin_trgm_ops"]),
        ]
        # The index "t_n_title" on ("n", "title") is left out: only some of its fields have an operator class,
        # and Index.opclasses takes one per field, so it is left to a migration (e.g. RunSQL).
`)
    // Prisma's name for the Gin index is the one just made, so it takes the next free one.
  })

  it('cuts a name Django refuses to 21 code points and a sha256 digest', () => {
    const code = opsDjango(`
model AVeryLongModelNameIndeed {
  id    Int    @id
  title String

  @@index([title(ops: raw("text_pattern_ops"))])
}
`)
    expect(code).toBe(`from django.db import models


class AVeryLongModelNameIndeed(models.Model):
    id = models.IntegerField(primary_key=True)
    title = models.TextField()

    class Meta:
        db_table = "AVeryLongModelNameIndeed"
        indexes = [
            models.Index(fields=["title"], name="AVeryLongModelNameInd_1b19d1ca", opclasses=["text_pattern_ops"]),
        ]
`)
  })

  it('leaves the operator class out on a database other than PostgreSQL', () => {
    const code = opsDjango(
      `
model t {
  id   Int    @id
  slug String

  @@index([slug(ops: raw("varchar_pattern_ops"))], map: "t_slug_like")
}
`,
      'sqlite',
    )
    expect(code).toBe(`from django.db import models


class T(models.Model):
    id = models.IntegerField(primary_key=True)
    slug = models.TextField()

    class Meta:
        db_table = "t"
        indexes = [
            models.Index(fields=["slug"], name="t_slug_like"),
        ]
`)
  })
})

describe('partial indexes', () => {
  function partialDjango(models: string) {
    const source = `datasource db {
  provider = "postgresql"
}

generator client {
  provider        = "prisma-client"
  previewFeatures = ["partialIndexes"]
}
${models}`
    const result = getDMMF({ datamodel: [['schema.prisma', source]] })
    const { models: dmmfModels, enums, indexes } = datamodelOf(result)
    return djangoCode(dmmfModels, enums, indexes, 'postgresql', source)
  }

  it('keeps a plain @unique beside a partial unique on the same field, and no key as a partial index', () => {
    const code = partialDjango(`
model A {
  id    Int    @id
  email String @unique

  @@unique([email], where: raw("alive"), map: "a_email_alive")
  @@index([id], where: raw("id > 0"))
}
`)
    expect(code).toBe(`from django.db import models


class A(models.Model):
    id = models.IntegerField(primary_key=True)
    email = models.TextField(unique=True)

    class Meta:
        db_table = "A"
        # The partial unique index "a_email_alive" on ("email") WHERE (alive) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
        # The partial index "A_id_idx" on ("id") WHERE (id > 0) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
`)
    expect(code.split('The partial index "A_id_idx"')).toHaveLength(2)
  })

  it('names a partial index as Prisma Migrate does, cut to the identifier limit', () => {
    const code = partialDjango(`
model AVeryLongModelNameThatGoesOnAndOnAndOnForever {
  id                              Int @id
  keyOfTheModelThatGoesOn Int

  @@index([keyOfTheModelThatGoesOn], where: raw("id > 0"))
}
`)
    expect(code).toBe(`from django.db import models


class AVeryLongModelNameThatGoesOnAndOnAndOnForever(models.Model):
    id = models.IntegerField(primary_key=True)
    key_of_the_model_that_goes_on = models.IntegerField(db_column="keyOfTheModelThatGoesOn")

    class Meta:
        db_table = "AVeryLongModelNameThatGoesOnAndOnAndOnForever"
        # The partial index "AVeryLongModelNameThatGoesOnAndOnAndOnForever_keyOfTheModel_idx" on ("keyOfTheModelThatGoesOn") WHERE (id > 0) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
`)
  })

  // Django's condition= takes a Q, not SQL: written as a plain index or constraint a partial one
  // would hold every row, so it is left out and named in a comment for a migration to create.
  it('leaves a partial index out with a comment, and keeps one that holds every row', () => {
    const code = partialDjango(`
model Account {
  id        Int       @id
  email     String    @unique(where: raw("deleted_at IS NULL"))
  handle    String    @map("user_handle")
  alive     Boolean
  n         Int
  tags      String[]
  deletedAt Int?      @map("deleted_at")

  @@unique([handle], where: raw("alive"))
  @@unique([n, handle], where: { alive: true }, map: "account_n_alive")
  @@index([alive], where: { alive: true })
  @@index([tags], type: Gin, where: raw("deleted_at IS NULL"))
  @@index([n])
}
`)

    expect(code).toBe(`from django.contrib.postgres.fields import ArrayField
from django.db import models


class Account(models.Model):
    id = models.IntegerField(primary_key=True)
    email = models.TextField()
    handle = models.TextField(db_column="user_handle")
    alive = models.BooleanField()
    n = models.IntegerField()
    tags = ArrayField(models.TextField())
    deleted_at = models.IntegerField(null=True)

    class Meta:
        db_table = "Account"
        # The partial unique index "Account_email_key" on ("email") WHERE (deleted_at IS NULL) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
        # The partial unique index "Account_user_handle_key" on ("user_handle") WHERE (alive) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
        # The partial unique index "account_n_alive" on ("n", "user_handle") WHERE ("alive" = true) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
        indexes = [
            models.Index(fields=["n"]),
        ]
        # The partial index "Account_alive_idx" on ("alive") WHERE ("alive" = true) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
        # The partial index "Account_tags_idx" on ("tags") WHERE (deleted_at IS NULL) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
`)
  })

  it('keeps the name of a unique constraint beside a partial one over the same fields', () => {
    const code = partialDjango(`
model Account {
  id    Int     @id
  email String
  alive Boolean

  @@unique([email], where: raw("alive"), map: "account_email_alive")
  @@unique([email], map: "account_email")
}
`)

    expect(code).toBe(`from django.db import models


class Account(models.Model):
    id = models.IntegerField(primary_key=True)
    email = models.TextField()
    alive = models.BooleanField()

    class Meta:
        db_table = "Account"
        constraints = [
            models.UniqueConstraint(fields=["email"], name="account_email"),
        ]
        # The partial unique index "account_email_alive" on ("email") WHERE (alive) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
`)
  })

  it('reads a raw condition that spans lines as one line of the comment', () => {
    const code = partialDjango(`
model Account {
  id    Int     @id
  n     Int
  alive Boolean

  @@index([n], where: raw("alive\\n  AND n > 0"))
}
`)

    expect(code.slice(code.indexOf('    class Meta:'))).toBe(`    class Meta:
        db_table = "Account"
        # The partial index "Account_n_idx" on ("n") WHERE (alive AND n > 0) is left out:
        # Django's condition= takes a Q, not SQL, so it is left to a migration (e.g. RunSQL).
`)
  })
})

// An enum list is read back through a text cast the RETURNING of a db_default skips.
describe('an empty list default', () => {
  it('writes the DEFAULT of a scalar list but not of an enum list', () => {
    const { models, enums } = datamodelOf(
      getDMMF({
        datamodel: [
          [
            'schema.prisma',
            `datasource db {
  provider = "postgresql"
}

enum Role {
  ADMIN
  USER
}

model Account {
  id    Int      @id
  tags  String[] @default([])
  roles Role[]   @default([])
}`,
          ],
        ],
      }),
    )
    expect(
      djangoCode(models, enums)
        .split('\n')
        .filter((line) => / = (Enum)?ArrayField\(/u.test(line)),
    ).toStrictEqual([
      '    tags = ArrayField(models.TextField(), default=list, db_default=[])',
      '    roles = EnumArrayField(models.TextField(choices=Role.choices), db_enum="\\"Role\\"", default=list)',
    ])
  })
})

// Django reads a db_default column back through INSERT ... RETURNING, which skips select_format:
// a plain column takes db_default, one read through a custom select_format or from_db_value (or a
// list psycopg cannot load) keeps Python's default only.
describe('a literal default on a column read back through RETURNING', () => {
  const defaultLines = (source: string, provider = 'postgresql') => {
    const { models, enums } = datamodelOf(getDMMF({ datamodel: [['schema.prisma', source]] }))
    return djangoCode(models, enums, undefined, provider)
      .split('\n')
      .filter((line) => /[( ]default=/u.test(line))
  }

  it('writes the DEFAULT of a plain column and its list', () => {
    expect(
      defaultLines(`datasource db {
  provider = "postgresql"
}

enum Role {
  ADMIN
  USER
}

model Plain {
  id     Int       @id
  text   String    @default("a")
  name   String    @default("b") @db.VarChar(10)
  code   String    @default("c") @db.Char(2)
  small  Int       @default(1) @db.SmallInt
  count  Int       @default(2)
  big    BigInt    @default(3)
  ratio  Float     @default(1.5)
  price  Decimal   @default(2.5) @db.Decimal(10, 2)
  ok     Boolean   @default(true)
  role   Role      @default(USER)
  texts  String[]  @default([])
  names  String[]  @default([]) @db.VarChar(10)
  counts Int[]     @default([])
  ratios Float[]   @default([])
  prices Decimal[] @default([])
  oks    Boolean[] @default([])
}`),
    ).toStrictEqual([
      '    text = models.TextField(default="a", db_default="a")',
      '    name = models.CharField(max_length=10, default="b", db_default="b")',
      '    code = NativeCharField(max_length=2, db_column_type="char(2)", default="c", db_default="c")',
      '    small = models.SmallIntegerField(default=1, db_default=1)',
      '    count = models.IntegerField(default=2, db_default=2)',
      '    big = models.BigIntegerField(default=3, db_default=3)',
      '    ratio = models.FloatField(default=1.5, db_default=1.5)',
      '    price = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("2.5"), db_default=Decimal("2.5"))',
      '    ok = models.BooleanField(default=True, db_default=True)',
      '    role = models.TextField(choices=Role.choices, default=Role.USER, db_default=Role.USER)',
      '    texts = ArrayField(models.TextField(), default=list, db_default=[])',
      '    names = ArrayField(models.CharField(max_length=10), default=list, db_default=[])',
      '    counts = ArrayField(models.IntegerField(), default=list, db_default=[])',
      '    ratios = ArrayField(models.FloatField(), default=list, db_default=[])',
      '    prices = ArrayField(models.DecimalField(max_digits=65, decimal_places=30), default=list, db_default=[])',
      '    oks = ArrayField(models.BooleanField(), default=list, db_default=[])',
    ])
  })

  it('keeps default= only on citext, bit, varbit, xml and money columns and their lists', () => {
    expect(
      defaultLines(`datasource db {
  provider = "postgresql"
}

model Custom {
  id      Int       @id
  handle  String    @default("a") @db.Citext
  flag    String    @default("1") @db.Bit(1)
  bits    String    @default("10") @db.VarBit
  doc     String    @default("<a/>") @db.Xml
  balance Decimal   @default(0) @db.Money
  handles String[]  @default([]) @db.Citext
  flags   String[]  @default([]) @db.Bit(1)
  varbits String[]  @default([]) @db.VarBit
  docs    String[]  @default([]) @db.Xml
  wallets Decimal[] @default([]) @db.Money
}`),
    ).toStrictEqual([
      '    handle = NativeTextField(db_column_type="citext", default="a")',
      '    flag = NativeTextField(db_column_type="bit(1)", default="1")',
      '    bits = NativeTextField(db_column_type="varbit", default="10")',
      '    doc = NativeTextField(db_column_type="xml", default="<a/>")',
      '    balance = MoneyField(max_digits=65, decimal_places=30, default=Decimal("0"))',
      '    handles = ArrayField(NativeTextField(db_column_type="citext"), default=list)',
      '    flags = ArrayField(NativeTextField(db_column_type="bit(1)"), default=list)',
      '    varbits = ArrayField(NativeTextField(db_column_type="varbit"), default=list)',
      '    docs = ArrayField(NativeTextField(db_column_type="xml"), default=list)',
      '    wallets = ArrayField(models.DecimalField(max_digits=65, decimal_places=30), default=list)',
    ])
  })

  it('keeps default= only on a MySQL Boolean @db.Bit(1)', () => {
    expect(
      defaultLines(
        `datasource db {
  provider = "mysql"
}

model Flag {
  id     Int     @id
  active Boolean @default(true) @db.Bit(1)
  ok     Boolean @default(false)
}`,
        'mysql',
      ),
    ).toStrictEqual([
      '    active = BitBooleanField(default=True)',
      '    ok = models.BooleanField(default=False, db_default=False)',
    ])
  })
})
