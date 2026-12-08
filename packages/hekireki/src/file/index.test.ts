import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect, Fiber, Stream } from 'effect'
import type { FileSystem, PlatformError } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import {
  importFromProject,
  ProjectImportError,
  exists,
  isDirectory,
  makeDirectory,
  readDirectory,
  readFile,
  watch,
  writeFile,
} from './index.js'

const dirs: string[] = []

function removeDirs() {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
}

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-file-'))
  dirs.push(dir)
  return dir
}

function run<A>(effect: Effect.Effect<A, PlatformError.PlatformError, FileSystem.FileSystem>) {
  return Effect.runPromise(Effect.provide(effect, NodeFileSystem.layer))
}

function fail(effect: Effect.Effect<unknown, PlatformError.PlatformError, FileSystem.FileSystem>) {
  return Effect.runPromise(Effect.provide(Effect.flip(effect), NodeFileSystem.layer))
}

describe('readFile', () => {
  afterEach(removeDirs)

  it('reads UTF-8 text, including multibyte characters and empty files', async () => {
    const dir = tmp()
    writeFileSync(path.join(dir, 'a.txt'), 'こんにちは 🌏')
    writeFileSync(path.join(dir, 'empty.txt'), '')
    expect(await run(readFile(path.join(dir, 'a.txt')))).toBe('こんにちは 🌏')
    expect(await run(readFile(path.join(dir, 'empty.txt')))).toBe('')
  })

  it('fails with a NotFound platform error for a missing file', async () => {
    const file = path.join(tmp(), 'missing.txt')
    const error = await fail(readFile(file))
    expect(error.message).toBe(`NotFound: FileSystem.readFile (${file})`)
  })
})

describe('writeFile and makeDirectory', () => {
  afterEach(removeDirs)

  it('writes text and bytes into a directory created with its parents', async () => {
    const dir = tmp()
    const nested = path.join(dir, 'a', 'b')
    await run(makeDirectory(nested))
    await run(makeDirectory(nested))
    await run(writeFile(path.join(nested, 'text.txt'), 'hello'))
    await run(writeFile(path.join(nested, 'bytes.bin'), new Uint8Array([1, 2, 3])))
    expect(readFileSync(path.join(nested, 'text.txt'), 'utf8')).toBe('hello')
    expect([...readFileSync(path.join(nested, 'bytes.bin'))]).toStrictEqual([1, 2, 3])
    expect(statSync(nested).isDirectory()).toBe(true)
  })

  it('fails when the parent directory does not exist', async () => {
    const file = path.join(tmp(), 'nope', 'x.txt')
    const error = await fail(writeFile(file, 'x'))
    expect(error.message).toBe(`NotFound: FileSystem.writeFile (${file})`)
  })
})

describe('readDirectory, exists and isDirectory', () => {
  afterEach(removeDirs)

  it('lists entries and tells files from directories', async () => {
    const dir = tmp()
    writeFileSync(path.join(dir, 'schema.prisma'), '')
    await run(makeDirectory(path.join(dir, 'sub')))
    const names = await run(readDirectory(dir))
    expect(new Set(names)).toStrictEqual(new Set(['schema.prisma', 'sub']))
    expect(await run(isDirectory(dir))).toBe(true)
    expect(await run(isDirectory(path.join(dir, 'schema.prisma')))).toBe(false)
    expect(await run(exists(path.join(dir, 'schema.prisma')))).toBe(true)
    expect(await run(exists(path.join(dir, 'missing')))).toBe(false)
  })

  it('isDirectory fails for a missing path', async () => {
    const missing = path.join(tmp(), 'missing')
    const error = await fail(isDirectory(missing))
    expect(error.message).toBe(`NotFound: FileSystem.stat (${missing})`)
  })
})

describe('watch', () => {
  afterEach(removeDirs)

  it('emits an event with the file name when a file in the directory changes', async () => {
    const dir = tmp()
    const file = path.join(dir, 'schema.prisma')
    writeFileSync(file, 'a')
    const events = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* watch(dir).pipe(Stream.take(1), Stream.runCollect, Effect.forkChild)
        yield* Effect.sleep('200 millis')
        writeFileSync(file, 'b')
        return yield* Fiber.join(fiber).pipe(Effect.timeout('3 seconds'))
      }).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect([...events]).toStrictEqual([{ _tag: 'Update', path: 'schema.prisma' }])
  })

  it('fails for a missing directory', async () => {
    const missing = path.join(tmp(), 'missing')
    const error = await fail(Stream.runDrain(watch(missing)))
    expect(error.message).toBe(`NotFound: FileSystem.stat (${missing})`)
  })
})

describe('importFromProject', () => {
  afterEach(removeDirs)

  const project = path.resolve(import.meta.dirname, '..', '..')

  it('loads a package as the project resolves it', async () => {
    const dir = tmp()
    const installed = path.join(dir, 'node_modules', 'installed')
    mkdirSync(installed, { recursive: true })
    writeFileSync(
      path.join(installed, 'package.json'),
      '{ "name": "installed", "type": "module", "main": "index.js" }',
    )
    writeFileSync(path.join(installed, 'index.js'), 'export const answer = 42\n')
    const loaded: unknown = await Effect.runPromise(importFromProject('installed', dir))
    expect({ ...(loaded as object) }).toStrictEqual({ answer: 42 })
  })

  it('says which package the project could not load, and from where', async () => {
    const failure = await Effect.runPromise(
      Effect.flip(importFromProject('hekireki-no-such-package', project)),
    )
    expect(failure).toStrictEqual(
      new ProjectImportError({
        specifier: 'hekireki-no-such-package',
        cwd: project,
        message: `Cannot find module 'hekireki-no-such-package'\nRequire stack:\n- ${path.join(project, 'package.json')}`,
      }),
    )
  })
})
