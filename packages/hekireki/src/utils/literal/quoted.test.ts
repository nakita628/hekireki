import { describe, expect, it } from 'vite-plus/test'

import { backslashQuoted, doubleQuoted, escapedText, quotedList } from './quoted.js'

describe('backslashQuoted', () => {
  it('escapes a backslash and a quote, and nothing else', () => {
    expect(backslashQuoted('say "hi"')).toBe(String.raw`"say \"hi\""`)
    expect(backslashQuoted(String.raw`C:\temp`)).toBe(String.raw`"C:\\temp"`)
    expect(backslashQuoted('two\nlines')).toBe('"two\nlines"')
  })
})

describe('quotedList', () => {
  it('quotes each text as it is, with commas between them', () => {
    expect(quotedList(['theme', 'wireStyle'])).toBe('"theme", "wireStyle"')
    expect(quotedList(['USER', 'ADMIN'], "'")).toBe("'USER', 'ADMIN'")
    expect(quotedList([])).toBe('')
  })
})

describe('doubleQuoted', () => {
  it('escapes what would end or break the literal', () => {
    expect(doubleQuoted('a "b" \\ c\nd\re')).toBe(String.raw`"a \"b\" \\ c\nd\re"`)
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
