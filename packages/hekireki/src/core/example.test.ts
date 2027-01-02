import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterAll, describe, expect, it } from 'vite-plus/test'

import { runGenerate } from '../generate/index.js'
import { readBlocks } from '../schema/index.js'
import { GENERATORS } from './index.js'

/**
 * The example schema is generated with every generator at once and its output is committed under
 * `example/generated/`: `pnpm example` writes it with `prisma generate`. This runs
 * `hekireki generate` on the same schema, a block at a time, and compares byte for byte. So a
 * change to any generator that alters what a user gets is a visible diff, not a surprise, and
 * what `hekireki generate` writes is held to what `prisma generate` wrote.
 *
 * After an intentional change, refresh the golden files with `pnpm example` from the repository
 * root and commit the result.
 */
const EXAMPLE_DIR = path.resolve(import.meta.dirname, '../../../../example')
const schemaText = readFileSync(path.join(EXAMPLE_DIR, 'schema.prisma'), 'utf8')

// A copy of the schema in a directory of its own: every `output` resolves beside the copy as it
// does beside the original, so nothing is written over the golden files.
const outDir = mkdtempSync(path.join(tmpdir(), 'hekireki-example-'))
const schemaPath = path.join(outDir, 'schema.prisma')
writeFileSync(schemaPath, schemaText)

const blocks = Effect.runSync(readBlocks([{ path: schemaPath, content: schemaText }])).generators

/** Every file under a directory, as paths relative to it, sorted. */
function listFiles(dir: string, prefix = ''): readonly string[] {
  return (
    readdirSync(dir, { withFileTypes: true })
      .flatMap((entry) =>
        entry.isDirectory()
          ? listFiles(path.join(dir, entry.name), path.join(prefix, entry.name))
          : [path.join(prefix, entry.name)],
      )
      // oxlint-disable-next-line unicorn/no-array-sort -- the flatMap result is a fresh array; readdir order is not stable
      .sort()
  )
}

function pngsOf(files: readonly string[]) {
  return files.filter((file) => file.endsWith('.png'))
}

function textsOf(files: readonly string[]) {
  return files.filter((file) => !file.endsWith('.png'))
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** `hekireki generate` run for the one block of the copy: what each generator it ran failed with. */
async function generate(name: string) {
  const report = await Effect.runPromise(
    Effect.provide(runGenerate({ schemaPath, cwd: outDir, only: [name] }), NodeFileSystem.layer),
  )
  return report.generators.map((generator) => generator.error)
}

describe('example/schema.prisma', () => {
  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true })
  })

  // hekireki-docs is declared once per library it writes the queries in.
  it('declares every generator the package ships, once each and the docs once per client', () => {
    const providers = blocks.map((block) => block.provider.value)
    expect(new Set(providers)).toStrictEqual(
      new Set(Object.keys(GENERATORS).map((name) => `hekireki-${name}`)),
    )
    expect(providers.filter((provider) => provider !== 'hekireki-docs')).toHaveLength(
      Object.keys(GENERATORS).length - 1,
    )
    expect(
      blocks
        .filter((block) => block.provider.value === 'hekireki-docs')
        .map((block) => block.config['client']),
    ).toStrictEqual(['prisma', 'drizzle', 'kysely'])
  })

  describe.each(blocks.map((block) => [block.name, block] as const))('%s', (_name, block) => {
    // A block without `output` names its files in `outputs`, all in one directory.
    const output = block.output?.value ?? [block.config['outputs'] ?? ''].flat()[0] ?? ''
    // `generated/drizzle/schema.ts` names a file; the golden directory is the one that holds it.
    const goldenDir = path.join(
      EXAMPLE_DIR,
      path.extname(output) === '' ? output : path.dirname(output),
    )
    const actualDir = path.join(outDir, path.relative(EXAMPLE_DIR, goldenDir))

    it('reproduces the committed output under example/generated', async () => {
      // One generator ran, and it did not fail.
      expect(await generate(block.name)).toStrictEqual([null])

      const expected = listFiles(goldenDir)
      expect(expected.length).toBeGreaterThan(0)
      expect(listFiles(actualDir)).toStrictEqual(expected)

      // A raster depends on the fonts of the machine that drew it, so the PNG is checked for shape only.
      for (const file of pngsOf(expected)) {
        const actual = path.join(actualDir, file)
        const bytes = readFileSync(actual)
        expect(bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(true)
        expect(statSync(actual).size).toBeGreaterThan(1024)
      }
      // The whole text is compared so a mismatch prints a unified diff, named by its file.
      for (const file of textsOf(expected)) {
        expect({ file, content: readFileSync(path.join(actualDir, file), 'utf8') }).toStrictEqual({
          file,
          content: readFileSync(path.join(goldenDir, file), 'utf8'),
        })
      }
    })
  })
})
