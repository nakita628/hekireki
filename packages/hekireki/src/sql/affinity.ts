/**
 * The affinity SQLite gives a declared type by what its name holds
 * (https://www.sqlite.org/datatype3.html#affname), in the order the rules are tried: INTEGER
 * for `INT` anywhere in it, TEXT for `CHAR`, `CLOB` or `TEXT`, REAL for `REAL`, `FLOA` or
 * `DOUB`; null for a name those rules say nothing about, which every reader decides for itself.
 *
 * @param upper - the declared type in upper case, as `sqlite_master` and `PRAGMA table_info` spell it
 */
export function sqliteAffinity(upper: string) {
  if (upper.includes('INT')) return 'integer'
  if (upper.includes('CHAR') || upper.includes('CLOB') || upper.includes('TEXT')) return 'text'
  if (upper.includes('REAL') || upper.includes('FLOA') || upper.includes('DOUB')) return 'real'
  return null
}
