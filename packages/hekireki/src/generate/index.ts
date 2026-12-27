import path from 'node:path'

import { enginesVersion } from '@prisma/engines'
import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'
import type { FileSystem } from 'effect'
import type * as z from 'zod'

import { GeneratorConfigError } from '../core/errors.js'
import { DEFAULT_OUTPUT, GENERATORS } from '../core/index.js'
import { environmentVariable } from '../database/url.js'
import { parseSchema, readBlocks, readSchemaFiles, schemaText } from '../schema/index.js'
import type { GeneratorDeclaration } from '../schema/index.js'
import { quotedList } from '../utils/index.js'

// `hekireki generate`: the generator blocks of a schema run in this process, each handed what
// `prisma generate` hands the generator it starts.

type Declaration = z.infer<typeof GeneratorDeclaration>

// Each generator fails in errors of its own; what is reported of any of them is its message.
type Handler = (
  options: GeneratorOptions,
) => Effect.Effect<unknown, { readonly message: string }, FileSystem.FileSystem>

const BY_COMMAND: ReadonlyMap<string, { readonly prettyName: string; readonly handler: Handler }> =
  new Map(
    Object.entries(GENERATORS).map(([name, generator]) => [`hekireki-${name}`, generator] as const),
  )

// The command a provider ends in: `hekireki-zod` as the README writes it, after a runner
// (`npx hekireki-zod`, `pnpm exec hekireki-zod`), or as a path to the binary.
const PROVIDER_COMMAND = /(?:^|[\s/\\])(?<command>hekireki-[\w-]+)$/u

/**
 * A setting of a block read as Prisma reads it: the text written, or the text of the variable
 * `env()` names. Where that variable is not set, its name.
 */
function readSetting(written: Declaration['provider']) {
  return Effect.gen(function* () {
    if (written.fromEnvVar === null) return { text: written.value, unset: null }
    const text = yield* environmentVariable(written.fromEnvVar)
    return text === null ? { text: null, unset: written.fromEnvVar } : { text, unset: null }
  })
}

/**
 * A block with the variables it names read: its provider, and the block as Prisma hands it to a
 * generator. `output` is resolved as Prisma resolves it, from the directory of the file that
 * declares the block, and is the generators' default without one. `binaryTargets` is empty where
 * Prisma names the platform of its engines: hekireki's generators run none.
 */
function resolveBlock(block: Declaration) {
  return Effect.gen(function* () {
    const dir = path.dirname(block.sourceFilePath)
    const provider = yield* readSetting(block.provider)
    const output =
      block.output === null
        ? { text: DEFAULT_OUTPUT, unset: null }
        : yield* readSetting(block.output)
    return {
      block,
      provider,
      outputUnset: output.unset,
      generator: {
        name: block.name,
        provider: block.provider,
        output:
          output.text === null ? null : { value: path.resolve(dir, output.text), fromEnvVar: null },
        config: block.config,
        binaryTargets: [],
        previewFeatures: block.previewFeatures,
        sourceFilePath: block.sourceFilePath,
        ...(block.output === null ? {} : { isCustomOutput: true }),
      },
    }
  })
}

type Resolved = Effect.Success<ReturnType<typeof resolveBlock>>

/** What `hekireki generate` says of a setting whose variable is not set. */
function unsetMessage(setting: string, variable: string) {
  return `${setting} names the environment variable ${variable}, which is not set.`
}

/** The blocks of other providers, which `hekireki generate` does not run, as one line. */
function leftToPrisma(skipped: readonly { readonly name: string; readonly provider: string }[]) {
  return `Left to prisma generate: ${skipped.map((block) => `${block.name} (${block.provider})`).join(', ')}`
}

/** Refuses a `--generator` name no block of the schema has, saying which names there are. */
function requireDeclared(
  blocks: readonly Declaration[],
  only: ReadonlySet<string>,
  schemaPath: string,
) {
  const declared = new Set(blocks.map((block) => block.name))
  const missing = [...only].filter((name) => !declared.has(name))
  return missing.length === 0
    ? Effect.void
    : Effect.fail(
        new GeneratorConfigError({
          message: `No generator named ${quotedList(missing)} in ${schemaPath}.\n   ${
            declared.size === 0
              ? 'The schema declares no generator.'
              : `The schema declares: ${[...declared].join(', ')}.`
          }`,
        }),
      )
}

/**
 * What is to be done with a block. One whose provider is another package's is left to Prisma. One
 * whose provider names a variable that is not set fails as its own, where Prisma refuses the
 * whole run: nothing says whose generator it is. The others are run.
 */
function planBlock(resolved: Resolved, otherGenerators: readonly Resolved['generator'][]) {
  const { block, provider } = resolved
  if (provider.unset !== null) {
    return {
      kind: 'failed',
      entry: {
        name: block.name,
        prettyName: block.name,
        output: null,
        error: unsetMessage('provider', provider.unset),
      },
    } as const
  }
  const command = PROVIDER_COMMAND.exec(provider.text)?.groups?.['command']
  return command === undefined
    ? ({ kind: 'left', name: block.name, provider: provider.text } as const)
    : ({ kind: 'run', command, resolved, otherGenerators } as const)
}

/**
 * One block, run: the generator its provider names, with the options Prisma would hand it. A
 * failure is the block's own and comes back as its message, so the blocks after it still run.
 */
function runBlock(input: {
  readonly block: Declaration
  readonly command: string
  /** The variable `output` names that is not set, if it names one. */
  readonly outputUnset: string | null
  readonly options: GeneratorOptions
}) {
  return Effect.gen(function* () {
    const generator = BY_COMMAND.get(input.command)
    const entry = {
      name: input.block.name,
      prettyName: generator?.prettyName ?? input.block.name,
      // Where the block's own `output` points. The default it is handed without one says nothing
      // of where its files went (`outputs` of Hekireki-ER), so none is reported.
      output: input.block.output === null ? null : (input.options.generator.output?.value ?? null),
    }
    if (generator === undefined) {
      return {
        ...entry,
        error: `${input.command} is not a generator of this hekireki: check the provider's spelling, or update hekireki.`,
      }
    }
    if (input.outputUnset !== null) {
      return { ...entry, error: unsetMessage('output', input.outputUnset) }
    }
    const error = yield* generator
      .handler(input.options)
      .pipe(Effect.match({ onFailure: (failure) => failure.message, onSuccess: () => null }))
    return { ...entry, error }
  })
}

/**
 * A block done: what is already known of one that failed before its generator was asked, or its
 * generator run on the block and on what every block of the schema is handed alike.
 */
function runTask(
  task: Exclude<ReturnType<typeof planBlock>, { readonly kind: 'left' }>,
  shared: Pick<GeneratorOptions, 'schemaPath' | 'dmmf' | 'datasources' | 'datamodel'>,
) {
  return Effect.gen(function* () {
    if (task.kind === 'failed') return task.entry
    return yield* runBlock({
      block: task.resolved.block,
      command: task.command,
      outputUnset: task.resolved.outputUnset,
      options: {
        ...shared,
        generator: task.resolved.generator,
        otherGenerators: [...task.otherGenerators],
        version: enginesVersion,
        allowNoModels: true,
      },
    })
  })
}

/**
 * `hekireki generate`: every generator block of the schema whose provider is one of hekireki's,
 * run here in declaration order, without `prisma generate` and the process it starts for each.
 * A block of another provider is left alone and named in the report; `only` keeps the blocks of
 * those names.
 *
 * What a generator is handed is what Prisma hands it: the block with its `output` resolved from
 * the file that declares it, the other blocks, the datasource, the DMMF, the schema's text and
 * path, and the version of the engines.
 */
export function runGenerate(input: {
  /** The schema file or directory, from `cwd` when relative. */
  readonly schemaPath: string
  readonly cwd: string
  /** The names of the blocks to run; none for every one. */
  readonly only: readonly string[]
}) {
  return Effect.gen(function* () {
    const schemaPath = path.resolve(input.cwd, input.schemaPath)
    const files = yield* readSchemaFiles(schemaPath)
    const { dmmf } = yield* parseSchema(files)
    const { generators, datasources } = yield* readBlocks(files)
    const only = new Set(input.only)
    yield* requireDeclared(generators, only, schemaPath)
    const resolved = yield* Effect.forEach(generators, resolveBlock, { concurrency: 1 })
    const configs = resolved.map(({ generator }) => generator)
    const plans = resolved.flatMap((block, index) =>
      only.size === 0 || only.has(block.block.name)
        ? [planBlock(block, configs.toSpliced(index, 1))]
        : [],
    )
    const skipped = plans.flatMap((plan) =>
      plan.kind === 'left' ? [{ name: plan.name, provider: plan.provider }] : [],
    )
    const tasks = plans.flatMap((plan) => (plan.kind === 'left' ? [] : [plan]))
    if (tasks.length === 0) {
      return yield* new GeneratorConfigError({
        message: `No hekireki generator to run in ${schemaPath}.\n   ${
          skipped.length === 0
            ? 'Add a generator block whose provider is one of hekireki\'s, such as "hekireki-zod": the README lists them.'
            : `${leftToPrisma(skipped)}.`
        }`,
      })
    }
    const shared = { schemaPath, dmmf, datasources, datamodel: schemaText(files) }
    const results = yield* Effect.forEach(tasks, (task) => runTask(task, shared), {
      concurrency: 1,
    })
    return { schemaPath, generators: results, skipped }
  })
}

type GenerateReport = Effect.Success<ReturnType<typeof runGenerate>>

/**
 * The lines `hekireki generate` prints when it is done. An output is shown from `cwd`, or whole
 * where it lies outside it; a block that writes no `output` is named alone.
 */
export function generateBanner(report: GenerateReport, cwd: string) {
  const failed = report.generators.filter((generator) => generator.error !== null).length
  const count = `${report.generators.length} generator${report.generators.length === 1 ? '' : 's'}`
  const lines = report.generators.map((generator) => {
    if (generator.error !== null) {
      return `   ✗ ${generator.prettyName}: ${generator.error.replaceAll('\n', '\n     ')}`
    }
    if (generator.output === null) return `   ✓ ${generator.prettyName}`
    const relative = path.relative(cwd, generator.output)
    return `   ✓ ${generator.prettyName} to ${relative.startsWith('..') ? generator.output : relative || '.'}`
  })
  return [
    `⚡️ Ran ${count}${failed === 0 ? '' : `, ${failed} failed`}`,
    `   Schema: ${report.schemaPath}`,
    ...lines,
    ...(report.skipped.length === 0 ? [] : [`   ${leftToPrisma(report.skipped)}`]),
  ].join('\n')
}
