// Code as something that can be compared: what lint/reuse.js finds a function written twice with.
//
// Two pieces of code have the same tree when they differ only in what a reader would not call a
// difference: the names of parameters and locals, type annotations, parentheses, `a + b` for
// `${a}${b}`, a `return` with or without its braces. A name from outside is told apart by what it
// stands for, so two functions that each call a helper of their own are the same function when
// the helpers are, and not when only the helpers' names are.

import { hash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { parseSync, visitorKeys } from 'oxc-parser'

import { TEST_FILE } from './helpers.js'

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
const DECLARATIONS = new Set(['VariableDeclaration', 'FunctionDeclaration', 'ClassDeclaration'])
// Nodes that wrap an expression and leave its value alone.
const WRAPPERS = new Set([
  'ParenthesizedExpression',
  'ChainExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
])
// What tells two nodes of one type apart besides their children.
const FLAGS = ['computed', 'optional', 'kind', 'method', 'static', 'delegate', 'await', 'prefix']
// The parts of a tree that are a word of the code: a name, a value or an operator it is written with.
const WORDS = new Set(['key', 'literal', 'regex', 'global', 'import', 'own', 'tag', 'operator'])

/**
 * The expression inside parentheses, a cast or an optional chain.
 *
 * @param node - an expression
 * @returns the innermost expression
 */
export function unwrap(node) {
  return WRAPPERS.has(node.type) ? unwrap(node.expression) : node
}

/**
 * The nodes right below a node that say what the code does: a type says nothing about it.
 *
 * @param node - any node
 * @returns its children in source order
 */
export function childrenOf(node) {
  return visitorKeys[node.type]
    .flatMap((key) => node[key])
    .filter((child) => isNode(child) && !isType(child))
}

function isNode(value) {
  return typeof value === 'object' && value !== null && typeof value.type === 'string'
}

function isType(node) {
  return node.type.startsWith('TS') && !WRAPPERS.has(node.type)
}

/**
 * Whether a node is a function with a body, whichever way it is written.
 *
 * @param node - any node
 * @returns true for a declaration, a function expression and an arrow
 */
export function isFunction(node) {
  return FUNCTIONS.has(node.type) && isNode(node.body)
}

/**
 * The operator that strings an expression together out of parts: `a || b || c` is three parts of
 * `||`, and text put together by `+` or in a template literal is parts of `+`.
 *
 * @param node - an expression
 * @returns the operator, or null for an expression that is not a chain
 */
export function chainOf(node) {
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0 ? null : '+'
  if (node.type === 'LogicalExpression') return node.operator
  return node.type === 'BinaryExpression' && node.operator === '+' ? '+' : null
}

function partsOf(node, operator) {
  const inner = unwrap(node)
  if (chainOf(inner) !== operator) return [inner]
  if (inner.type !== 'TemplateLiteral') {
    return [...partsOf(inner.left, operator), ...partsOf(inner.right, operator)]
  }
  return inner.quasis
    .flatMap(({ value }, at) => [{ type: 'Literal', value: value.cooked }, inner.expressions[at]])
    .filter((part) => part !== undefined && part.value !== '')
    .flatMap((part) => partsOf(part, operator))
}

// The names a pattern binds: `x`, `{ a, b: c }`, `[x, ...rest]`, `x = 1`.
function boundNames(pattern) {
  switch (pattern?.type) {
    case 'Identifier': {
      return [pattern.name]
    }
    case 'ObjectPattern': {
      return pattern.properties.flatMap((property) => boundNames(property.value ?? property))
    }
    case 'ArrayPattern': {
      return pattern.elements.flatMap((element) => boundNames(element))
    }
    case 'RestElement': {
      return boundNames(pattern.argument)
    }
    case 'AssignmentPattern': {
      return boundNames(pattern.left)
    }
    default: {
      return []
    }
  }
}

// The names declared under a node, down to where another function starts.
function declaredNames(node) {
  if (node.type === 'FunctionDeclaration') return boundNames(node.id)
  if (isFunction(node)) return []
  const own = node.type === 'VariableDeclarator' ? node.id : node.param
  return [...boundNames(own), ...childrenOf(node).flatMap((child) => declaredNames(child))]
}

// A function's parameters and locals, each with its place, which is what stands for it in a tree.
function localsOf(fn) {
  const names = [...fn.params.flatMap((param) => boundNames(param)), ...declaredNames(fn.body)]
  return new Map([...new Set(names)].map((name, place) => [name, place]))
}

// The nodes that are a word of the code, or hold one: how each is written in a tree. `tree` makes
// the tree of a node below it, and `nameTree` that of a name.
const WORD_TREES = {
  Identifier: (node, { nameTree }) => nameTree(node.name),
  JSXIdentifier: (node, { nameTree }) =>
    /^[A-Z]/u.test(node.name) ? nameTree(node.name) : ['tag', node.name],
  Literal: (node) =>
    node.regex
      ? ['regex', node.regex.pattern, node.regex.flags]
      : ['literal', typeof node.value, String(node.value)],
  JSXText: (node) => ['literal', 'string', node.value.trim()],
  // One without an expression in it: the others are a chain.
  TemplateLiteral: (node) => ['literal', 'string', node.quasis[0].value.cooked],
  MemberExpression: (node, { tree }) => [
    'member',
    node.optional === true,
    tree(node.object),
    node.computed ? tree(node.property) : ['key', node.property.name],
  ],
  Property: (node, { tree }) => [
    'property',
    node.computed ? tree(node.key) : ['key', String(node.key.name ?? node.key.value)],
    tree(node.value),
  ],
}

// Any other node: its type, what tells it apart from another of that type, and the trees below it.
function plainTree(node, tree) {
  const below = (child) => (isNode(child) && !isType(child) ? tree(child) : null)
  return [
    node.type,
    ...(node.operator === undefined ? [] : [['operator', node.operator]]),
    ...(node.type === 'ConditionalExpression' ? [['operator', '?:']] : []),
    ...FLAGS.filter((flag) => node[flag]).map((flag) => `${flag}=${node[flag]}`),
    ...visitorKeys[node.type].map((key) =>
      Array.isArray(node[key]) ? node[key].map((child) => below(child)) : below(node[key]),
    ),
  ]
}

function functionTree(node, resolve, around) {
  const inside = [localsOf(node), ...around]
  // `=> x` and `{ return x }` are the same.
  const body =
    node.body.type === 'BlockStatement'
      ? node.body
      : { type: 'ReturnStatement', argument: node.body }
  return [
    'function',
    node.async,
    node.generator === true,
    node.params.map((param) => treeOf(param, resolve, inside)),
    treeOf(body, resolve, inside),
  ]
}

// The statement a block is braces around, or null for a block that is more than that.
function onlyStatement(node) {
  if (node.type !== 'BlockStatement' || node.body.length !== 1) return null
  return DECLARATIONS.has(node.body[0].type) ? null : node.body[0]
}

/**
 * The tree of a piece of code: nested arrays in which equal code is equal.
 *
 * @param node - the code
 * @param resolve - what a name the code does not declare itself stands for, as a tree
 * @param around - the locals of the functions around the node, innermost first
 * @returns the tree
 */
export function treeOf(node, resolve, around = []) {
  function tree(child) {
    return treeOf(child, resolve, around)
  }
  function nameTree(name) {
    const up = around.findIndex((locals) => locals.has(name))
    return up === -1 ? resolve(name) : ['local', up, around[up].get(name)]
  }
  const inner = WRAPPERS.has(node.type) ? node.expression : onlyStatement(node)
  if (inner !== null) return tree(inner)
  const chain = chainOf(node)
  if (chain !== null) {
    return ['chain', ['operator', chain], ...partsOf(node, chain).map((part) => tree(part))]
  }
  if (isFunction(node)) return functionTree(node, resolve, around)
  const wordTree = WORD_TREES[node.type]
  return wordTree === undefined ? plainTree(node, tree) : wordTree(node, { tree, nameTree })
}

/**
 * The names a function reads from outside: not its parameters and locals, nor what its types name.
 *
 * @param fn - a function node
 * @returns each name once
 */
export function outsideNames(fn) {
  const names = new Set()
  treeOf(fn, (name) => {
    names.add(name)
    return ['global', name]
  })
  return names
}

/**
 * How many words a piece of code is written with: names from outside, property names, literals and
 * operators. Its parameters and locals are not counted, they could be called anything.
 *
 * @param tree - the code's tree
 * @returns the count
 */
function wordsIn(tree) {
  if (!Array.isArray(tree)) return 0
  return WORDS.has(tree[0]) ? 1 : tree.reduce((sum, part) => sum + wordsIn(part), 0)
}

/**
 * The digest of a piece of code: the same for code with the same tree, however large it is.
 *
 * @param tree - the code's tree
 * @returns the digest
 */
export function digestOf(tree) {
  return hash('sha1', JSON.stringify(tree), 'base64')
}

/**
 * The functions and constants a module declares at its top.
 *
 * @param program - the module's AST
 * @returns each one's name, value (the function or the initializer) and whether it is exported
 */
function declarationsOf(program) {
  return program.body.flatMap((statement) => {
    const isExported = statement.type === 'ExportNamedDeclaration'
    const declaration = isExported ? statement.declaration : statement
    if (declaration?.type === 'FunctionDeclaration' && isFunction(declaration)) {
      return [{ name: declaration.id.name, value: declaration, isExported }]
    }
    if (declaration?.type !== 'VariableDeclaration') return []
    return declaration.declarations
      .filter((one) => one.id.type === 'Identifier' && one.init)
      .map((one) => ({ name: one.id.name, value: unwrap(one.init), isExported }))
  })
}

// Where each imported name comes from: the module's file for one of the project, else its package.
function importsOf(program, file) {
  const imports = program.body.filter((statement) => statement.type === 'ImportDeclaration')
  return new Map(
    imports.flatMap(({ source, specifiers }) => {
      const from = source.value.startsWith('.')
        ? path.resolve(path.dirname(file), source.value.replace(/\.js$/u, '.ts'))
        : source.value
      return specifiers.map((specifier) => [
        specifier.local.name,
        { from, name: specifier.imported?.name ?? specifier.type },
      ])
    }),
  )
}

/**
 * The expression a function returns when that is all it does.
 *
 * @param fn - a function node
 * @returns the expression, or null for a function that does more
 */
function returnedExpression(fn) {
  if (fn.async || fn.generator === true) return null
  if (fn.body.type !== 'BlockStatement') return unwrap(fn.body)
  const [only] = fn.body.body
  return fn.body.body.length === 1 && only.type === 'ReturnStatement' && only.argument
    ? unwrap(only.argument)
    : null
}

// A function as the expression it returns, with a hole for each parameter that any expression fits.
function openExpression(fn, resolve) {
  const returned = returnedExpression(fn)
  if (returned === null || !fn.params.every((param) => param.type === 'Identifier')) return null
  const holes = new Map(fn.params.map((param, place) => [param.name, ['hole', place]]))
  const tree = treeOf(returned, (name) => holes.get(name) ?? resolve(name))
  return { shape: shapeOf(returned), tree, words: wordsIn(tree) }
}

/**
 * What an expression is at its outermost, told without reading into it: only two expressions of
 * one shape can be the same, so the rest need not be compared.
 *
 * @param node - an expression, unwrapped
 * @returns the shape
 */
export function shapeOf(node) {
  const callee = node.type === 'CallExpression' ? unwrap(node.callee) : null
  const method = callee?.type === 'MemberExpression' && !callee.computed ? callee.property.name : ''
  return `${node.type === 'TemplateLiteral' ? 'BinaryExpression' : node.type} ${chainOf(node) ?? node.operator ?? method}`
}

/**
 * A module as the rules read it.
 *
 * @param program - the module's AST
 * @param file - its path
 * @param moduleAt - the module of the project at a path, or undefined for a path that is none
 * @returns `file`; `functions`, the ones declared at its top; `digests`, the code of each exported
 *   name; and `resolve`, what a name in the module stands for
 */
export function readModule(program, file, moduleAt) {
  const imports = importsOf(program, file)
  const declarations = declarationsOf(program)
  const values = new Map(declarations.map((one) => [one.name, one.value]))
  const own = new Map()
  function resolve(name) {
    const imported = imports.get(name)
    if (imported !== undefined) {
      const digest = moduleAt?.(imported.from)?.digests.get(imported.name)
      return digest === undefined ? ['import', imported.from, imported.name] : ['own', digest]
    }
    const value = values.get(name)
    if (value === undefined) return ['global', name]
    if (!own.has(name)) {
      // Set first, so that a function that calls itself comes to an end.
      own.set(name, ['own', 'itself'])
      own.set(name, ['own', digestOf(treeOf(value, resolve))])
    }
    return own.get(name)
  }
  const functions = declarations
    .filter(({ value }) => isFunction(value))
    .map(({ name, value, isExported }) => ({
      name,
      file,
      isExported,
      node: value,
      digest: resolve(name)[1],
      words: wordsIn(treeOf(value, resolve)),
      expression: openExpression(value, resolve),
    }))
  const digests = new Map(
    declarations.filter((one) => one.isExported).map(({ name }) => [name, resolve(name)[1]]),
  )
  return { file, functions, digests, resolve }
}

/**
 * The modules under a directory, each read from the disk the first time it is asked for.
 *
 * @param directory - the directory of the sources
 * @returns `moduleAt`, the module at a path, and `functions`, every function of every module
 */
export function readProject(directory) {
  const files = new Set(
    readdirSync(directory, { recursive: true })
      .filter((name) => /\.tsx?$/u.test(name) && !TEST_FILE.test(name) && !name.endsWith('.d.ts'))
      .map((name) => path.join(directory, name))
      .toSorted(),
  )
  const modules = new Map()
  function moduleAt(asked) {
    const file = files.has(asked) ? asked : `${asked}x`
    if (!files.has(file)) return undefined
    if (!modules.has(file)) {
      // Set first, so that two modules that import types of each other come to an end.
      modules.set(file, { functions: [], digests: new Map() })
      const { program } = parseSync(file, readFileSync(file, 'utf8'))
      const { functions, digests } = readModule(program, file, moduleAt)
      // Without the nodes: the AST of every module at once is a lot to hold on to.
      const kept = functions.map(({ node: _node, ...fn }) => fn)
      modules.set(file, { functions: kept, digests })
    }
    return modules.get(file)
  }
  return { moduleAt, functions: [...files].flatMap((file) => moduleAt(file).functions) }
}

// Whether a tree names a local of a function around it, which nothing outside could pass in.
function namesOuterLocal(tree, depth = 0) {
  if (!Array.isArray(tree)) return false
  if (tree[0] === 'local') return tree[1] >= depth
  const below = tree[0] === 'function' ? depth + 1 : depth
  return tree.some((part) => namesOuterLocal(part, below))
}

/**
 * Whether code is what an expression with holes says, some expression in place of each hole.
 *
 * @param open - the expression with holes
 * @param tree - the code
 * @param filled - what each hole holds so far; a hole met twice holds the same both times
 * @returns true when it is
 */
function fits(open, tree, filled) {
  if (!Array.isArray(open)) return open === tree
  if (open[0] === 'hole') {
    const text = JSON.stringify(tree)
    if (filled.has(open[1])) return filled.get(open[1]) === text
    if (tree === null || namesOuterLocal(tree)) return false
    filled.set(open[1], text)
    return true
  }
  return (
    Array.isArray(tree) &&
    open.length === tree.length &&
    open.every((part, at) => fits(part, tree[at], filled))
  )
}

// Whether each part fits one of the written ones, whichever comes first: `b || a` for `a || b`.
function fitsInAnyOrder([part, ...rest], written, filled) {
  if (part === undefined) return true
  return written.some((one, at) => {
    const tried = new Map(filled)
    return fits(part, one, tried) && fitsInAnyOrder(rest, written.toSpliced(at, 1), tried)
  })
}

// Whether parts next to each other in a chain are the ones a function strings together.
function fitsFrom(parts, written, start) {
  const filled = new Map()
  return (
    start + parts.length <= written.length &&
    parts.every((part, at) => fits(part, written[start + at], filled))
  )
}

/**
 * Whether an expression says what a function returns. A chain may say more than the function does:
 * `` `prisma.${lower}${rest}` `` holds `lower + rest`, and `a || b || c` holds `a || c`.
 *
 * @param open - the expression a function returns, from `readModule`
 * @param tree - the tree of an expression of the same shape
 * @returns true when a call of the function could stand in its place
 */
export function restates(open, tree) {
  const [kind, operator, ...parts] = open.tree
  if (kind !== 'chain') return fits(open.tree, tree, new Map())
  const written = tree.slice(2)
  if (operator[1] === '||' || operator[1] === '&&') return fitsInAnyOrder(parts, written, new Map())
  return written.some((_, start) => fitsFrom(parts, written, start))
}
