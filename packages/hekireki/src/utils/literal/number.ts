// Numbers as text.

/**
 * A double as a language reads it that tells one from an integer by its fraction.
 *
 * @example
 * floatLiteral(1) // '1.0'
 * floatLiteral(0.5) // '0.5'
 */
export function floatLiteral(value: number) {
  const text = String(value)
  return /^-?\d+$/u.test(text) ? `${text}.0` : text
}

/**
 * The whole number above zero that a text or a value spells, such as the length of `nanoid(16)` or
 * `VarChar(255)`; null for anything else, and for nothing.
 *
 * @example
 * positiveInteger('16') // 16
 * positiveInteger('0') // null
 */
export function positiveInteger(value: unknown) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

/** A whole number in at least `width` digits, two unless given: the month of a date, the hour of a time. */
export function zeroPadded(value: number, width = 2) {
  return String(value).padStart(width, '0')
}
