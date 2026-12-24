// Text inside a string literal, for the languages whose escapes are C's.

/**
 * A text between double quotes with a backslash before each backslash and quote in it, and nothing
 * else changed: an element of a PostgreSQL array literal, a string of YAML on one line.
 *
 * @example
 * backslashQuoted('say "hi"') // '"say \\"hi\\""'
 */
export function backslashQuoted(value: string) {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

/**
 * Texts that need no escaping, such as the names in a schema, each in quotes and with commas between
 * them.
 *
 * @example
 * quotedList(['theme', 'wireStyle']) // '"theme", "wireStyle"'
 * quotedList(['USER', 'ADMIN'], "'") // "'USER', 'ADMIN'"
 */
export function quotedList(items: readonly string[], quote = '"') {
  return items.map((item) => `${quote}${item}${quote}`).join(', ')
}

/**
 * A double-quoted string literal, as Python and Rust read one: a backslash, a quote and a line break
 * are escaped. A language in which something else is special between the quotes, such as Ruby's
 * `#{`, escapes that in the result.
 *
 * @example
 * doubleQuoted('say "hi"') // '"say \\"hi\\""'
 */
export function doubleQuoted(value: string) {
  return backslashQuoted(value).replaceAll('\n', '\\n').replaceAll('\r', '\\r')
}

/**
 * A text with every character escaped that cannot stand raw between the quotes of a C# or a Kotlin
 * string: those in `escapes` as it says, and a C0 or C1 control or a Unicode line terminator as
 * `\uXXXX`. A surrogate pair passes through as its two halves.
 *
 * @example
 * escapedText('a\u0007b"', new Map([['"', '\\"']])) // 'a\\u0007b\\"'
 */
export function escapedText(value: string, escapes: ReadonlyMap<string, string>) {
  return Array.from({ length: value.length }, (_, index) => value.charAt(index))
    .map((char) => {
      const code = char.codePointAt(0) ?? 0
      const isControl =
        code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x20_28 || code === 0x20_29
      const unicode = `\\u${code.toString(16).toUpperCase().padStart(4, '0')}`
      return escapes.get(char) ?? (isControl ? unicode : char)
    })
    .join('')
}
