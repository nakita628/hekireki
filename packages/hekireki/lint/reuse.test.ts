import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vite-plus/test'

import { readModule } from './code-tree.js'
import { indexFunctions, restatements, twins } from './reuse.js'

// What a small project keeps in src/utils.
const UTILS = `
export function dbNameOf(item: { readonly name: string; readonly dbName?: string | null }) {
  return item.dbName ?? item.name
}
export function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1)
}
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export function extensionOf(path: string) {
  const parts = path.split('.')
  return parts.length === 1 ? null : parts.at(-1)
}
export function nameOf(item: { readonly name: string }) {
  return item.name
}
`

function read(file: string, code: string, moduleAt?: Parameters<typeof readModule>[2]) {
  const { program } = parseSync(file, code)
  return { program, module: readModule(program, file, moduleAt) }
}

const utils = indexFunctions(read('/src/utils/text/index.ts', UTILS).module.functions)

describe('restatements', () => {
  it.each([
    ['whatever its operand', 'const c = model.fields[0].dbName ?? model.fields[0].name'],
    ['in parentheses and casts', 'const c = ((field as Field).dbName) ?? field.name'],
  ])('finds what a util returns: %s', (_, code) => {
    const { program, module } = read('/src/helper/x.ts', code)
    expect(restatements(program, module, utils).map(({ util }) => util.name)).toStrictEqual([
      'dbNameOf',
    ])
  })

  it.each([
    ['put together by +', 'const d = `${name.charAt(0).toLowerCase()}${name.slice(1)}`'],
    ['in a longer text', 'const d = `prisma.${name.charAt(0).toLowerCase()}${name.slice(1)}.get`'],
  ])('finds text a util puts together, %s or in a template', (_, code) => {
    const { program, module } = read('/src/helper/x.ts', code)
    expect(restatements(program, module, utils).map(({ util }) => util.name)).toStrictEqual([
      'lowerFirst',
    ])
  })

  it('finds conditions in any order, among others', () => {
    const code = "if (!Array.isArray(v) && v !== null && v !== start && typeof v === 'object') go()"
    const { program, module } = read('/src/helper/x.ts', code)
    expect(restatements(program, module, utils).map(({ util }) => util.name)).toStrictEqual([
      'isRecord',
    ])
  })

  it('finds a util written again as a function, under other names', () => {
    const code = `
function suffix(file) { const all = file.split('.'); return all.length === 1 ? null : all.at(-1) }
const columns = fields.map((f) => f.dbName ?? f.name)
`
    const { program, module } = read('/src/helper/x.ts', code)
    expect(
      restatements(program, module, utils).map(({ node, util }) => ({
        util: util.name,
        code: code.slice(node.start, node.end),
      })),
    ).toStrictEqual([
      {
        util: 'extensionOf',
        code: "function suffix(file) { const all = file.split('.'); return all.length === 1 ? null : all.at(-1) }",
      },
      { util: 'dbNameOf', code: '(f) => f.dbName ?? f.name' },
    ])
  })

  it.each([
    ['two different operands', 'const c = field.dbName ?? model.name'],
    ['the operands the other way round', 'const c = field.name ?? field.dbName'],
    ['only some of the conditions', "const is = typeof v === 'object' && v !== null"],
    ['another method', 'const d = name.charAt(0).toUpperCase() + name.slice(1)'],
    ['a name of its own for a global', "const Array = own; f(Array.isArray(v), typeof v === 'x')"],
    ['a function too small to be worth a call', 'const names = fields.map((f) => f.name)'],
  ])('says nothing of %s', (_, code) => {
    const { program, module } = read('/src/helper/x.ts', code)
    expect(restatements(program, module, utils)).toStrictEqual([])
  })

  it('says nothing of the util itself, and finds it in another util', () => {
    const own = read('/src/utils/text/index.ts', UTILS)
    const code = 'export function columnOf(field) { return `"${field.dbName ?? field.name}"` }'
    const other = read('/src/utils/sql/quote.ts', code)
    expect(restatements(own.program, own.module, utils)).toStrictEqual([])
    expect(
      restatements(other.program, other.module, utils).map(({ util }) => util.name),
    ).toStrictEqual(['dbNameOf'])
  })
})

describe('twins', () => {
  const code = `
const LIMIT = 63
function isMoney(type) { return LIMITED.has(type) && type !== 'Json' }
const LIMITED = new Set(['Money'])
function short(text) { return text.slice(0, LIMIT) }
`
  const others = indexFunctions(read('/src/helper/a.ts', code).module.functions)

  it('finds a function another module holds, by what the names in it stand for', () => {
    const { module } = read(
      '/src/helper/b.ts',
      `
const MONEY = new Set(['Money'])
export const isPrice = (kind: string) => { return MONEY.has(kind) && kind !== 'Json' }
`,
    )
    expect(twins(module.functions, others).map(({ twin }) => twin.name)).toStrictEqual(['isMoney'])
  })

  it('tells functions apart whose helpers only share a name', () => {
    const { module } = read(
      '/src/helper/b.ts',
      `
const LIMITED = new Set(['Decimal'])
function isMoney(type) { return LIMITED.has(type) && type !== 'Json' }
const LIMIT = 64
function short(text) { return text.slice(0, LIMIT) }
`,
    )
    expect(twins(module.functions, others)).toStrictEqual([])
  })

  it('reads an imported name as the code it has in the project, or else by its package', () => {
    const modules = new Map([
      ['/src/helper/limits.ts', read('/src/helper/limits.ts', 'export const LIMIT = 63').module],
    ])
    const { module } = read(
      '/src/helper/b.ts',
      `
import { LIMIT } from './limits.js'
import { LIMITED } from 'money'
function cut(name) { return name.slice(0, LIMIT) }
function isMoney(type) { return LIMITED.has(type) && type !== 'Json' }
`,
      (file) => modules.get(file),
    )
    expect(twins(module.functions, others).map(({ twin }) => twin.name)).toStrictEqual(['short'])
  })

  it('finds a function written twice in one module, and not the function itself', () => {
    const { module } = read(
      '/src/helper/b.ts',
      `
function left(a, b) { return a.start - b.start }
function right(c, d) { return c.start - d.start }
function other(a, b) { return a.end - b.end }
`,
    )
    expect(
      twins(module.functions, indexFunctions(module.functions)).map(({ twin }) => twin.name),
    ).toStrictEqual(['right', 'left'])
  })
})
