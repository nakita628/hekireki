// The oxlint rules every workspace holds: packages/hekireki, test and example spread these into
// their own `lint` block and add what is theirs (the convention plugin, the Studio's layers, the
// jsdoc rules). One list, so a rule added for the package reaches the tests of the generated code
// and the example too.

import type { OxlintConfig } from 'vite-plus/lint'

type Rules = NonNullable<OxlintConfig['rules']>

export const LINT_OPTIONS = {
  typeAware: true,
  typeCheck: true,
  // A rule that stops firing must have its `oxlint-disable` comment deleted with it, otherwise the
  // suppression silently outlives its reason.
  reportUnusedDisableDirectives: 'deny',
  // Nothing here is configured as a warning; this keeps a rule that defaults to `warn` from
  // slipping through `vp check` unnoticed.
  denyWarnings: true,
} satisfies OxlintConfig['options']

export const LINT_CATEGORIES = {
  correctness: 'error',
  suspicious: 'error',
  perf: 'error',
} satisfies OxlintConfig['categories']

// Rules in the correctness / suspicious / perf categories are already errors via the categories
// above and are not restated; these add rules from the pedantic / style / restriction / nursery
// categories, which no category enables.
export const BASE_RULES: Rules = {
  eqeqeq: 'error',
  'no-var': 'error',
  'prefer-const': 'error',
  'no-param-reassign': ['error', { props: true }],
  'no-console': 'error',
  'no-plusplus': 'error',
  'typescript/no-explicit-any': 'error',
  'typescript/no-non-null-assertion': 'error',
  'typescript/consistent-type-imports': 'error',
  'typescript/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
  'typescript/no-misused-promises': 'error',
  'typescript/require-await': 'error',
  'typescript/prefer-readonly': 'error',
  'typescript/prefer-nullish-coalescing': 'error',
  'typescript/switch-exhaustiveness-check': 'error',
  'typescript/no-unsafe-argument': 'error',
  'typescript/no-unsafe-assignment': 'error',
  'typescript/no-unsafe-member-access': 'error',
  'typescript/no-unsafe-call': 'error',
  'typescript/no-unsafe-return': 'error',
  'unicorn/no-array-for-each': 'error',
  'unicorn/prefer-array-some': 'error',
  'unicorn/prefer-spread': 'error',
  'unicorn/prefer-string-replace-all': 'error',
  // Pedantic-category picks that fit a codegen library; the rest of that
  // category (max-lines, strict-boolean-expressions, …) is not adopted.
  'typescript/strict-void-return': 'error',
  'unicorn/prefer-string-slice': 'error',
  'unicorn/prefer-native-coercion-functions': 'error',
  'unicorn/prefer-import-meta-properties': 'error',
  'unicorn/no-lonely-if': 'error',
  'require-unicode-regexp': 'error',
  'import/no-cycle': 'error',
  'import/no-duplicates': 'error',
  // promise / node rules sit outside the enabled categories, so the ones
  // that matter for an async Node CLI are named explicitly.
  'promise/param-names': 'error',
  'promise/valid-params': 'error',
  'promise/spec-only': 'error',
  'promise/no-new-statics': 'error',
  'promise/no-multiple-resolved': 'error',
  'promise/no-return-wrap': 'error',
  'promise/no-return-in-finally': 'error',
  'promise/no-nesting': 'error',
  'promise/no-promise-in-callback': 'error',
  'promise/no-callback-in-promise': 'error',
  'promise/catch-or-return': 'error',
  'promise/always-return': 'error',
  'promise/prefer-catch': 'error',
  'promise/prefer-await-to-then': 'error',
  'node/no-exports-assign': 'error',
  'node/no-new-require': 'error',
  'node/no-mixed-requires': 'error',
  'node/global-require': 'error',
  'node/no-path-concat': 'error',
  'node/no-top-level-await': 'error',
  'node/handle-callback-err': 'error',
  'node/callback-return': 'error',
  // Code a reader should not have to trace: a block nested four deep, a function with more than
  // fifteen paths through it, a callback in a callback in a callback, a ternary inside a ternary.
  // Each is a function or a name waiting to be written.
  'max-depth': ['error', { max: 3 }],
  complexity: ['error', { max: 15 }],
  'max-nested-callbacks': ['error', { max: 3 }],
  'no-nested-ternary': 'error',
  // A condition is a boolean: `x !== undefined`, `s !== ''`, `n > 0`, never a string, a number or
  // an object that JavaScript coerces. `allowNullableObject: false` holds an object to the same:
  // `if (!model)` does not say whether the absent case is null or undefined, `model === undefined`
  // does.
  'typescript/strict-boolean-expressions': ['error', { allowNullableObject: false }],
  // A `?.`, a `??` or an `if` the types say can only go one way is either a wrong type or a
  // defence left behind after the type was fixed; both are deleted rather than kept.
  'typescript/no-unnecessary-condition': 'error',
  // `xs.map(f)` hands `f` the index and the array as well: `['1', '2'].map(parseInt)` is
  // `[1, NaN]`, and a second parameter added to `f` later changes every such call silently.
  'unicorn/no-array-callback-reference': 'error',
  // Old or risky APIs, and spellings that read as mistakes.
  'no-alert': 'error',
  'no-constructor-return': 'error',
  'no-promise-executor-return': 'error',
  'prefer-spread': 'error',
  'symbol-description': 'error',
  'import/no-amd': 'error',
  'unicorn/no-instanceof-array': 'error',
  // A copy is asked for by name (`toSorted`, `toReversed`): `sort` and `reverse` write the array
  // they are called on, which whoever handed it over still holds.
  'unicorn/no-array-sort': 'error',
  'unicorn/no-array-reverse': 'error',
  // `'a' as const`, not `'a' as 'a'`: the literal is written once.
  'typescript/prefer-as-const': 'error',
  'unicorn/prefer-date-now': 'error',
  'unicorn/prefer-response-static-json': 'error',
  'unicorn/text-encoding-identifier-case': 'error',
  'unicorn/throw-new-error': 'error',
  'typescript/adjacent-overload-signatures': 'error',
  'typescript/ban-tslint-comment': 'error',
  'typescript/unified-signatures': 'error',
  // A promise is returned as it is; `return await` belongs only inside try / catch.
  'typescript/return-await': 'error',
  'typescript/use-unknown-in-catch-callback-variable': 'error',
  // `unicorn/number-literal-case` stays off: it asks for `0xFF`, and oxfmt writes `0xff`.
  // `unicorn/no-array-method-this-argument` stays off: it reads `Effect.forEach(xs, f, options)`
  // and `Stream.map` as an array method given a `thisArg`.
}

const WHOLE_VALUE = 'Assert the whole value with toBe / toStrictEqual.'

// jest/no-restricted-matchers reads a chain literally, so `not.toContain` is named beside
// `toContain`.
const PARTIAL_MATCHERS = [
  'toContain',
  'toContainEqual',
  'toMatch',
  'toMatchObject',
  'toHaveProperty',
  'toSatisfy',
] as const

const RESTRICTED_MATCHERS: Record<string, string> = {
  toMatchSnapshot: 'Write the expected value out with toBe / toStrictEqual.',
  toMatchInlineSnapshot: 'Write the expected value out with toBe / toStrictEqual.',
  toThrowErrorMatchingSnapshot: 'Name the error the call throws.',
  toThrowErrorMatchingInlineSnapshot: 'Name the error the call throws.',
  toEqual: 'Use toStrictEqual: toEqual passes on undefined properties and other classes.',
  'not.toEqual': 'Use toStrictEqual: toEqual passes on undefined properties and other classes.',
  ...Object.fromEntries(
    PARTIAL_MATCHERS.flatMap((matcher) => [
      [matcher, `${matcher} looks at a part of the value. ${WHOLE_VALUE}`],
      [`not.${matcher}`, `not.${matcher} says what the value is not. ${WHOLE_VALUE}`],
    ]),
  ),
  // These pass on almost any value: `toBeDefined` on null, `toBeTruthy` on any object.
  toBeTruthy: 'Use toBe(true), or assert the value itself with toBe / toStrictEqual.',
  toBeFalsy: 'Use toBe(false), or assert the value itself with toBe / toStrictEqual.',
  toBeDefined: `toBeDefined passes on any value but undefined. ${WHOLE_VALUE}`,
  toBeTypeOf: `toBeTypeOf checks the type and no value. ${WHOLE_VALUE}`,
}

// The tests, through the jest plugin (its rules read `describe` / `it` / `expect` by name, which
// is how the tests call them through `vite-plus/test`).
export const JEST_RULES: Rules = {
  // The tests (jest plugin). Codegen tests own a byte-for-byte contract: equality is strict,
  // a primitive is compared with toBe, nothing is a snapshot and nothing is a partial match — the
  // whole expected text is in the test, where a reviewer reads it. A test runs, is named once, and asserts unconditionally.
  'jest/valid-expect': ['error', { maxArgs: 2 }],
  'jest/no-identical-title': 'error',
  'jest/no-disabled-tests': 'error',
  'jest/no-focused-tests': 'error',
  'jest/no-duplicate-hooks': 'error',
  'jest/no-test-return-statement': 'error',
  // A hook that sets up a toolchain or a database asserts that it did.
  'jest/no-standalone-expect': [
    'error',
    { additionalTestBlockFunctions: ['beforeAll', 'beforeEach', 'afterAll', 'afterEach'] },
  ],
  'jest/no-done-callback': 'error',
  'jest/no-export': 'error',
  'jest/no-alias-methods': 'error',
  'jest/prefer-to-be': 'error',
  'jest/prefer-strict-equal': 'error',
  'jest/prefer-to-have-length': 'error',
  'jest/prefer-equality-matcher': 'error',
  'jest/prefer-comparison-matcher': 'error',
  'jest/prefer-todo': 'error',
  // An assertion states the whole value: `toBe` for a primitive (a generated file is one string),
  // `toStrictEqual` for an object or an array. A matcher that looks at a part of the value passes
  // whatever the rest of it says, which is how a regression in the lines nobody matched ships.
  // What stays beside the two: `toBeNull` / `toBeUndefined` / `toBeNaN` (the spelling
  // jest/prefer-to-be asks for), `toHaveLength`, the comparison matchers for a value that is a
  // range by nature (a duration, a drawn number), `toBeInstanceOf`, `toThrow` with its message,
  // and the mock-call matchers.
  'jest/no-restricted-matchers': ['error', RESTRICTED_MATCHERS],
  // The asymmetric matchers are the same partial match from inside `toStrictEqual`. `expect.any`
  // stays for the one field a run cannot fix (a duration in milliseconds).
  // `page.waitForTimeout` is a fixed sleep: slow, and still flaky; Playwright waits on a condition.
  'no-restricted-properties': [
    'error',
    ...[
      'objectContaining',
      'arrayContaining',
      'stringContaining',
      'stringMatching',
      'anything',
    ].map((property) => ({
      object: 'expect',
      property,
      message: `expect.${property}() matches a part of the value. Write the whole expected value in toStrictEqual.`,
    })),
    {
      object: 'page',
      property: 'waitForTimeout',
      message: 'A fixed sleep is slow and still flaky. Wait for a condition with expect(...).',
    },
  ],
  'jest/max-nested-describe': 'error',
  // A test sits in a describe named for what it tests (the function, the route), so a failure
  // reads as `readModel > returns null for an enum`, and hooks are scoped to that block.
  'jest/require-top-level-describe': 'error',
  // One spelling: `it`, at the top level of a file as inside a describe.
  'jest/consistent-test-it': ['error', { fn: 'it', withinDescribe: 'it' }],
  // A test asserts unconditionally: a case that branches is two cases (it.each, or two its).
  'jest/no-conditional-in-test': 'error',
}
