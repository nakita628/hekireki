// code-tree.js is part of the oxlint JS plugin, so it is written in plain JS. Types are only needed
// for the parts the verification suite touches.
import type { ParseResult } from 'oxc-parser'

type Program = ParseResult['program']

/** A function at the top of a module, as code that can be compared. */
export type ReadFunction = {
  readonly name: string
  readonly file: string
  readonly isExported: boolean
  readonly node: { readonly start: number; readonly end: number }
  readonly digest: string
  readonly words: number
}

export type ReadModule = {
  readonly file: string
  readonly functions: readonly ReadFunction[]
  readonly digests: ReadonlyMap<string, string>
}

/** A module as the rules of reuse.js read it. */
export declare function readModule(
  program: Program,
  file: string,
  moduleAt?: (path: string) => ReadModule | undefined,
): ReadModule
