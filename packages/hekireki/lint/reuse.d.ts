// reuse.js is part of the oxlint JS plugin, so it is written in plain JS. Types are only needed
// for the parts the verification suite touches.
import type { ParseResult } from 'oxc-parser'

import type { ReadFunction, ReadModule } from './code-tree.js'

type FunctionIndex = {
  readonly byDigest: ReadonlyMap<string, readonly ReadFunction[]>
  readonly byShape: ReadonlyMap<string, readonly ReadFunction[]>
}

/** Functions by what code has to be like to be compared with them. */
export declare function indexFunctions(functions: readonly ReadFunction[]): FunctionIndex

/** Behind `custom/no-restated-util`: the code of a module that says what one of the utils does. */
export declare function restatements(
  program: ParseResult['program'],
  module: ReadModule,
  utils: FunctionIndex,
): readonly { readonly node: ReadFunction['node']; readonly util: ReadFunction }[]

/** Behind `custom/no-duplicate-function`: the functions written a second time. */
export declare function twins(
  functions: readonly ReadFunction[],
  others: FunctionIndex,
): readonly { readonly node: ReadFunction['node']; readonly twin: ReadFunction }[]

export declare const reuseRules: Record<string, unknown>
