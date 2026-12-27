import pkg from '@prisma/generator-helper'
import type { GeneratorOptions } from '@prisma/generator-helper'
import type { Effect, FileSystem } from 'effect'

import { DEFAULT_OUTPUT, GENERATORS } from '../core/index.js'
import { runWithFiles } from '../file/run.js'

export function registerGenerator(name: keyof typeof GENERATORS) {
  const { prettyName, handler } = GENERATORS[name]
  // Each generator fails in errors of its own; what Prisma is handed is the message of any of them.
  const generate: (
    options: GeneratorOptions,
  ) => Effect.Effect<unknown, { readonly message: string }, FileSystem.FileSystem> = handler
  pkg.generatorHandler({
    onManifest() {
      return { defaultOutput: DEFAULT_OUTPUT, prettyName }
    },
    onGenerate(options) {
      return runWithFiles(generate(options))
    },
  })
}
