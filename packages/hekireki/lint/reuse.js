// Rules that keep a reusable function in one place: src/utils, one subject to a directory.
//
// They read the sources, so there is no list to keep. A function exported from src/utils is known
// the moment it is written there, and code elsewhere that says the same is reported with the name
// to import; a function two other modules both hold is reported as one that belongs there.
// lint/code-tree.js says when two pieces of code are the same.

import path from 'node:path'

import {
  chainOf,
  childrenOf,
  digestOf,
  isFunction,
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
const UTILS = path.join(SOURCES, 'utils') + path.sep

// The fewest words (names from outside, property names, literals, operators) that make code worth
// a function: `x.dbName ?? x.name` has three. Shorter code is a call of a built-in or a projection
// (`Array.isArray(x)`), which another name makes no shorter.
const MIN_WORDS = 3

// `utils` as a directory or a module, anywhere on a path.
const UTILS_NAME = /(^|\/)utils?(\/|\.tsx?$)/u
// A module of one subject: src/utils/<subject>/<module>.ts.
const UTILS_MODULE = /^src\/utils\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)(\.test)?\.tsx?$/u
// Names that say nothing about what is inside, which is `utils` again one level down.
const NO_SUBJECT = new Set([
  'common',
  'function',
  'functions',
  'general',
  'helper',
  'helpers',
  'lib',
  'misc',
  'other',
  'shared',
  'tools',
  'util',
  'utils',
])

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
 * The code in a module that says what one of `utils` does.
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
// functions src/utils exports, and those that are no-duplicate-function's to report.
const PROJECTS = new Map()

function projectOf(directory) {
  if (!PROJECTS.has(directory)) {
    const { functions, moduleAt } = readProject(directory)
    const { utils = [], rest = [] } = Object.groupBy(functions, (one) =>
      isUtil(one) ? 'utils' : 'rest',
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

function isUtil(one) {
  return one.isExported && one.file.startsWith(UTILS)
}

export const reuseRules = {
  // Why: `utils` says where a reusable function goes and nothing about what it holds, so left to
  //      itself it grows into the module everything imports and nobody can describe. There is one
  //      `utils`, and in it a directory for each subject, whose name says what does not belong
  //      there. A reader looks in one place, and finds the function by what it is about.
  //   NG: src/utils/index.ts, src/utils/case.ts      // no subject
  //   NG: src/utils/common/index.ts                  // a name that is `utils` again
  //   NG: src/studio/lib/utils.ts                    // a second place to look
  //   OK: src/utils/naming/case.ts
  'utils-by-subject': {
    meta: { docs: { description: 'reusable functions live in src/utils/<subject>/<module>.ts' } },
    create(context) {
      // From the package, so a `utils` folder above the checkout is not counted.
      const file = shown(filenameOf(context))
      if (!UTILS_NAME.test(file)) return {}
      const names = UTILS_MODULE.exec(file)?.slice(1, 3) ?? ['utils']
      if (!names.some((name) => NO_SUBJECT.has(name))) return {}
      return {
        Program(node) {
          context.report({
            node,
            message:
              'A reusable function goes in `src/utils/<subject>/<module>.ts`, the subject named for what it holds (naming, prisma, literal, list, ...). `src/utils` has no module of its own, no subject called `common` or `helpers`, and there is no other `utils`.',
          })
        },
      }
    },
  },

  // Why: a function in src/utils is worth having only while it is the one that is called. Written
  //      out again elsewhere, a fix to one leaves the other as it was, and the next reader cannot
  //      tell whether the two differ on purpose. src/utils is the list: whatever it exports is
  //      looked for, whatever its parameters are called and however the text is put together.
  //   NG: const column = field.dbName ?? field.name
  //   NG: function lower(text) { return text.charAt(0).toLowerCase() + text.slice(1) }
  //   OK: const column = dbNameOf(field)
  'no-restated-util': {
    meta: { docs: { description: 'a function of src/utils is called, not written again' } },
    create(context) {
      const file = filenameOf(context)
      if (TEST_FILE.test(file)) return {}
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

  // Why: the second copy is where a function becomes a reusable one. Reported there, it moves to
  //      src/utils while there are two of it; unreported, there are five, each a little different.
  //      Two functions are one when they do the same with the same helpers: names, types and
  //      layout aside.
  //   NG: function isMoney(field) { … }     // in src/helper/django.ts and in src/helper/gorm.ts
  //   OK: import { isMoney } from '../utils/prisma/native-type.js'   // in both
  'no-duplicate-function': {
    meta: { docs: { description: 'a function is written in one module' } },
    create(context) {
      const file = filenameOf(context)
      if (TEST_FILE.test(file)) return {}
      return {
        Program(program) {
          const { rest, moduleAt } = projectOf(SOURCES)
          const { functions } = moduleOf(program, file, moduleAt)
          // A function src/utils exports is no-restated-util's to report, at the other one.
          const own = functions.filter((one) => !isUtil(one))
          for (const { node, twin } of twins(own, rest)) {
            context.report({
              node: node.id ?? node,
              message: `${shown(twin.file)} holds this function too, as \`${twin.name}\`. Write it once and import it in both: in \`src/utils/<subject>\` when it only takes values and returns one, else in the directory both are in.`,
            })
          }
        },
      }
    },
  },
}
