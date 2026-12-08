import { Faker, allLocales } from '@faker-js/faker'
import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import type { GetDMMFError } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { dateBetween, makeFieldValue, nativeTypeOf } from './values.js'

const SCHEMA = `
datasource db {
  provider = "postgresql"
}

enum Role {
  ADMIN
  VIEWER
}

model Sample {
  id        String   @id @default(uuid(7))
  legacy    String   @default(cuid())
  modern    String   @default(cuid(2))
  short     String   @default(nanoid(8))
  sortable  String   @default(ulid())
  seq       BigInt   @default(autoincrement())
  email     String   @unique
  name      String
  nickname  String   @db.VarChar(6)
  age       Int?     @db.SmallInt
  qty       Int
  price     Decimal  @db.Decimal(6, 2)
  ratio     Float
  role      Role     @default(VIEWER)
  tags      String[]
  flags     Boolean
  createdAt DateTime @default(now())
  born      DateTime @db.Date
  meta      Json
  blob      Bytes
  key       String   @db.Uuid
}
`

// Every field name the generator reads something into, plus the numeric names with a natural range.
const NAMED_SCHEMA = `
datasource db {
  provider = "postgresql"
}

model Named {
  id           Int      @id
  mail         String
  email_address String
  fullName     String
  display_name String
  username     String
  handle       String
  firstName    String
  given_name   String
  lastName     String
  surname      String
  title        String
  headline     String
  description  String
  body         String
  bio          String
  website      String
  link         String
  avatar       String
  imageUrl     String
  phone        String
  mobileNumber String
  address      String
  street       String
  city         String
  country      String
  prefecture   String
  zip          String
  postal_code  String
  slug         String
  sku          String
  promo_code   String
  password     String
  ip           String
  color        String
  colour       String
  company      String
  organisation String
  label        String
  category     String
  currency     String
  token        String
  apiKey       String
  guid         String
  whatever     String
  year         Int
  quantity     Int
  rating       Int
  stars        Int
  total        Int
  small        Int      @db.SmallInt
  count        Int
  lat          Float
  longitude    Float
  fee          Float
  weight       Float
  balance      Decimal  @db.Decimal(4, 1)
  loose        Decimal
  big          BigInt
  at           DateTime @db.Time(0)
  stamp        DateTime @default(now())
  roles        Role[]
  nums         Int[]
  maybe        String?
  maybeList    String[]
}

enum Role {
  ADMIN
  VIEWER
}
`

const MYSQL_SCHEMA = `
datasource db {
  provider = "mysql"
}

model Narrow {
  id    Int @id
  level Int @db.TinyInt
}
`

function fields(schema = SCHEMA) {
  const result: DMMF.Document | GetDMMFError = getDMMF({ datamodel: [['schema.prisma', schema]] })
  if ('type' in result) throw new Error(result.error.message)
  const model = result.datamodel.models[0]
  if (model === undefined) throw new Error('model expected')
  return new Map(model.fields.map((f) => [f.name, f] as const))
}

const FIELDS = fields()
const NAMED = fields(NAMED_SCHEMA)
const NARROW = fields(MYSQL_SCHEMA)
const BOUNDS = {
  nullRate: 0,
  dates: { from: new Date('2025-01-01T00:00:00.000Z'), to: new Date('2025-12-31T23:59:59.999Z') },
}

function field(name: string) {
  const found = FIELDS.get(name)
  if (found === undefined) throw new Error(`no field ${name}`)
  return found
}

function faker(seed = 1) {
  const instance = new Faker({ locale: [allLocales.en, allLocales.base] })
  instance.seed(seed)
  return instance
}

function named(name: string, from = NAMED) {
  const found = from.get(name)
  if (found === undefined) throw new Error(`no field ${name}`)
  return found
}

/** A value of the Named model's field, or of the MySQL Narrow model's when asked. */
function namedValue(
  name: string,
  options: {
    readonly rule?: unknown
    readonly seed?: number
    readonly bounds?: {
      nullRate: number | null
      dates: { from: Date; to: Date } | null
      stringLength?: number | null
    }
    readonly from?: Map<string, DMMF.Field>
  } = {},
) {
  return makeFieldValue({
    faker: faker(options.seed),
    field: named(name, options.from),
    enumValues:
      name === 'roles'
        ? [
            { name: 'ADMIN', dbName: 'ADMIN' },
            { name: 'VIEWER', dbName: 'VIEWER' },
          ]
        : null,
    rule:
      typeof options.rule === 'function' || typeof options.rule === 'object'
        ? (options.rule as never)
        : undefined,
    bounds: options.bounds ?? BOUNDS,
    index: 0,
    row: {},
  })
}

/** The same field drawn from many seeds, to check a range holds and not just one sample. */
function draws(name: string, count = 200, options: { readonly rule?: unknown } = {}) {
  return Array.from({ length: count }, (_, seed) => namedValue(name, { seed, ...options }))
}

function value(
  name: string,
  options: { readonly rule?: unknown; readonly index?: number; readonly seed?: number } = {},
) {
  return makeFieldValue({
    faker: faker(options.seed),
    field: field(name),
    enumValues:
      name === 'role'
        ? [
            { name: 'ADMIN', dbName: 'ADMIN' },
            { name: 'VIEWER', dbName: 'VIEWER' },
          ]
        : null,
    rule:
      typeof options.rule === 'function' || typeof options.rule === 'object'
        ? (options.rule as never)
        : undefined,
    bounds: BOUNDS,
    index: options.index ?? 0,
    row: {},
  })
}

function asNumber(drawn: unknown) {
  if (typeof drawn !== 'number') throw new TypeError(`expected a number, got ${String(drawn)}`)
  return drawn
}

function asBigInt(drawn: unknown) {
  if (typeof drawn !== 'bigint') throw new TypeError(`expected a bigint, got ${String(drawn)}`)
  return drawn
}

function asString(drawn: unknown) {
  if (typeof drawn !== 'string') throw new TypeError(`expected a string, got ${String(drawn)}`)
  return drawn
}

function asDate(drawn: unknown) {
  if (!(drawn instanceof Date)) throw new TypeError(`expected a Date, got ${String(drawn)}`)
  return drawn
}

function asArray(drawn: unknown): readonly unknown[] {
  if (!Array.isArray(drawn)) throw new TypeError(`expected a list, got ${String(drawn)}`)
  return drawn
}

describe('makeFieldValue', () => {
  it('is deterministic for a seed and differs across seeds, generated ids included', () => {
    expect(value('name', { seed: 3 })).toBe(value('name', { seed: 3 }))
    expect(value('name', { seed: 3 })).not.toBe(value('name', { seed: 4 }))
    // cuid and cuid2 stamp the clock in, so those two are the exception.
    for (const name of ['id', 'short', 'sortable']) {
      expect(value(name, { seed: 5 })).toBe(value(name, { seed: 5 }))
      expect(value(name, { seed: 5 })).not.toBe(value(name, { seed: 6 }))
    }
  })

  it('shapes generated ids like the Prisma functions they stand for', () => {
    expect(value('id')).toBe('01972f08-f634-7586-9625-af34e007ab6a')
    // cuid and cuid2 stamp the clock in: only the shape of those two is known.
    const legacy = asString(value('legacy'))
    expect(legacy).toHaveLength(25)
    expect(legacy.slice(0, 1)).toBe('c')
    expect(asString(value('modern'))).toHaveLength(24)
    expect(value('short')).toBe('cOalJ5V-')
    expect(value('sortable')).toBe('01JWQGHXHMDN0W6NDHCB52490Q')
    expect(value('key')).toBe('6b042125-686a-43e0-8a68-23cf5bee102e')
  })

  it('numbers autoincrement columns from 1, as a bigint for BigInt', () => {
    expect(value('seq', { index: 0 })).toBe(1n)
    expect(value('seq', { index: 41 })).toBe(42n)
  })

  it('reads the field name: an email is an email, a name a name', () => {
    expect(value('email')).toBe('eldred.dibbert@hotmail.com')
    expect(value('name')).toBe('Aaliyah Corkery')
  })

  it("cuts a String with no @db type to the length the database gives it, MySQL's 191", () => {
    const mysql = { nullRate: null, dates: null, stringLength: 191 }
    const lengths = Array.from(
      { length: 200 },
      (_, seed) => asString(namedValue('body', { seed, bounds: mysql })).length,
    )
    expect(Math.max(...lengths)).toBe(191)
    expect(Math.min(...lengths)).toBeGreaterThan(0)
    // With no limit, faker's paragraph runs past it; a rule's length still narrows.
    const unbounded = Array.from(
      { length: 200 },
      (_, seed) => asString(namedValue('body', { seed })).length,
    )
    expect(Math.max(...unbounded)).toBeGreaterThan(191)
    const ruled = namedValue('body', { bounds: mysql, rule: { length: 10 } })
    expect(asString(ruled).length).toBeLessThanOrEqual(10)
  })

  it('cuts strings to the native length and lets a rule cut further', () => {
    expect(value('nickname')).toBe('Aaliya')
    expect(value('name', { rule: { length: 3 } })).toBe('Aal')
  })

  it('keeps integers in the native range, the name range and the rule range', () => {
    expect(value('age')).toBe(48)
    expect(value('qty')).toBe(9)
    expect(value('qty', { rule: { min: 100, max: 101 } })).toBe(100)
  })

  it('renders a Decimal with the declared scale and within its precision', () => {
    expect(value('price')).toBe('4169.80')
    expect(value('ratio')).toBe(417.02)
  })

  it('draws an enum member by its Prisma name, or from the rule values', () => {
    expect(value('role')).toBe('ADMIN')
    expect(value('role', { rule: { values: ['ADMIN'] } })).toBe('ADMIN')
  })

  it('fills a list with 0 to 3 elements by default and as many as the rule says', () => {
    expect(value('tags')).toStrictEqual(['a cognatus arca'])
    expect(value('tags', { rule: { length: 2 } })).toStrictEqual(['su', 'ar'])
    expect(value('tags', { rule: { values: ['x', 'y', 'z'], length: 2 } })).toStrictEqual([
      'z',
      'y',
    ])
  })

  it('keeps every DateTime inside the window, and a @db.Date at midnight', () => {
    const created = value('createdAt', { rule: { from: '2025-03-01', to: '2025-03-31' } })
    expect(created).toStrictEqual(new Date('2025-03-13T12:15:21.036Z'))
    expect(value('born')).toStrictEqual(new Date('2025-06-02T00:00:00.000Z'))
  })

  it('makes JSON, bytes and booleans of the right shape', () => {
    expect(value('meta')).toStrictEqual({
      note: 'Suppellex a cognatus arca aliquam audentia.',
      tags: ['crux', 'fugit'],
      score: 42,
    })
    expect(value('blob')).toStrictEqual(
      new Uint8Array([159, 6, 50, 71, 139, 159, 77, 14, 156, 52, 191, 111, 221, 16, 61, 41]),
    )
    expect(value('flags')).toBe(true)
  })

  it('lets a rule fix the value or compute it from faker and the row', () => {
    expect(value('name', { rule: { value: 'fixed' } })).toBe('fixed')
    expect(
      makeFieldValue({
        faker: faker(),
        field: field('name'),
        enumValues: null,
        rule: (_faker, context) => `${JSON.stringify(context.row['email'])}#${context.index}`,
        bounds: BOUNDS,
        index: 4,
        row: { email: 'a@b.c' },
      }),
    ).toBe('"a@b.c"#4')
  })

  it('leaves an optional field null at the null rate, never below zero', () => {
    const always = makeFieldValue({
      faker: faker(),
      field: field('age'),
      enumValues: null,
      rule: undefined,
      bounds: { ...BOUNDS, nullRate: 1 },
      index: 0,
      row: {},
    })
    expect(always).toBeNull()
    expect(value('age', { rule: { nullRate: 0 } })).toBe(48)
  })
})

describe('makeFieldValue, what a field name means', () => {
  it.each([
    [
      'mail',
      ['johnathon_kertzmann@hotmail.com', 'eldred.dibbert@hotmail.com', 'jade_doyle29@hotmail.com'],
    ],
    [
      'email_address',
      ['johnathon_kertzmann@hotmail.com', 'eldred.dibbert@hotmail.com', 'jade_doyle29@hotmail.com'],
    ],
    ['fullName', ['Kian Kassulke', 'Aaliyah Corkery', 'Kristy Johnston']],
    ['display_name', ['Kian Kassulke', 'Aaliyah Corkery', 'Kristy Johnston']],
    ['username', ['Kian89', 'Aaliyah.Bosco', 'Kristy.Harris61']],
    ['handle', ['Kian89', 'Aaliyah.Bosco', 'Kristy.Harris61']],
    ['firstName', ['Kian', 'Aaliyah', 'Kristy']],
    ['given_name', ['Kian', 'Aaliyah', 'Kristy']],
    ['lastName', ['Mitchell', 'Abbott', 'Lowe']],
    ['surname', ['Mitchell', 'Abbott', 'Lowe']],
    [
      'title',
      [
        'Sumo pax impedit curriculum sint',
        'Suppellex a cognatus arca',
        'Acies inventore dapifer curia',
      ],
    ],
    [
      'headline',
      [
        'Sumo pax impedit curriculum sint',
        'Suppellex a cognatus arca',
        'Acies inventore dapifer curia',
      ],
    ],
    [
      'description',
      [
        'Sumo pax impedit curriculum sint debitis vallum. Credo textilis eveniet minus vespillo aeneus alias accusator tristis tergo. Volutabrum thermae deinde termes angustus rerum arbitro vinco enim.',
        'Suppellex a cognatus arca aliquam audentia. Crux fugit curatio stillicidium bardus. Acsi spargo cur laboriosam aqua avaritia thesaurus volo combibo stultus.',
        'Acies inventore dapifer curia comptus bardus. Coepi cenaculum quas eveniet appono doloribus audacia. Ultra depulso tyrannus ager despecto aedificium cursus alo antiquus.',
      ],
    ],
    [
      'body',
      [
        'Sumo pax impedit curriculum sint debitis vallum. Credo textilis eveniet minus vespillo aeneus alias accusator tristis tergo. Volutabrum thermae deinde termes angustus rerum arbitro vinco enim.',
        'Suppellex a cognatus arca aliquam audentia. Crux fugit curatio stillicidium bardus. Acsi spargo cur laboriosam aqua avaritia thesaurus volo combibo stultus.',
        'Acies inventore dapifer curia comptus bardus. Coepi cenaculum quas eveniet appono doloribus audacia. Ultra depulso tyrannus ager despecto aedificium cursus alo antiquus.',
      ],
    ],
    [
      'bio',
      [
        'Sumo pax impedit curriculum sint debitis vallum. Credo textilis eveniet minus vespillo aeneus alias accusator tristis tergo. Volutabrum thermae deinde termes angustus rerum arbitro vinco enim.',
        'Suppellex a cognatus arca aliquam audentia. Crux fugit curatio stillicidium bardus. Acsi spargo cur laboriosam aqua avaritia thesaurus volo combibo stultus.',
        'Acies inventore dapifer curia comptus bardus. Coepi cenaculum quas eveniet appono doloribus audacia. Ultra depulso tyrannus ager despecto aedificium cursus alo antiquus.',
      ],
    ],
    [
      'website',
      [
        'https://second-newsletter.name',
        'https://self-reliant-cd.com/',
        'https://all-marathon.info/',
      ],
    ],
    [
      'link',
      [
        'https://second-newsletter.name',
        'https://self-reliant-cd.com/',
        'https://all-marathon.info/',
      ],
    ],
    [
      'avatar',
      [
        'https://avatars.githubusercontent.com/u/71518937',
        'https://cdn.jsdelivr.net/gh/faker-js/assets-person-portrait/male/512/0.jpg',
        'https://cdn.jsdelivr.net/gh/faker-js/assets-person-portrait/female/512/54.jpg',
      ],
    ],
    [
      'imageUrl',
      [
        'https://avatars.githubusercontent.com/u/71518937',
        'https://cdn.jsdelivr.net/gh/faker-js/assets-person-portrait/male/512/0.jpg',
        'https://cdn.jsdelivr.net/gh/faker-js/assets-person-portrait/female/512/54.jpg',
      ],
    ],
    ['phone', ['(765) 564-8937', '703.301.3354 x6280', '254.532.6226 x5151']],
    ['mobileNumber', ['(765) 564-8937', '703.301.3354 x6280', '254.532.6226 x5151']],
    ['address', ['7654 Windler Hill', '7031 Heidi Mill', '1544 Elva Fords']],
    ['street', ['7654 Windler Hill', '7031 Heidi Mill', '1544 Elva Fords']],
    ['city', ['Johnathonview', 'Eldredville', 'Jadeview']],
    ['country', ['Mali', 'India', 'Isle of Man']],
    ['prefecture', ['Nevada', 'Massachusetts', 'Michigan']],
    ['zip', ['76546-4893', '70310', '05443']],
    ['postal_code', ['76546-4893', '70310', '05443']],
    ['slug', ['inflammatio-sumo-pax', 'cur-suppellex-a', 'debeo-acies-inventore']],
    ['sku', ['JPLJFNFW', 'FP0A536C', 'F0JFFB7M']],
    ['promo_code', ['JPLJFNFW', 'FP0A536C', 'F0JFFB7M']],
    ['password', ['UdZTIJuElSVxpjs', 'He2AFTHb4tHV3mb', 'JUJH4SQ2krOqPIY']],
    ['ip', ['fdb9:e9df:8bbc:e110:cbdf:bab2:e3eb:95ba', '184.103.47.157', '6.163.25.253']],
    ['color', ['orchid', 'magenta', 'maroon']],
    ['colour', ['orchid', 'magenta', 'maroon']],
    ['company', ['Little Inc', 'Gutmann Group', 'Kerluke Inc']],
    ['organisation', ['Little Inc', 'Gutmann Group', 'Kerluke Inc']],
    ['label', ['inflammatio', 'cur', 'debeo']],
    ['category', ['inflammatio', 'cur', 'debeo']],
    ['currency', ['MMK', 'JOD', 'KGS']],
    [
      'token',
      [
        'yIBxqErTXnNwzV451PMRYNsM7D8WwpgM',
        'pI0i95bloxpGcS1Fpy8cNYjGST52aS6q',
        'r1yqqkcCigCw8vbMQuQ4v4q57Ae6dltc',
      ],
    ],
    [
      'apiKey',
      [
        'yIBxqErTXnNwzV451PMRYNsM7D8WwpgM',
        'pI0i95bloxpGcS1Fpy8cNYjGST52aS6q',
        'r1yqqkcCigCw8vbMQuQ4v4q57Ae6dltc',
      ],
    ],
    [
      'guid',
      [
        '8b986a7e-f6c8-49e1-910d-cdfc7c1a2f86',
        '6b042125-686a-43e0-8a68-23cf5bee102e',
        '60866539-4498-4282-9cd7-d18161293135',
      ],
    ],
    ['whatever', ['sumo pax', 'suppellex a', 'acies inventore']],
  ])('%s looks like the name says, seed after seed', (name, expected) => {
    expect(draws(name, 3)).toStrictEqual(expected)
  })

  it.each([
    ['year', 1970, 2030],
    ['quantity', 1, 20],
    ['rating', 1, 5],
    ['stars', 1, 5],
    ['total', 0, 100_000],
    ['small', 0, 32_767],
    ['count', 0, 1000],
  ])('%s is an integer between %d and %d', (name, min, max) => {
    for (const drawn of draws(name)) {
      expect(Number.isInteger(drawn)).toBe(true)
      expect(asNumber(drawn)).toBeGreaterThanOrEqual(min)
      expect(asNumber(drawn)).toBeLessThanOrEqual(max)
    }
  })

  it('keeps a MySQL TinyInt between 0 and 127', () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const drawn = namedValue('level', { seed, from: NARROW })
      expect(Number.isInteger(drawn)).toBe(true)
      expect(asNumber(drawn)).toBeGreaterThanOrEqual(0)
      expect(asNumber(drawn)).toBeLessThanOrEqual(127)
    }
  })

  it.each([
    ['lat', -90, 90],
    ['longitude', -180, 180],
    ['fee', 0, 10_000],
    ['weight', 0, 1000],
  ])('%s is a float between %d and %d with two decimals', (name, min, max) => {
    for (const drawn of draws(name)) {
      expect(asNumber(drawn)).toBeGreaterThanOrEqual(min)
      expect(asNumber(drawn)).toBeLessThanOrEqual(max)
      expect(Number(asNumber(drawn).toFixed(2))).toBe(drawn)
    }
  })

  it('lets a rule move the bounds of any number, below and above the natural ones', () => {
    for (const drawn of draws('rating', 100, { rule: { min: 10, max: 12 } })) {
      expect(asNumber(drawn)).toBeGreaterThanOrEqual(10)
      expect(asNumber(drawn)).toBeLessThanOrEqual(12)
    }
    for (const drawn of draws('lat', 100, { rule: { min: -1, max: 0 } })) {
      expect(asNumber(drawn)).toBeGreaterThanOrEqual(-1)
      expect(asNumber(drawn)).toBeLessThanOrEqual(0)
    }
    expect([...new Set(draws('big', 100, { rule: { min: 5, max: 6 } }))]).toStrictEqual([6n, 5n])
    expect(namedValue('year', { rule: { min: 2000, max: 2000 } })).toBe(2000)
  })

  it('makes a BigInt a bigint in the Int range of its name', () => {
    for (const drawn of draws('big', 50)) {
      expect(asBigInt(drawn)).toBeGreaterThanOrEqual(0n)
      expect(asBigInt(drawn)).toBeLessThanOrEqual(1000n)
    }
  })
})

describe('makeFieldValue, decimals and dates', () => {
  it('fits a Decimal to its precision and scale, and defaults to (10, 2)', () => {
    expect(draws('balance', 5)).toStrictEqual(['548.3', '416.6', '435.6', '550.3', '966.1'])
    expect(draws('loose', 5)).toStrictEqual(['548.81', '417.02', '435.99', '550.80', '967.03'])
    for (const drawn of draws('balance')) {
      expect(Number(drawn)).toBeGreaterThanOrEqual(0)
      expect(Number(drawn)).toBeLessThanOrEqual(999.9)
      expect(asString(drawn).split('.')[1]).toHaveLength(1)
    }
    for (const drawn of draws('loose')) {
      expect(Number(drawn)).toBeGreaterThanOrEqual(0)
      expect(Number(drawn)).toBeLessThanOrEqual(99_999_999.99)
      expect(asString(drawn).split('.')[1]).toHaveLength(2)
    }
    expect(
      [...new Set(draws('balance', 100, { rule: { min: -5, max: -4 } }))].toSorted(
        (a, b) => Number(a) - Number(b),
      ),
    ).toStrictEqual([
      '-5.0',
      '-4.9',
      '-4.8',
      '-4.7',
      '-4.6',
      '-4.5',
      '-4.4',
      '-4.3',
      '-4.2',
      '-4.1',
      '-4.0',
    ])
    // A rule beyond the precision is cut to what the column can hold, in both directions.
    expect(namedValue('balance', { rule: { min: 999_999, max: 999_999 } })).toBe('999.0')
    expect(namedValue('balance', { rule: { min: -999_999, max: -999_999 } })).toBe('-999.0')
    for (const drawn of draws('balance', 50, { rule: { min: 500, max: 999_999 } })) {
      expect(Number(drawn)).toBeGreaterThanOrEqual(500)
      expect(Number(drawn)).toBeLessThanOrEqual(999.9)
      expect(asString(drawn).split('.')[1]).toHaveLength(1)
    }
  })

  it('keeps a @db.Time on the epoch day and a DateTime in the window, with now() drawn the same way', () => {
    for (const drawn of draws('at', 50)) {
      expect(asDate(drawn).toISOString().slice(0, 10)).toBe('1970-01-01')
    }
    for (const drawn of draws('stamp', 50)) {
      expect(asDate(drawn).getTime()).toBeGreaterThanOrEqual(BOUNDS.dates.from.getTime())
      expect(asDate(drawn).getTime()).toBeLessThanOrEqual(BOUNDS.dates.to.getTime())
    }
  })

  it('draws a date from the rule window first, the config window next, and the past year last', () => {
    const rule = dateBetween(faker(), { from: '2020-01-01', to: '2020-01-31' }, BOUNDS)
    expect(rule).toStrictEqual(new Date('2020-01-13T12:15:21.036Z'))
    const config = dateBetween(faker(), {}, BOUNDS)
    expect(config).toStrictEqual(new Date('2025-06-02T05:06:45.940Z'))
    const instance = faker()
    const reference = new Date(instance.defaultRefDate())
    const none = dateBetween(instance, {}, { nullRate: null, dates: null })
    expect(none.getTime()).toBeLessThanOrEqual(reference.getTime())
    expect(none.getTime()).toBeGreaterThanOrEqual(reference.getTime() - 366 * 24 * 60 * 60 * 1000)
  })

  it('completes a rule with one edge from the config window, and swaps edges given backwards', () => {
    const late = dateBetween(faker(), { from: '2025-12-01' }, BOUNDS)
    expect(late).toStrictEqual(new Date('2025-12-13T22:15:51.737Z'))
    const early = dateBetween(faker(), { to: '2025-01-31' }, BOUNDS)
    expect(early).toStrictEqual(new Date('2025-01-13T12:15:21.036Z'))
    const swapped = dateBetween(faker(), { from: '2025-06-30', to: '2025-06-01' }, BOUNDS)
    expect(swapped).toStrictEqual(new Date('2025-06-13T02:14:50.335Z'))
    // A window given only by config edges narrows the same way as a rule.
    const onlyFrom = dateBetween(
      faker(),
      {},
      { nullRate: null, dates: { from: new Date('2030-01-01'), to: new Date('2030-01-02') } },
    )
    expect(onlyFrom).toStrictEqual(new Date('2030-01-01T10:00:30.701Z'))
  })
})

describe('makeFieldValue, lists, nulls and fixed values', () => {
  it('sizes a list by min and max, by length, and never returns null for one', () => {
    for (const drawn of draws('nums', 50, { rule: { min: 2, max: 4 } })) {
      expect(asArray(drawn).length).toBeGreaterThanOrEqual(2)
      expect(asArray(drawn).length).toBeLessThanOrEqual(4)
    }
    const roles = draws('roles', 50, { rule: { length: { min: 1, max: 1 } } })
    for (const drawn of roles) expect(drawn).toHaveLength(1)
    expect([...new Set(roles.flatMap((drawn) => asArray(drawn)))]).toStrictEqual([
      'VIEWER',
      'ADMIN',
    ])
    expect(namedValue('nums', { rule: { min: 0, max: 0 } })).toStrictEqual([])
    for (const drawn of draws('maybeList', 50, { bounds: { nullRate: 1, dates: null } } as never)) {
      expect(Array.isArray(drawn)).toBe(true)
    }
  })

  it('keeps list elements inside their own bounds, not the list length bounds', () => {
    for (const drawn of draws('nums', 50, { rule: { min: 3, max: 3 } })) {
      for (const n of asArray(drawn)) {
        expect(asNumber(n)).toBeGreaterThanOrEqual(0)
        expect(asNumber(n)).toBeLessThanOrEqual(1000)
      }
    }
  })

  it('nulls an optional field by the rule rate over the config rate, and never a required one', () => {
    const always = { nullRate: 1, dates: null }
    const never = { nullRate: 0, dates: null }
    expect(namedValue('maybe', { bounds: always })).toBeNull()
    expect(namedValue('maybe', { bounds: never })).toBe('suppellex a')
    expect(namedValue('maybe', { bounds: { nullRate: null, dates: null } })).toBe('suppellex a')
    expect(namedValue('maybe', { bounds: always, rule: { nullRate: 0 } })).toBe('suppellex a')
    expect(namedValue('maybe', { bounds: never, rule: { nullRate: 1 } })).toBeNull()
    for (const drawn of draws('whatever', 50, { bounds: always } as never)) {
      expect(drawn).not.toBeNull()
    }
    const nulls = draws('maybe', 400, { bounds: { nullRate: 0.25, dates: null } } as never).filter(
      (drawn) => drawn === null,
    ).length
    expect(nulls).toBe(110)
  })

  it('returns a fixed value as it is, null included, before any drawing', () => {
    expect(namedValue('count', { rule: { value: 7 } })).toBe(7)
    expect(namedValue('maybe', { rule: { value: null } })).toBeNull()
    expect(namedValue('nums', { rule: { value: [1, 2] } })).toStrictEqual([1, 2])
    const fixed = new Date('2001-01-01T00:00:00.000Z')
    expect(namedValue('stamp', { rule: { value: fixed } })).toBe(fixed)
  })

  it('draws from the rule values only, for scalars and for lists', () => {
    expect([...new Set(draws('count', 50, { rule: { values: [1, 2, 3] } }))]).toStrictEqual([
      2, 3, 1,
    ])
    for (const drawn of draws('nums', 50, { rule: { values: [9], length: 3 } })) {
      expect(drawn).toStrictEqual([9])
    }
    // An empty list of values means no restriction.
    expect(namedValue('count', { rule: { values: [] } })).toBe(417)
  })

  it('hands a rule function the seeded faker, the index and the row so far', () => {
    const seen: unknown[] = []
    const made = makeFieldValue({
      faker: faker(9),
      field: named('count'),
      enumValues: null,
      rule: (instance, context) => {
        seen.push(context)
        return instance.number.int({ min: 5, max: 5 })
      },
      bounds: BOUNDS,
      index: 3,
      row: { id: 1, mail: 'a@b.c' },
    })
    expect(made).toBe(5)
    expect(seen).toStrictEqual([{ index: 3, row: { id: 1, mail: 'a@b.c' } }])
  })

  it('numbers an Int id from the index unless a rule gives it a range', () => {
    expect(namedValue('id')).toBe(1)
    expect(
      makeFieldValue({
        faker: faker(),
        field: named('id'),
        enumValues: null,
        rule: undefined,
        bounds: BOUNDS,
        index: 9,
        row: {},
      }),
    ).toBe(10)
    const ruled = namedValue('id', { rule: { min: 100, max: 100 } })
    expect(ruled).toBe(100)
  })

  it('leaves an enum with no members null rather than inventing one', () => {
    expect(
      makeFieldValue({
        faker: faker(),
        field: field('role'),
        enumValues: [],
        rule: undefined,
        bounds: BOUNDS,
        index: 0,
        row: {},
      }),
    ).toBeNull()
  })
})

describe('nativeTypeOf', () => {
  it('reads the @db attribute name and numeric arguments, or none', () => {
    expect(nativeTypeOf(field('nickname'))).toStrictEqual({ name: 'VarChar', args: [6] })
    expect(nativeTypeOf(field('price'))).toStrictEqual({ name: 'Decimal', args: [6, 2] })
    expect(nativeTypeOf(field('born'))).toStrictEqual({ name: 'Date', args: [] })
    expect(nativeTypeOf(field('name'))).toStrictEqual({ name: null, args: [] })
  })
})
