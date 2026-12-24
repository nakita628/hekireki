import { describe, expect, it } from 'vite-plus/test'

import {
  activeProvider,
  backslashQuoted,
  chunks,
  commentLines,
  compareCodeUnits,
  dbNameOf,
  describeValue,
  dialectOf,
  dialectOrNull,
  docBlockLines,
  doubleQuoted,
  errorMessage,
  escapedText,
  fieldColumn,
  fieldColumns,
  fieldNamesOf,
  floatLiteral,
  getBool,
  getString,
  getStrings,
  hasMethods,
  idFieldOf,
  indexByName,
  isDateTime,
  isIntegerType,
  isLoopbackHostname,
  isObject,
  isPostgresFamily,
  isReadonlyArray,
  isRecord,
  isSameList,
  isScalarField,
  isSqlProvider,
  issueLines,
  itemsNamed,
  lowerFirst,
  makePascalCase,
  makeSnakeCase,
  makeTypeName,
  nonNull,
  positiveInteger,
  quotedList,
  quotedName,
  relationFieldsOf,
  scalarFieldsOf,
  someField,
  sqlArray,
  sqlString,
  tsString,
  upperFirst,
  zeroPadded,
} from './index.js'

// model Account, as DMMF gives its fields.
const account = {
  name: 'Account',
  fields: [
    { name: 'id', kind: 'scalar', type: 'Int', isId: true, isList: false },
    {
      name: 'createdAt',
      dbName: 'created_at',
      kind: 'scalar',
      type: 'DateTime',
      isId: false,
      isList: false,
    },
    { name: 'role', dbName: null, kind: 'enum', type: 'Role', isId: false, isList: false },
    { name: 'posts', kind: 'object', type: 'Post', isId: false, isList: true },
    { name: 'owner', kind: 'object', type: 'Account', isId: false, isList: false },
    {
      name: 'ownerId',
      dbName: 'owner_id',
      kind: 'scalar',
      type: 'Int',
      isId: false,
      isList: false,
    },
    { name: 'logins', kind: 'scalar', type: 'DateTime', isId: false, isList: true },
  ],
}

// A model whose key is an `@@id`.
const membership = {
  name: 'Membership',
  fields: [
    { name: 'teamId', kind: 'scalar', type: 'Int', isId: false, isList: false },
    { name: 'userId', kind: 'scalar', type: 'Int', isId: false, isList: false },
  ],
}

describe('isReadonlyArray', () => {
  it.each([
    [['a', 'b'], true],
    [[], true],
    // A default DMMF carries as a function call is no list, and neither is what only has a length.
    [{ name: 'now', args: [] }, false],
    [{ length: 0 }, false],
    ['text', false],
    [undefined, false],
  ])('%j: %s', (value, expected) => {
    expect(isReadonlyArray(value)).toBe(expected)
  })
})

describe('isObject', () => {
  it.each([
    [{}, true],
    [[], true],
    [new Date(0), true],
    [null, false],
    [undefined, false],
    ['text', false],
    [1, false],
  ])('%j: %s', (value, expected) => {
    expect(isObject(value)).toBe(expected)
  })
})

describe('isRecord', () => {
  it.each([
    [{}, true],
    [{ id: 1 }, true],
    [[], false],
    [null, false],
    ['text', false],
  ])('%j: %s', (value, expected) => {
    expect(isRecord(value)).toBe(expected)
  })
})

describe('hasMethods', () => {
  it('finds a function an object has of its own or inherits', () => {
    expect(hasMethods({ query: () => [] }, ['query'])).toBe(true)
    expect(hasMethods(new Map(), ['get', 'set'])).toBe(true)
  })

  it('asks for every one of the names, and for functions', () => {
    expect(hasMethods({ query: () => [] }, ['query', 'close'])).toBe(false)
    expect(hasMethods({ query: 'SELECT 1' }, ['query'])).toBe(false)
  })

  it('is false for what is no object', () => {
    expect(hasMethods(null, ['query'])).toBe(false)
    expect(hasMethods('text', ['trim'])).toBe(false)
  })
})

describe('chunks', () => {
  it('cuts the items into runs of at most the size, in order', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toStrictEqual([[1, 2], [3, 4], [5]])
    expect(chunks([1, 2], 5)).toStrictEqual([[1, 2]])
    expect(chunks([], 3)).toStrictEqual([])
  })
})

describe('isSameList', () => {
  it.each([
    [['a', 'b'], ['a', 'b'], true],
    [['a', 'b'], ['b', 'a'], false],
    [['a'], ['a', 'b'], false],
    [[], [], true],
  ])('%j and %j: %s', (left, right, expected) => {
    expect(isSameList(left, right)).toBe(expected)
  })
})

describe('nonNull', () => {
  it('is the one value, or nothing for null', () => {
    expect(nonNull('a')).toStrictEqual(['a'])
    expect(nonNull(0)).toStrictEqual([0])
    expect(nonNull(null)).toStrictEqual([])
  })
})

describe('indexByName', () => {
  it('finds an item by its name', () => {
    const byName = indexByName(account.fields)
    expect(byName.get('role')).toBe(account.fields[2])
    expect(byName.get('missing')).toBeUndefined()
  })
})

describe('itemsNamed', () => {
  it('takes the items in the order they are named, and leaves out a name that has none', () => {
    const lengths = new Map([
      ['id', 2],
      ['email', 5],
    ])
    expect(itemsNamed(['email', 'missing', 'id'], lengths)).toStrictEqual([5, 2])
  })
})

describe('compareCodeUnits', () => {
  it('sorts upper case before lower case, and by neither locale nor length', () => {
    expect(
      ['b', 'a10', 'a2', 'Z', '_', 'é'].toSorted((a, b) => compareCodeUnits(a, b)),
    ).toStrictEqual(['Z', '_', 'a10', 'a2', 'b', 'é'])
    expect(compareCodeUnits('a', 'a')).toBe(0)
  })
})

describe('errorMessage', () => {
  it.each([
    [new TypeError('not a function'), 'not a function'],
    ['a thrown text', 'a thrown text'],
    [404, '404'],
    [null, 'null'],
  ])('%s → %s', (error, expected) => {
    expect(errorMessage(error)).toBe(expected)
  })
})

describe('describeValue', () => {
  it.each([
    [undefined, 'nothing'],
    [null, 'null'],
    [12n, '12n'],
    [new Date('2024-01-02T03:04:05.678Z'), '2024-01-02T03:04:05.678Z'],
    [new Uint8Array([1, 2, 3]), '<3 bytes>'],
    ['say "hi"', String.raw`"say \"hi\""`],
    [[1, 'a', true], '[1,"a",true]'],
    [{ id: 1 }, '{"id":1}'],
  ])('%s → %s', (value, expected) => {
    expect(describeValue(value)).toBe(expected)
  })
})

describe('issueLines', () => {
  it('says where in the value, and what is wrong there', () => {
    expect(
      issueLines([
        { path: ['decisions', 0, 'kind'], message: 'Invalid input' },
        { path: ['email'], message: 'Invalid email' },
      ]),
    ).toStrictEqual(['decisions.0.kind: Invalid input', 'email: Invalid email'])
    expect(issueLines([])).toStrictEqual([])
  })

  it('names the value itself for an issue without a path', () => {
    expect(
      issueLines([{ path: [], message: 'Expected an object' }, { message: 'Expected an object' }]),
    ).toStrictEqual(['(root): Expected an object', '(root): Expected an object'])
  })
})

describe('floatLiteral', () => {
  it.each([
    [1, '1.0'],
    [-3, '-3.0'],
    [0, '0.0'],
    [0.5, '0.5'],
    // JavaScript writes these with an exponent, which already says they are no integer.
    [1e21, '1e+21'],
    [1e-7, '1e-7'],
  ])('%s → %s', (value, expected) => {
    expect(floatLiteral(value)).toBe(expected)
  })
})

describe('positiveInteger', () => {
  it.each([
    ['16', 16],
    [255, 255],
    ['0', null],
    ['-1', null],
    ['1.5', null],
    ['max', null],
    ['', null],
    [null, null],
    [undefined, null],
  ])('%j: %j', (value, expected) => {
    expect(positiveInteger(value)).toBe(expected)
  })
})

describe('zeroPadded', () => {
  it('fills up to the width, and cuts nothing', () => {
    expect(zeroPadded(7)).toBe('07')
    expect(zeroPadded(12)).toBe('12')
    expect(zeroPadded(123)).toBe('123')
    expect(zeroPadded(5, 4)).toBe('0005')
  })
})

describe('upperFirst', () => {
  it.each([
    ['user', 'User'],
    ['orderItem', 'OrderItem'],
    ['User', 'User'],
    ['_private', '_private'],
    ['', ''],
  ])('%s → %s', (text, raised) => {
    expect(upperFirst(text)).toBe(raised)
  })
})

// `User` → `user`: the property Prisma Client exposes a model under, and the label of a type.
describe('lowerFirst', () => {
  it.each([
    ['User', 'user'],
    ['OrderItem', 'orderItem'],
    ['URLThing', 'uRLThing'],
    ['A', 'a'],
    ['user', 'user'],
    ['order_line_item', 'order_line_item'],
    ['_Private', '_Private'],
    ['', ''],
  ])('%s → %s', (text, lowered) => {
    expect(lowerFirst(text)).toBe(lowered)
  })
})

describe('makeSnakeCase', () => {
  it('converts PascalCase to snake_case', () => {
    expect(makeSnakeCase('TodoTag')).toBe('todo_tag')
    expect(makeSnakeCase('User')).toBe('user')
    expect(makeSnakeCase('Category')).toBe('category')
  })
  it('converts camelCase to snake_case', () => {
    expect(makeSnakeCase('todoTag')).toBe('todo_tag')
    expect(makeSnakeCase('userProfile')).toBe('user_profile')
  })
  it('handles single lowercase word', () => {
    expect(makeSnakeCase('tag')).toBe('tag')
  })
  it('handles empty string', () => {
    expect(makeSnakeCase('')).toBe('')
  })
  it('handles consecutive uppercase (acronyms)', () => {
    expect(makeSnakeCase('HTMLParser')).toBe('htmlparser')
    expect(makeSnakeCase('APIKey')).toBe('apikey')
  })
  it('handles single character', () => {
    expect(makeSnakeCase('A')).toBe('a')
  })
  it('handles already snake_case', () => {
    expect(makeSnakeCase('user_profile')).toBe('user_profile')
  })
})

describe('makePascalCase', () => {
  it.each([
    ['user_profile', 'UserProfile'],
    ['userProfile', 'UserProfile'],
    ['API_KEY', 'APIKEY'],
    ['snake__double', 'SnakeDouble'],
    ['1st_place', '1stPlace'],
    ['_private_', 'Private'],
    ['', ''],
  ])('%s → %s', (name, expected) => {
    expect(makePascalCase(name)).toBe(expected)
  })
})

describe('makeTypeName', () => {
  it.each([
    ['user', 'User'],
    ['bigNum', 'BigNum'],
    ['sku_code', 'SkuCode'],
    ['order_line_item', 'OrderLineItem'],
    ['snake__double', 'SnakeDouble'],
    ['already_Pascal', 'AlreadyPascal'],
    ['userID', 'UserID'],
    ['XMLHttp', 'XMLHttp'],
    ['AnotherModelWithAName', 'AnotherModelWithAName'],
    ['ID', 'Id'],
    ['PENDING_REVIEW', 'PendingReview'],
    ['FOO_BAR', 'FooBar'],
    ['link_only', 'LinkOnly'],
    ['v2_api', 'V2Api'],
    ['a1b2', 'A1b2'],
    ['Tag_', 'Tag'],
    ['_1st', '_1st'],
  ])('names %s %s', (name, expected) => {
    expect(makeTypeName(name)).toBe(expected)
  })
})

describe('backslashQuoted', () => {
  it('escapes a backslash and a quote, and nothing else', () => {
    expect(backslashQuoted('say "hi"')).toBe(String.raw`"say \"hi\""`)
    expect(backslashQuoted(String.raw`C:\temp`)).toBe(String.raw`"C:\\temp"`)
    expect(backslashQuoted('two\nlines')).toBe('"two\nlines"')
  })
})

describe('doubleQuoted', () => {
  it('escapes what would end or break the literal', () => {
    expect(doubleQuoted('a "b" \\ c\nd\re')).toBe(String.raw`"a \"b\" \\ c\nd\re"`)
  })
})

describe('tsString', () => {
  it('quotes a name and escapes what would end or break the literal', () => {
    expect(tsString("rock 'n' roll")).toBe("'rock \\'n\\' roll'")
    expect(tsString('a\\b')).toBe("'a\\\\b'")
    expect(tsString('two\nlines\r')).toBe("'two\\nlines\\r'")
  })
})

describe('escapedText', () => {
  const escapes = new Map([
    ['\\', String.raw`\\`],
    ['"', String.raw`\"`],
    ['\n', String.raw`\n`],
  ])

  it('writes a character as the language escapes it', () => {
    expect(escapedText('a "b" \\ c\nd', escapes)).toBe(String.raw`a \"b\" \\ c\nd`)
  })

  it('writes a control or a line terminator the language has no escape for by its code', () => {
    expect(escapedText('\u0007\u001F\u007F\u0085\u2028\u2029', escapes)).toBe(
      String.raw`\u0007\u001F\u007F\u0085\u2028\u2029`,
    )
  })

  it('leaves any other character alone, one outside the BMP too', () => {
    expect(escapedText("it's 焚き火 🔥", escapes)).toBe("it's 焚き火 🔥")
  })
})

describe('quotedList', () => {
  it('quotes each text as it is, with commas between them', () => {
    expect(quotedList(['theme', 'wireStyle'])).toBe('"theme", "wireStyle"')
    expect(quotedList(['USER', 'ADMIN'], "'")).toBe("'USER', 'ADMIN'")
    expect(quotedList([])).toBe('')
  })
})

describe('sqlString', () => {
  it('doubles a quote, and escapes nothing else', () => {
    expect(sqlString("rock 'n' roll")).toBe("'rock ''n'' roll'")
    expect(sqlString(String.raw`C:\temp`)).toBe(String.raw`'C:\temp'`)
    expect(sqlString('')).toBe("''")
  })
})

describe('sqlArray', () => {
  it('quotes each element, for the array literal and then for SQL', () => {
    expect(sqlArray(['a', 'b "c"', String.raw`d\e`, "f's"])).toBe(
      String.raw`'{"a","b \"c\"","d\\e","f''s"}'`,
    )
    expect(sqlArray([])).toBe("'{}'")
  })
})

describe('quotedName', () => {
  it.each([
    ['postgresql', '"User"', '"a""b"', '"a`b"', '"a]b"'],
    ['cockroachdb', '"User"', '"a""b"', '"a`b"', '"a]b"'],
    ['sqlite', '"User"', '"a""b"', '"a`b"', '"a]b"'],
    ['mysql', '`User`', '`a"b`', '`a``b`', '`a]b`'],
    ['sqlserver', '[User]', '[a"b]', '[a`b]', '[a]]b]'],
    [undefined, '"User"', '"a""b"', '"a`b"', '"a]b"'],
  ])(
    'quotes as %s does, the quote a name holds doubled',
    (provider, plain, double, back, square) => {
      expect(quotedName('User', provider)).toBe(plain)
      expect(quotedName('a"b', provider)).toBe(double)
      expect(quotedName('a`b', provider)).toBe(back)
      expect(quotedName('a]b', provider)).toBe(square)
    },
  )
})

describe('commentLines', () => {
  it('is no lines without prose', () => {
    expect(commentLines(undefined, '//')).toStrictEqual([])
    expect(commentLines('', '//')).toStrictEqual([])
  })
  it('puts the marker before every line, and alone on a blank one', () => {
    expect(commentLines('First.\n\nSecond.', '  #')).toStrictEqual([
      '  # First.',
      '  #',
      '  # Second.',
    ])
  })
})

describe('docBlockLines', () => {
  it('is no lines without prose', () => {
    expect(docBlockLines(undefined, '  ')).toStrictEqual([])
  })
  it('indents every line and leaves a blank line bare', () => {
    expect(docBlockLines('First.\n\nSecond.', '  ')).toStrictEqual([
      '  /**',
      '   * First.',
      '   *',
      '   * Second.',
      '   */',
    ])
  })
  it('keeps one line of prose on one line', () => {
    expect(docBlockLines('The key.', '  ')).toStrictEqual(['  /** The key. */'])
  })
  it('cannot be closed early by the prose', () => {
    expect(docBlockLines('a */ b', '')).toStrictEqual(['/** a *\\/ b */'])
  })
})

describe('isLoopbackHostname', () => {
  it('accepts localhost, its subdomains and loopback addresses', () => {
    expect(isLoopbackHostname('localhost')).toBe(true)
    expect(isLoopbackHostname('LOCALHOST')).toBe(true)
    expect(isLoopbackHostname('app.localhost')).toBe(true)
    expect(isLoopbackHostname('127.0.0.1')).toBe(true)
    expect(isLoopbackHostname('[::1]')).toBe(true)
    expect(isLoopbackHostname('::1')).toBe(true)
  })

  it('rejects every other host', () => {
    expect(isLoopbackHostname('evil.example')).toBe(false)
    expect(isLoopbackHostname('192.168.1.20')).toBe(false)
    expect(isLoopbackHostname('localhost.example')).toBe(false)
    expect(isLoopbackHostname('')).toBe(false)
  })
})

describe('getString', () => {
  it('returns string when given a string', () => {
    expect(getString('hello')).toBe('hello')
  })
  it('returns first element when given an array', () => {
    expect(getString(['first', 'second'])).toBe('first')
  })
  it('returns undefined when given undefined', () => {
    expect(getString(undefined)).toBeUndefined()
  })
  it('returns undefined when the array is empty', () => {
    expect(getString([])).toBeUndefined()
  })
})

describe('getStrings', () => {
  it('wraps a lone string in a list', () => {
    expect(getStrings('er.md')).toStrictEqual(['er.md'])
  })
  it('returns the list it was given, empty or not', () => {
    expect(getStrings(['er.md', 'er.svg'])).toStrictEqual(['er.md', 'er.svg'])
    expect(getStrings([])).toStrictEqual([])
  })
  it('returns undefined when there is no value', () => {
    expect(getStrings(undefined)).toBeUndefined()
  })
})

describe('getBool', () => {
  it.each([
    [true, true],
    ['true', true],
    [['true'], true],
    [false, false],
    ['false', false],
    [['false', 'true'], false],
    [undefined, false],
  ])('%j: %s', (value, expected) => {
    expect(getBool(value)).toBe(expected)
  })
})

describe('activeProvider', () => {
  it('is the provider of the one datasource', () => {
    expect(activeProvider({ datasources: [{ activeProvider: 'mysql' }] })).toBe('mysql')
  })

  it('is undefined for a schema without a datasource', () => {
    expect(activeProvider({ datasources: [] })).toBeUndefined()
  })
})

describe('isPostgresFamily', () => {
  it.each([
    ['postgresql', true],
    ['cockroachdb', true],
    ['mysql', false],
    ['sqlite', false],
    [null, false],
    [undefined, false],
  ])('%s: %s', (provider, expected) => {
    expect(isPostgresFamily(provider)).toBe(expected)
  })
})

describe('isSqlProvider', () => {
  it.each([
    ['postgresql', true],
    ['cockroachdb', true],
    ['mysql', true],
    ['sqlite', true],
    ['sqlserver', false],
    ['mongodb', false],
    [null, false],
    [undefined, false],
  ])('%s: %s', (provider, expected) => {
    expect(isSqlProvider(provider)).toBe(expected)
  })
})

describe('dialectOf', () => {
  it("is PostgreSQL's for CockroachDB, and any other database's own", () => {
    expect(dialectOf('cockroachdb')).toBe('postgresql')
    expect(dialectOf('postgresql')).toBe('postgresql')
    expect(dialectOf('mysql')).toBe('mysql')
    expect(dialectOf('sqlite')).toBe('sqlite')
  })
})

describe('dialectOrNull', () => {
  it.each([
    ['postgresql', 'postgresql'],
    // A schema may declare `postgres`; what Prisma hands a generator is always `postgresql`.
    ['postgres', 'postgresql'],
    ['cockroachdb', 'postgresql'],
    ['mysql', 'mysql'],
    ['sqlite', 'sqlite'],
    ['sqlserver', null],
    ['mongodb', null],
    [null, null],
    [undefined, null],
  ])('%s: %s', (provider, expected) => {
    expect(dialectOrNull(provider)).toBe(expected)
  })
})

describe('dbNameOf', () => {
  it('is the name @map gives, or its own', () => {
    expect(dbNameOf({ name: 'createdAt', dbName: 'created_at' })).toBe('created_at')
    expect(dbNameOf({ name: 'email', dbName: null })).toBe('email')
    expect(dbNameOf({ name: 'email' })).toBe('email')
  })
})

describe('fieldNamesOf', () => {
  it('lists the names in order', () => {
    expect(fieldNamesOf(membership)).toStrictEqual(['teamId', 'userId'])
  })
})

describe('fieldColumn', () => {
  it('is the column of the field, or the name itself where there is no such field', () => {
    expect(fieldColumn(account, 'createdAt')).toBe('created_at')
    expect(fieldColumn(account, 'role')).toBe('role')
    expect(fieldColumn(account, 'missing')).toBe('missing')
    expect(fieldColumn(undefined, 'createdAt')).toBe('createdAt')
  })
})

describe('fieldColumns', () => {
  it('is the columns in the order they are named', () => {
    expect(fieldColumns(account, ['ownerId', 'id', 'missing', 'createdAt'])).toStrictEqual([
      'owner_id',
      'id',
      'missing',
      'created_at',
    ])
    expect(fieldColumns(undefined, ['createdAt'])).toStrictEqual(['createdAt'])
  })

  it('is none where no field is named', () => {
    expect(fieldColumns(account, undefined)).toStrictEqual([])
  })
})

describe('idFieldOf', () => {
  it('is the @id field, and undefined for a model with an @@id', () => {
    expect(idFieldOf(account)).toBe(account.fields[0])
    expect(idFieldOf(membership)).toBeUndefined()
    expect(idFieldOf(undefined)).toBeUndefined()
  })
})

describe('someField', () => {
  it('looks through the fields of every model', () => {
    const models = [membership, account]
    expect(someField(models, (field) => field.name === 'role')).toBe(true)
    expect(someField(models, (field) => field.type === 'Json')).toBe(false)
    expect(someField([], () => true)).toBe(false)
  })
})

describe('isScalarField', () => {
  it.each([
    ['scalar', true],
    ['enum', true],
    ['object', false],
    ['unsupported', false],
  ])('%s: %s', (kind, expected) => {
    expect(isScalarField({ kind })).toBe(expected)
  })
})

describe('scalarFieldsOf', () => {
  it('is the fields that are columns, in declaration order', () => {
    expect(scalarFieldsOf(account).map((field) => field.name)).toStrictEqual([
      'id',
      'createdAt',
      'role',
      'ownerId',
      'logins',
    ])
  })
})

describe('relationFieldsOf', () => {
  it('is the fields that are relations, in declaration order', () => {
    expect(relationFieldsOf(account).map((field) => field.name)).toStrictEqual(['posts', 'owner'])
  })
})

describe('isIntegerType', () => {
  it.each([
    ['Int', true],
    ['BigInt', true],
    ['Float', false],
    ['Decimal', false],
    ['String', false],
  ])('%s: %s', (type, expected) => {
    expect(isIntegerType(type)).toBe(expected)
  })
})

describe('isDateTime', () => {
  it('is one DateTime, and no list of them', () => {
    expect(account.fields.filter((field) => isDateTime(field))).toStrictEqual([account.fields[1]])
  })
})
