// What a value of unknown type turns out to be.

/** Whether a value is a list, as `Array.isArray` says, but narrowing a `readonly` one too. */
export function isReadonlyArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

/** Whether a value is an object of any kind, a list included: not null, which `typeof` calls one. */
export function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

/**
 * Whether a value is an object with a function under each of the names, its own or inherited: how a
 * module or a client the project brings is told from another.
 */
export function hasMethods(value: unknown, names: readonly string[]): value is object {
  return isObject(value) && names.every((name) => typeof Reflect.get(value, name) === 'function')
}

/** Whether a value is an object with properties to read: not null, and not a list. */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return isObject(value) && !isReadonlyArray(value)
}
