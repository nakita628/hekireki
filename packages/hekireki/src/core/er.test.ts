import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect, Exit } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { er } from './er.js'

const dirs: string[] = []

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-er-'))
  dirs.push(dir)
  return dir
}

const MODEL = {
  name: 'User',
  dbName: null,
  schema: null,
  fields: [
    {
      name: 'id',
      kind: 'scalar',
      isList: false,
      isRequired: true,
      isUnique: false,
      isId: true,
      isReadOnly: false,
      hasDefaultValue: false,
      type: 'Int',
      isGenerated: false,
      isUpdatedAt: false,
    },
  ],
  primaryKey: null,
  uniqueFields: [],
  uniqueIndexes: [],
}

const FIELD = {
  kind: 'scalar',
  isList: false,
  isRequired: true,
  isUnique: false,
  isId: false,
  isReadOnly: false,
  hasDefaultValue: false,
  type: 'Int',
  isGenerated: false,
  isUpdatedAt: false,
}

/** A user and the posts they wrote: the smallest schema with a wire to draw. */
const RELATED = [
  {
    ...MODEL,
    fields: [
      ...MODEL.fields,
      {
        ...FIELD,
        name: 'posts',
        kind: 'object',
        type: 'Post',
        isList: true,
        relationName: 'PostToUser',
      },
    ],
  },
  {
    ...MODEL,
    name: 'Post',
    fields: [
      { ...FIELD, name: 'id', isId: true },
      { ...FIELD, name: 'authorId', isReadOnly: true },
      {
        ...FIELD,
        name: 'author',
        kind: 'object',
        type: 'User',
        relationName: 'PostToUser',
        relationFromFields: ['authorId'],
        relationToFields: ['id'],
      },
    ],
  },
]

/** The path of the one wire a drawing of `RELATED` holds. */
function wireOf(svg: string) {
  return /<g class="relation-edge"><path d="(?<path>[^"]*)"/u.exec(svg)?.groups?.['path'] ?? ''
}

/**
 * The slice of `GeneratorOptions` this generator reads. Like Prisma, a block without `output`
 * still gets one — the directory of the schema file that declares it — just not a custom one.
 */
function options(
  output: string | null,
  config: Record<string, string | string[]>,
  schemaDir: string,
  models: readonly unknown[] = [MODEL],
) {
  return {
    generator: {
      isCustomOutput: output !== null,
      output: { fromEnvVar: null, value: output ?? schemaDir },
      config,
      sourceFilePath: path.join(schemaDir, 'schema.prisma'),
    },
    dmmf: { datamodel: { models, enums: [], types: [], indexes: [] } },
  } as unknown as GeneratorOptions
}

function run(
  output: string | null,
  config: Record<string, string | string[]> = {},
  schemaDir = tmpdir(),
  models: readonly unknown[] = [MODEL],
) {
  return Effect.runPromiseExit(
    Effect.provide(er(options(output, config, schemaDir, models)), NodeFileSystem.layer),
  )
}

/** The message of a failure, whichever way it failed. */
function failure(exit: Exit.Exit<unknown, { readonly message: string }>) {
  return Exit.isFailure(exit) ? String(exit.cause) : ''
}

const MERMAID = '```mermaid\nerDiagram\n    User {\n        int id PK\n    }\n```'

const DBML = 'Table User {\n  id Int [pk]\n}'

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="160" viewBox="0 0 420 160">
<defs>
<pattern id="dots" x="-0.7" y="-0.7" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="0.7" cy="0.7" r="0.7" fill="#d4d4dc"/></pattern>
<filter id="node-shadow" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000000" flood-opacity="0.08"/></filter>
</defs>
<rect x="0" y="0" width="420" height="160" fill="#f7f8fb"/>
<rect x="0" y="0" width="420" height="160" fill="url(#dots)"/>
<g class="model-node"><clipPath id="node-clip-0"><rect x="40" y="40" width="340" height="74" rx="8"/></clipPath><rect x="40" y="40" width="340" height="74" rx="8" fill="#ffffff" stroke="#cfd3e0" filter="url(#node-shadow)"/><rect x="40" y="40" width="340" height="36" fill="#1f2233" clip-path="url(#node-clip-0)"/><text x="50" y="62.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">User</text><g transform="translate(50 89.5) scale(0.46)" fill="none" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="67" y="99.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">id</text><text x="370" y="98.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text></g>
</svg>`

const PNG_SIGNATURE = '\u0089PNG\r\n\u001A\n'

describe('er', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it.each([
    ['er.md', MERMAID],
    ['schema.dbml', DBML],
    ['er.svg', SVG],
  ])('writes %s from the extension it was given', async (name, expected) => {
    const dir = tmp()
    const file = path.join(dir, name)
    expect(Exit.isSuccess(await run(file))).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe(expected)
  })

  it('draws er.png from the extension it was given', async () => {
    const dir = tmp()
    const file = path.join(dir, 'er.png')
    expect(Exit.isSuccess(await run(file))).toBe(true)
    expect(readFileSync(file, 'latin1').slice(0, 8)).toBe(PNG_SIGNATURE)
  })

  it('takes the extension however it is cased', async () => {
    const dir = tmp()
    const file = path.join(dir, 'ER.DBML')
    expect(Exit.isSuccess(await run(file))).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe(DBML)
  })

  // The bug this shape was chosen to make impossible: an unknown extension used to fall through
  // to DBML, so `er.jpeg` was a text file with a picture's name.
  it('refuses an extension it has no format for, rather than guessing', async () => {
    const file = path.join(tmp(), 'er.jpeg')
    expect(failure(await run(file))).toBe(
      `Cause([Fail(GeneratorConfigError: output for Hekireki-ER has to name a file ending in .md, .dbml, .png, .svg, not a directory; "${file}" ends in ".jpeg".)])`,
    )
  })

  it('refuses a path with no extension, which used to mean a directory', async () => {
    const file = path.join(tmp(), 'diagram')
    expect(failure(await run(file))).toBe(
      `Cause([Fail(GeneratorConfigError: output for Hekireki-ER has to name a file ending in .md, .dbml, .png, .svg, not a directory; "${file}" ends in nothing.)])`,
    )
  })

  it('says that output or outputs is required when there is neither', async () => {
    expect(failure(await run(null))).toBe(
      'Cause([Fail(GeneratorConfigError: output or outputs is required for Hekireki-ER: output names one file, outputs lists several, each ending in .md, .dbml, .png, .svg.)])',
    )
  })

  it('reads the theme of a drawing', async () => {
    const dir = tmp()
    const dark = path.join(dir, 'dark.svg')
    const light = path.join(dir, 'light.svg')
    expect(Exit.isSuccess(await run(dark, { theme: 'dark' }))).toBe(true)
    expect(Exit.isSuccess(await run(light, { theme: 'light' }))).toBe(true)
    expect(readFileSync(dark, 'utf8')).not.toBe(readFileSync(light, 'utf8'))
  })

  // The wires are curves unless the block says otherwise, and the same drawing either way but
  // for them: `orthogonal` runs each along the grid.
  it('reads the wire style of a drawing', async () => {
    const dir = tmp()
    const unset = path.join(dir, 'unset.svg')
    const curved = path.join(dir, 'curved.svg')
    const orthogonal = path.join(dir, 'orthogonal.svg')
    expect(Exit.isSuccess(await run(unset, {}, dir, RELATED))).toBe(true)
    expect(Exit.isSuccess(await run(curved, { wireStyle: 'curved' }, dir, RELATED))).toBe(true)
    expect(Exit.isSuccess(await run(orthogonal, { wireStyle: 'orthogonal' }, dir, RELATED))).toBe(
      true,
    )
    expect(wireOf(readFileSync(unset, 'utf8'))).toBe(
      'M380 115L400 115C580 115 580 117 760 117L780 117',
    )
    expect(readFileSync(curved, 'utf8')).toBe(readFileSync(unset, 'utf8'))
    expect(wireOf(readFileSync(orthogonal, 'utf8'))).toBe(
      'M380 115L400 115L 419,115Q 420,115 420,116L 420,116Q 420,117 421,117L760 117L780 117',
    )
  })

  it.each([
    ['er.svg', 'straight'],
    ['er.png', ''],
  ])('refuses %s with a wire style that is neither', async (name, wireStyle) => {
    expect(failure(await run(path.join(tmp(), name), { wireStyle }))).toBe(
      `Cause([Fail(GeneratorConfigError: wireStyle for Hekireki-ER is "curved" or "orthogonal"; "${wireStyle}" is neither.)])`,
    )
  })

  // An option the chosen format cannot read is a mistake in the schema, not something to skip
  // over: `theme` on a `.md` output would otherwise look like it did something.
  it.each([
    [
      'er.md',
      { theme: 'dark' },
      'Hekireki-ER does not read "theme" for a .md output; .md takes no options.',
    ],
    [
      'er.dbml',
      { theme: 'dark' },
      'Hekireki-ER does not read "theme" for a .dbml output; .dbml takes no options.',
    ],
    // DBML always writes the @map / @@map names; the switch that turned that off is gone.
    [
      'er.dbml',
      { mapToDbSchema: 'false' },
      'Hekireki-ER does not read "mapToDbSchema" for a .dbml output; .dbml takes no options.',
    ],
    [
      'er.svg',
      { mapToDbSchema: 'false' },
      'Hekireki-ER does not read "mapToDbSchema" for a .svg output; .svg takes theme, wireStyle.',
    ],
    [
      'er.png',
      { nope: '1' },
      'Hekireki-ER does not read "nope" for a .png output; .png takes theme, wireStyle.',
    ],
  ])('refuses %s carrying an option it cannot read', async (name, config, message) => {
    expect(failure(await run(path.join(tmp(), name), config))).toBe(
      `Cause([Fail(GeneratorConfigError: ${message})])`,
    )
  })

  it('names every option it cannot read, not just the first', async () => {
    expect(failure(await run(path.join(tmp(), 'er.md'), { theme: 'dark', nope: '1' }))).toBe(
      'Cause([Fail(GeneratorConfigError: Hekireki-ER does not read "theme", "nope" for a .md output; .md takes no options.)])',
    )
  })

  // One ER model in several formats is one generator block: `outputs` lists every file, each a
  // whole path resolved the way Prisma resolves `output` — against the schema file's directory.
  it('writes every file outputs names, relative to the schema', async () => {
    const dir = tmp()
    expect(
      Exit.isSuccess(
        await run(
          null,
          { outputs: ['docs/er.md', 'docs/schema.dbml', 'images/er.svg', 'er.png'] },
          dir,
        ),
      ),
    ).toBe(true)
    expect(readFileSync(path.join(dir, 'docs/er.md'), 'utf8')).toBe(MERMAID)
    expect(readFileSync(path.join(dir, 'docs/schema.dbml'), 'utf8')).toBe(DBML)
    expect(readFileSync(path.join(dir, 'images/er.svg'), 'utf8')).toBe(SVG)
    expect(readFileSync(path.join(dir, 'er.png'), 'latin1').slice(0, 8)).toBe(PNG_SIGNATURE)
  })

  it('takes outputs written as one name, and an absolute path as it is', async () => {
    const dir = tmp()
    expect(Exit.isSuccess(await run(null, { outputs: 'docs/er.svg' }, dir))).toBe(true)
    expect(readFileSync(path.join(dir, 'docs/er.svg'), 'utf8')).toBe(SVG)
    const absolute = path.join(tmp(), 'er.md')
    expect(Exit.isSuccess(await run(null, { outputs: [absolute] }, dir))).toBe(true)
    expect(readFileSync(absolute, 'utf8')).toBe(MERMAID)
  })

  it('reads an option for any format outputs names', async () => {
    const dir = tmp()
    expect(
      Exit.isSuccess(
        await run(null, { outputs: ['er.md', 'er.svg'], theme: 'dark', nope: '1' }, dir),
      ),
    ).toBe(false)
    expect(
      Exit.isSuccess(await run(null, { outputs: ['er.md', 'er.svg'], theme: 'dark' }, dir)),
    ).toBe(true)
    const light = tmp()
    expect(Exit.isSuccess(await run(null, { outputs: ['er.svg'], theme: 'light' }, light))).toBe(
      true,
    )
    expect(readFileSync(path.join(dir, 'er.svg'), 'utf8')).not.toBe(
      readFileSync(path.join(light, 'er.svg'), 'utf8'),
    )
  })

  it('names every format when it refuses an option none of them reads', async () => {
    expect(failure(await run(null, { outputs: ['er.md', 'er.svg'], nope: '1' }, tmp()))).toBe(
      'Cause([Fail(GeneratorConfigError: Hekireki-ER does not read "nope" for the .md, .svg outputs; .md takes no options, .svg takes theme, wireStyle.)])',
    )
  })

  it.each([
    ['er.jpeg', '".jpeg"'],
    ['docs', 'nothing'],
  ])('refuses %s in outputs, which names no format', async (name, ending) => {
    expect(failure(await run(null, { outputs: ['er.md', name] }, tmp()))).toBe(
      `Cause([Fail(GeneratorConfigError: outputs for Hekireki-ER has to name files ending in .md, .dbml, .png, .svg; "${name}" ends in ${ending}.)])`,
    )
  })

  it('refuses an empty outputs, which would write nothing', async () => {
    expect(failure(await run(null, { outputs: [] }, tmp()))).toBe(
      'Cause([Fail(GeneratorConfigError: outputs for Hekireki-ER has to name at least one file.)])',
    )
  })

  // Two places to name files would leave it unclear which one wins, so a block uses one.
  it('refuses output and outputs together', async () => {
    const dir = tmp()
    expect(failure(await run(path.join(dir, 'er.md'), { outputs: ['er.svg'] }, dir))).toBe(
      'Cause([Fail(GeneratorConfigError: Hekireki-ER takes output or outputs, not both: output names one file, outputs lists several.)])',
    )
  })
})
