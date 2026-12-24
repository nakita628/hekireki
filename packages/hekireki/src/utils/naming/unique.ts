// Names that must not meet: two columns that come to one property, a model called as a keyword is.

/**
 * The first of `candidate`, `candidate1`, `candidate2`, ... that is free — the numbering
 * `dotnet ef dbcontext scaffold` gives names that collide, which the other generators follow too.
 *
 * @param candidate - The preferred name.
 * @param isTaken - Whether a name is already in use.
 * @returns A free name.
 */
export function uniqueName(candidate: string, isTaken: (name: string) => boolean) {
  if (!isTaken(candidate)) return candidate
  for (let index = 1; index <= 10_000; index += 1) {
    if (!isTaken(`${candidate}${index}`)) return `${candidate}${index}`
  }
  return candidate
}

/**
 * A name for each key, in the order given: the candidate as it is, or numbered where one before it,
 * or a reserved name, already has it.
 *
 * @param candidates - The preferred name of each key.
 * @param reserved - The names that are taken from the start.
 * @param fold - What two names are compared by: the name itself, or its lower case for a target that
 *   does not tell them apart.
 * @returns The name of each key.
 * @example
 * allocate([{ key: 'a', candidate: 'Tag' }, { key: 'b', candidate: 'Tag' }], [], (name) => name)
 * // Map { 'a' => 'Tag', 'b' => 'Tag1' }
 */
export function allocate(
  candidates: readonly { readonly key: string; readonly candidate: string }[],
  reserved: readonly string[],
  fold: (name: string) => string,
) {
  // Each name is chosen against the ones before it, so the two are filled as the candidates are
  // walked rather than copied at every step.
  const names = new Map<string, string>()
  const taken = new Set(reserved.map((name) => fold(name)))
  for (const { key, candidate } of candidates) {
    const name = uniqueName(candidate, (one) => taken.has(fold(one)))
    names.set(key, name)
    taken.add(fold(name))
  }
  return names
}
