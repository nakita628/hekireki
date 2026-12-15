import { Effect } from 'effect'

import { externalProblem } from '../generator/void.js'
import type { ExternalTables } from '../helper/drizzle.js'
import { GeneratorConfigError } from './errors.js'

/**
 * `external`, when it can be written as an import.
 *
 * @param external - the tables another module declares, undefined without any
 * @param generator - the generator's name, as the error says it
 */
export function checkedExternal(external: ExternalTables | undefined, generator: string) {
  return Effect.gen(function* () {
    const problem = external === undefined ? null : externalProblem(external)
    if (problem !== null) {
      return yield* new GeneratorConfigError({ message: `${generator}: ${problem}.` })
    }
    return external
  })
}

/**
 * The tables another module declares, as a generator block names them: `externalModule` is the
 * module, and each entry of `external` a table and its export, `"user:userTable"`.
 *
 * @param module - `externalModule` of the block, undefined when left out
 * @param entries - `external` of the block
 * @param generator - the generator's name, as the error says it
 */
export function blockExternal(
  module: string | undefined,
  entries: readonly string[],
  generator: string,
) {
  return Effect.gen(function* () {
    if (module === undefined && entries.length === 0) return undefined
    if (module === undefined) {
      return yield* new GeneratorConfigError({
        message: `${generator}: \`external\` needs \`externalModule\`, the module that exports the tables (externalModule = "@auth-schema").`,
      })
    }
    const pairs = entries.map((entry) => {
      const colon = entry.lastIndexOf(':')
      return { entry, table: entry.slice(0, Math.max(colon, 0)), name: entry.slice(colon + 1) }
    })
    const malformed = pairs.find((pair) => pair.table === '' || pair.name === '')
    if (malformed !== undefined) {
      return yield* new GeneratorConfigError({
        message: `${generator}: an \`external\` entry is a table and its export, "user:userTable": ${malformed.entry}`,
      })
    }
    return yield* checkedExternal(
      { module, tables: Object.fromEntries(pairs.map((pair) => [pair.table, pair.name])) },
      generator,
    )
  })
}
