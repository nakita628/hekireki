/** The items in runs of at most `size`, in order: a batch of rows per statement. */
export function chunks<T>(items: readonly T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  )
}

/** Whether two lists hold the same items in the same order. */
export function isSameList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

/** The items by their `name`, to look one up without going through the list. */
export function indexByName<T extends { readonly name: string }>(items: readonly T[]) {
  return new Map(items.map((item) => [item.name, item]))
}

/** The items of those names, in the order of the names; a name that has none is left out. */
export function itemsNamed<T>(names: readonly string[], items: ReadonlyMap<string, T>) {
  return names.flatMap((name) => {
    const item = items.get(name)
    return item === undefined ? [] : [item]
  })
}

/** The value as a list to spread into another: its one item, or none for null. */
export function nonNull<T>(value: T | null) {
  return value === null ? [] : [value]
}

/** Orders two strings by their UTF-16 code units, the same on every machine and in every locale. */
export function compareCodeUnits(a: string, b: string) {
  if (a < b) return -1
  return a > b ? 1 : 0
}
