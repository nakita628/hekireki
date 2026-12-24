// What the Prisma schema's text says that DMMF drops: the name `@relation(map: ...)` gives a
// foreign key, and the datasource's `relationMode`. Read off the schema as written.

const PRISMA_ESCAPES: Readonly<Record<string, string>> = {
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
}

/** A Prisma string literal's value: Prisma takes JSON's escapes, and only those. */
export function prismaString(literal: string) {
  return literal
    .slice(1, -1)
    .replaceAll(/\\(?:u([\dA-Fa-f]{4})|(.))/gu, (_, hex: string | undefined, char: string) =>
      hex === undefined
        ? (PRISMA_ESCAPES[char] ?? char)
        : String.fromCodePoint(Number.parseInt(hex, 16)),
    )
}

/** A block of a Prisma schema: `model User { … }`, with its lines, comments cut. */
export type PrismaBlock = {
  readonly keyword: string
  readonly name: string
  readonly lines: readonly string[]
}

// The line that closes the block opened at `opening`, or -1. The search starts past the opening
// and stops at the first `}`, so it reads the block's own lines only.
function blockEnd(lines: readonly string[], opening: number) {
  return lines.indexOf('}', opening + 1)
}

/**
 * The blocks of a Prisma schema in order. The schema is line-based: a block opens with
 * `keyword Name {` on a line of its own and closes with `}` on one, and blocks do not nest; a field or
 * an attribute, arguments and all, stands on one line.
 *
 * @param source - The text of the schema.
 * @returns Each block, one without its closing `}` up to the end of the text.
 */
export function prismaBlocks(source: string): readonly PrismaBlock[] {
  const lines = source
    .split(/\r?\n/u)
    .map((line) => (/^(?:"(?:[^"\\]|\\.)*"|[^"/]|\/(?!\/))*/u.exec(line)?.[0] ?? line).trim())
  return lines.flatMap((line, index) => {
    const opening = /^(\w+)\s+([^\s{]+)\s*\{$/u.exec(line)
    if (opening === null) return []
    const end = blockEnd(lines, index)
    return [
      {
        keyword: opening[1] ?? '',
        name: opening[2] ?? '',
        lines: lines.slice(index + 1, end === -1 ? lines.length : end),
      },
    ]
  })
}

/** A string literal of a Prisma schema, as the source of a regular expression. */
export const PRISMA_STRING = String.raw`"(?:[^"\\]|\\.)*"`

/**
 * The name each foreign key is given with `@relation(map: "...")`, by `Model.field`. DMMF drops it,
 * so it is read off the schema's text.
 *
 * @param blocks - The blocks of the Prisma schema as written (all of its files, merged).
 * @returns The constraint name of each relation field that names one.
 */
export function relationMaps(blocks: readonly PrismaBlock[]) {
  const string = new RegExp(PRISMA_STRING, 'gu')
  return new Map(
    blocks
      .filter((block) => block.keyword === 'model')
      .flatMap((block) =>
        block.lines.flatMap((line) => {
          // With each string stood in for by where it starts, @relation's arguments hold no
          // parenthesis.
          const strings = new Map([...line.matchAll(string)].map((m) => [String(m.index), m[0]]))
          const bare = line.replaceAll(string, (_, offset: number) => `"${offset}"`)
          const field = /^([^\s@]\S*)\s/u.exec(bare)?.[1]
          const args = /@relation\s*\(([^)]*)\)/u.exec(bare)?.[1]
          const map =
            args === undefined ? undefined : /(?:^|,)\s*map\s*:\s*"(\d+)"/u.exec(args)?.[1]
          return field === undefined || map === undefined
            ? []
            : [{ key: `${block.name}.${field}`, name: prismaString(strings.get(map) ?? '""') }]
        }),
      )
      .map(({ key, name }) => [key, name]),
  )
}

/**
 * The datasource's `relationMode`: with `"prisma"`, Prisma Migrate creates no foreign keys.
 *
 * @param blocks - The blocks of the Prisma schema as written (all of its files, merged).
 * @returns The relation mode, `foreignKeys` unless the datasource names another.
 */
export function relationMode(blocks: readonly PrismaBlock[]) {
  const setting = new RegExp(String.raw`^relationMode\s*=\s*(${PRISMA_STRING})$`, 'u')
  const found = blocks
    .filter((block) => block.keyword === 'datasource')
    .flatMap((block) => block.lines)
    .flatMap((line) => {
      const match = setting.exec(line)
      return match !== null ? [prismaString(match[1] ?? '')] : []
    })
  return found[0] ?? 'foreignKeys'
}

/**
 * The names of the `view` blocks. DMMF lists a view among the models, with nothing to tell it
 * apart; Prisma Migrate creates no table for it.
 *
 * @param blocks - The blocks of the Prisma schema as written (all of its files, merged).
 * @returns The name of each view.
 */
export function viewNames(blocks: readonly PrismaBlock[]) {
  return new Set(blocks.filter((block) => block.keyword === 'view').map((block) => block.name))
}
