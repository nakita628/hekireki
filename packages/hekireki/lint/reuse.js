// Rules that keep a reusable function in one place, and written once.
//
// The place is src/utils/index.ts for a function that needs nothing but its arguments, which is what
// `one-utils-module`, `standalone-function` and `single-responsibility` hold it to. One that needs
// more (a table, a package, Prisma's types, another function) is in the directory of its subject.
//
// `no-restated-util` and `no-duplicate-function` read the sources, so there is no list to keep. A
// function exported from one of those places is known the moment it is written there, and code
// elsewhere that says the same is reported with the name to import; a function two other modules
// both hold is reported as one that belongs there. lint/code-tree.js says when two pieces of code
// are the same.

import path from 'node:path'
import { runInNewContext } from 'node:vm'

import {
  chainOf,
  childrenOf,
  digestOf,
  isFunction,
  outsideNames,
  readModule,
  readProject,
  restates,
  shapeOf,
  treeOf,
  unwrap,
} from './code-tree.js'
import { TEST_FILE, filenameOf } from './helpers.js'

const PACKAGE = path.join(import.meta.dirname, '..')
const SOURCES = path.join(PACKAGE, 'src')
// The functions that need nothing.
const UTILS = path.join(SOURCES, 'utils', 'index.ts')
// The directories of those that need something, each named for its subject.
const SUBJECTS = ['annotation', 'literal', 'naming', 'prisma', 'sql']
const SUBJECT_NAMES = SUBJECTS.map((subject) => `src/${subject}`).join(', ')

// The fewest words (names from outside, property names, literals, operators) that make code worth
// a function: `x.dbName ?? x.name` has three. Shorter code is a call of a built-in or a projection
// (`Array.isArray(x)`), which another name makes no shorter.
const MIN_WORDS = 3

// `utils` as a directory or a module, anywhere on a path.
const UTILS_NAME = /(^|\/)utils?(\/|\.tsx?$)/u
const UTILS_MODULE = /^src\/utils\/index(\.test)?\.ts$/u

// The names JavaScript itself has: a new context holds them, and nothing of Node's or a browser's.
const LANGUAGE = new Set(runInNewContext('Object.getOwnPropertyNames(globalThis)'))

/**
 * The path of a module as a person names it.
 *
 * @param file - an absolute path
 * @returns the path from the package, with `/` separators
 */
function shown(file) {
  return path.relative(PACKAGE, file).split(path.sep).join('/')
}

/**
 * Functions by what code has to be like to be compared with them.
 *
 * @param functions - the functions, from `readModule`
 * @returns `byDigest`, for a function that may be one of them written again, and `byShape`, for an
 *   expression that may say what one of them returns
 */
export function indexFunctions(functions) {
  const known = functions.filter((one) => one.words >= MIN_WORDS)
  const open = known.filter((one) => one.expression !== null && one.expression.words >= MIN_WORDS)
  return {
    byDigest: Map.groupBy(known, (one) => one.digest),
    byShape: Map.groupBy(open, (one) => one.expression.shape),
  }
}

/**
 * The code in a module that says what a shared function does.
 *
 * @param program - the module's AST
 * @param module - the module, from `readModule`
 * @param utils - the functions to look for, from `indexFunctions`
 * @returns the node of each, and the function it restates; the function itself is not one
 */
export function restatements(program, module, utils) {
  // What a piece of code restates: of several, the one that says the most.
  function restatedBy(node, isOther) {
    if (isFunction(node)) {
      return utils.byDigest
        .get(digestOf(treeOf(node, module.resolve)))
        ?.find((util) => isOther(util))
    }
    const candidates = (utils.byShape.get(shapeOf(node)) ?? []).filter((util) => isOther(util))
    if (candidates.length === 0) return undefined
    const tree = treeOf(node, module.resolve)
    return candidates
      .filter((util) => restates(util.expression, tree))
      .toSorted((a, b) => b.expression.words - a.expression.words)[0]
  }
  function visit(wrapped, chain, isOther) {
    const node = unwrap(wrapped)
    // `a || b` inside `a || b || c` is a part of the chain already looked at whole.
    const own = chainOf(node)
    const util = own !== null && own === chain ? undefined : restatedBy(node, isOther)
    const found = util === undefined ? [] : [{ node, util }]
    if (util !== undefined && isFunction(node)) return found
    return [...found, ...childrenOf(node).flatMap((child) => visit(child, own, isOther))]
  }
  return program.body.flatMap((statement) => {
    const declaration = statement.declaration ?? statement
    const names = new Set(
      [declaration, ...(declaration.declarations ?? [])].map((one) => one.id?.name),
    )
    return visit(statement, null, (util) => util.file !== module.file || !names.has(util.name))
  })
}

/**
 * The functions that are written a second time, in their own module or in another.
 *
 * @param functions - functions of one module, from `readModule`
 * @param others - the functions to look for, from `indexFunctions`
 * @returns the node of each, and its twin
 */
export function twins(functions, others) {
  return functions.flatMap(({ name, file, node, digest }) => {
    const twin = others.byDigest.get(digest)?.find((one) => one.file !== file || one.name !== name)
    return twin === undefined ? [] : [{ node, twin }]
  })
}

// The package's sources, read by the first file under lint and kept for the rest of the run: the
// functions that are there to be shared, and those that are no-duplicate-function's to report.
const PROJECTS = new Map()

function projectOf(directory) {
  if (!PROJECTS.has(directory)) {
    const { functions, moduleAt } = readProject(directory)
    const { utils = [], rest = [] } = Object.groupBy(functions, (one) =>
      isShared(one) ? 'utils' : 'rest',
    )
    PROJECTS.set(directory, { moduleAt, utils: indexFunctions(utils), rest: indexFunctions(rest) })
  }
  return PROJECTS.get(directory)
}

// The file under lint, which both rules read.
const MODULES = new WeakMap()

function moduleOf(program, file, moduleAt) {
  if (!MODULES.has(program)) MODULES.set(program, readModule(program, file, moduleAt))
  return MODULES.get(program)
}

function isShared(one) {
  return (
    one.isExported &&
    (one.file === UTILS ||
      SUBJECTS.some((subject) => one.file.startsWith(path.join(SOURCES, subject) + path.sep)))
  )
}

// `flag: boolean` or `flag = false`.
function isFlag(param) {
  const { left: bound = param, right: preset } = param
  return (
    bound.typeAnnotation?.typeAnnotation.type === 'TSBooleanKeyword' ||
    typeof preset?.value === 'boolean'
  )
}

export const reuseRules = {
  // Why: `utils` is one module, so there is one place to look for a function before writing it, and
  //      one to add it to. A directory of them, or a second `utils`, is another place to look.
  //   NG: src/utils/case.ts, src/utils/naming/case.ts, src/studio/lib/utils.ts
  //   OK: src/utils/index.ts
  'one-utils-module': {
    meta: { docs: { description: '`utils` is the one module src/utils/index.ts' } },
    create(context) {
      // From the package, so a `utils` folder above the checkout is not counted.
      const file = shown(filenameOf(context))
      if (!UTILS_NAME.test(file) || UTILS_MODULE.test(file)) return {}
      return {
        Program(node) {
          context.report({
            node,
            message: `\`utils\` is one module, \`src/utils/index.ts\`: a function that needs nothing but its arguments goes there. One that needs more goes in the directory of its subject (${SUBJECT_NAMES}), or beside what calls it.`,
          })
        },
      }
    },
  },

  // Why: a function of `utils` can be read, tested and moved by itself, and runs in Node and in the
  //      browser alike, because it needs nothing but its arguments and the language. One that needs
  //      more is easier to understand beside it.
  //   NG: import type { DMMF } from '@prisma/generator-helper'
  //   NG: const LIMITS = new Map([['mysql', 64]])
  //   NG: export function issueText(issues) { return issueLines(issues).join('; ') }
  //   NG: export function decoded(text) { return Buffer.from(text, 'base64') }
  //   OK: export function lowerFirst(text) { return text.charAt(0).toLowerCase() + text.slice(1) }
  'standalone-function': {
    meta: { docs: { description: 'a function of utils needs nothing but its arguments' } },
    create(context) {
      if (TEST_FILE.test(filenameOf(context))) return {}
      const instead = `A function that needs more than its arguments goes in the directory of its subject (${SUBJECT_NAMES}).`
      return {
        ExportNamedDeclaration({ declaration }) {
          if (declaration?.type !== 'FunctionDeclaration') return
          const { id } = declaration
          for (const name of outsideNames(declaration)) {
            // A function that calls itself is still one function.
            if (name === id.name || LANGUAGE.has(name)) continue
            context.report({
              node: id,
              message: `\`${id.name}\` needs \`${name}\`, which is neither an argument nor part of the language: write out here what it takes from it, or take that as an argument. ${instead}`,
            })
          }
        },
        // `Parameters<typeof other>`: the type of another function is one more thing to need.
        TSTypeQuery(node) {
          context.report({
            node,
            message: `\`utils\` takes no type from another declaration: write the type out. ${instead}`,
          })
        },
        Program({ body }) {
          for (const statement of body) {
            if (
              statement.type === 'ExportNamedDeclaration' &&
              statement.declaration?.type === 'FunctionDeclaration'
            ) {
              continue
            }
            context.report({
              node: statement,
              message:
                statement.type === 'ImportDeclaration'
                  ? `\`utils\` imports nothing, not a type either. ${instead}`
                  : `\`utils\` holds exported functions and nothing else. ${instead}`,
            })
          }
        },
      }
    },
  },

  // Why: a function that does one thing can be named for it, and is what the next caller needs too.
  //      A flag makes it do one thing or another, and says at the call neither which nor why; an
  //      `And` in its name owns up to two. How long and how branched it may be is in vite.config.ts.
  //   NG: export function getBool(value: unknown, fallback = false)
  //   NG: export function trimAndLower(text: string)
  //   OK: a function for each; a lone boolean, which is what the function is about
  'single-responsibility': {
    meta: { docs: { description: 'a function of utils does one thing' } },
    create(context) {
      return {
        ExportNamedDeclaration({ declaration }) {
          if (declaration?.type !== 'FunctionDeclaration') return
          const { id, params } = declaration
          const flag = params.length > 1 ? params.find((param) => isFlag(param)) : undefined
          if (flag !== undefined) {
            context.report({
              node: flag,
              message: `A flag makes \`${id.name}\` do one thing or another: write a function for each.`,
            })
          }
          if (/[a-z\d]And[A-Z]/u.test(id.name)) {
            context.report({
              node: id,
              message: `\`${id.name}\` does two things by its own name: write a function for each.`,
            })
          }
        },
      }
    },
  },

  // Why: a shared function is worth having only while it is the one that is called. Written out
  //      again elsewhere, a fix to one leaves the other as it was, and the next reader cannot tell
  //      whether the two differ on purpose. Whatever `utils` and the subjects' directories export is
  //      looked for, whatever its parameters are called and however the text is put together. Only
  //      `utils` itself is left out: its functions stand alone, so one may say what another does.
  //   NG: const column = field.dbName ?? field.name
  //   NG: function lower(text) { return text.charAt(0).toLowerCase() + text.slice(1) }
  //   OK: const column = dbNameOf(field)
  'no-restated-util': {
    meta: { docs: { description: 'a shared function is called, not written again' } },
    create(context) {
      const file = filenameOf(context)
      if (TEST_FILE.test(file) || file === UTILS) return {}
      return {
        Program(program) {
          const { utils, moduleAt } = projectOf(SOURCES)
          const module = moduleOf(program, file, moduleAt)
          for (const { node, util } of restatements(program, module, utils)) {
            context.report({
              node: node.id ?? node,
              message: `\`${util.name}\` of ${shown(util.file)} says this: ${util.file === file ? 'call' : 'import'} it instead of writing it again.`,
            })
          }
        },
      }
    },
  },

  // Why: the second copy is where a function becomes a reusable one. Reported there, it is shared
  //      while there are two of it; unreported, there are five, each a little different. Two
  //      functions are one when they do the same with the same helpers: names, types and layout
  //      aside.
  //   NG: function isMoney(field) { … }     // in src/helper/django.ts and in src/helper/gorm.ts
  //   OK: import { isMoney } from '../prisma/native-type.js'   // in both
  'no-duplicate-function': {
    meta: { docs: { description: 'a function is written in one module' } },
    create(context) {
      const file = filenameOf(context)
      if (TEST_FILE.test(file)) return {}
      return {
        Program(program) {
          const { rest, moduleAt } = projectOf(SOURCES)
          const { functions } = moduleOf(program, file, moduleAt)
          // A shared function is no-restated-util's to report, at the other one. That rule leaves
          // `utils` alone, so two of its functions that are the same are reported here.
          const found =
            file === UTILS
              ? twins(functions, indexFunctions(functions))
              : twins(
                  functions.filter((one) => !isShared(one)),
                  rest,
                )
          for (const { node, twin } of found) {
            context.report({
              node: node.id ?? node,
              message:
                twin.file === file
                  ? `\`${twin.name}\` of this module is the same function: keep one.`
                  : `${shown(twin.file)} holds this function too, as \`${twin.name}\`. Write it once and import it in both: from \`src/utils/index.ts\` when it needs nothing but its arguments, else from the directory of its subject, or the one both are in.`,
            })
          }
        },
      }
    },
  },
}
