// What the `///` comments of a schema say: the annotations the generators read, and the prose, which
// is written into the code as its comments.

/**
 * The two ends a `/// @relation` line names, and how many rows each has.
 *
 * @example
 * parseRelation('@relation User.id Post.authorId one-to-many')
 * // { fromModel: 'User', fromField: 'id', toModel: 'Post', toField: 'authorId', type: 'one-to-many' }
 */
export function parseRelation(line: string) {
  const match = line.trim().match(/^@relation\s+(\w+)\.(\w+)\s+(\w+)\.(\w+)\s+(\w+-to-\w+)$/u)
  if (match === null) return null
  const [, fromModel = '', fromField = '', toModel = '', toField = '', type = ''] = match
  return { fromModel, fromField, toModel, toField, type }
}

/**
 * What reads the annotation of one library off a field's comment: the rest of the first line with the
 * prefix, or null for a comment without one.
 *
 * @example
 * makeValidationExtractor('@z.')('The address.\n@z.email()') // 'email()'
 */
export function makeValidationExtractor(annotationPrefix: `@${string}.`) {
  const escaped = annotationPrefix.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const regex = new RegExp(`${escaped}(.+?)(?:\\n|$)`, 'u')
  return function extractValidation(documentation: string | undefined) {
    if (documentation === undefined || documentation === '') return null
    const match = documentation.match(regex)
    return match?.[1]?.trim() ?? null
  }
}

const ANNOTATION_PREFIXES = [
  '@z.',
  '@v.',
  '@a.',
  '@e.',
  '@t.',
  '@j.',
  '@p.',
  '@ar.',
  '@ecto.',
  '@api.',
  '@relation',
] as const
const ANNOTATION_EXACT = new Set(['@z', '@v', '@a', '@e', '@t', '@j', '@p', '@ar', '@ecto'])

/** Whether a line of a comment is an annotation of one of the generators, and not prose. */
export function isAnnotationLine(line: string) {
  const trimmed = line.trim()
  return ANNOTATION_PREFIXES.some((p) => trimmed.startsWith(p)) || ANNOTATION_EXACT.has(trimmed)
}

/** The prose of a comment, its annotations left out; undefined where that leaves nothing. */
export function stripAnnotations(doc: string | undefined) {
  const result = documentationLines(doc).join('\n').trim()
  return result.length > 0 ? result : undefined
}

/** The lines of a doc comment that are prose: annotation lines are dropped. */
function documentationLines(doc: string | undefined) {
  return (doc ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !isAnnotationLine(line))
}

/**
 * What a model's comment says of a key the schema does not name: `@z.strictObject` refuses it and
 * `@z.looseObject` lets it through; undefined for a comment that says neither.
 */
export function extractObjectType(
  documentation: string | undefined,
  prefix: `@${string}.`,
): 'strict' | 'loose' | undefined {
  if (documentation === undefined || documentation === '') return undefined
  const prefixWithoutAt = prefix.slice(1)
  const match = documentation
    .split('\n')
    .map((l) => l.trim())
    .find(
      (line) =>
        line.includes(`${prefixWithoutAt}strictObject`) ||
        line.includes(`${prefixWithoutAt}looseObject`),
    )
  if (match === undefined) return undefined
  if (match.includes('strictObject')) return 'strict'
  return 'loose'
}
