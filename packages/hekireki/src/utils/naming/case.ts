/**
 * A camelCase or PascalCase name in snake_case. An acronym is one word, and joins what follows it.
 *
 * @example
 * makeSnakeCase('createdAt') // 'created_at'
 * makeSnakeCase('HTMLParser') // 'htmlparser'
 */
export function makeSnakeCase(name: string) {
  return name.replaceAll(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase()
}

/**
 * A snake_case name in PascalCase; the casing inside a word is the author's and is kept.
 *
 * @example
 * makePascalCase('order_lineItem') // 'OrderLineItem'
 */
export function makePascalCase(name: string) {
  return name
    .split('_')
    .filter((part) => part !== '')
    .map((part) => upperFirst(part))
    .join('')
}

/**
 * A Prisma name as a type name, which `makePascalCase` alone does not make of every one: a word in
 * capitals throughout (`PENDING`, `ID`) is lower-cased after its first letter, and a name that would
 * start with a digit gets an underscore; any other casing is the schema author's and is kept
 * (`sku_code` → `SkuCode`, `userID` → `UserID`, `PENDING_REVIEW` → `PendingReview`).
 *
 * @param name - A Prisma model, field or enum value name.
 * @returns The PascalCase name.
 */
export function pascalCase(name: string) {
  const text = name
    .split('_')
    .filter((word) => word !== '')
    .map((word) => {
      const rest = word.slice(1)
      return `${word.charAt(0).toUpperCase()}${word === word.toUpperCase() ? rest.toLowerCase() : rest}`
    })
    .join('')
  return /^\p{L}/u.test(text) ? text : `_${text}`
}

/** The text with its first character in upper case, the rest as it is. */
export function upperFirst(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The text with its first character in lower case: a model's Prisma Client delegate, a label. */
export function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1)
}
