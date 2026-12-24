// The settings of a generator block. Prisma hands each one over as text, or as a list of texts where
// the schema writes `[...]`.

/** A setting that takes one text: the first of a list, undefined where it is not set. */
export function getString(v: string | string[] | undefined) {
  if (typeof v === 'string') return v
  return Array.isArray(v) ? v[0] : undefined
}

/** A setting that takes one text or several, as a list; undefined where it is not set. */
export function getStrings(v: string | string[] | undefined) {
  if (typeof v === 'string') return [v]
  return Array.isArray(v) ? v : undefined
}

/** A setting that is on or off: on for `true`, else `fallback`. */
export function getBool(v: unknown, fallback = false) {
  return v === true || v === 'true' || (Array.isArray(v) && v[0] === 'true') ? true : fallback
}
