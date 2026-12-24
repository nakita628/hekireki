import { describe, expect, it } from 'vite-plus/test'

import { quotedName, sqlArray, sqlString } from './quote.js'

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
