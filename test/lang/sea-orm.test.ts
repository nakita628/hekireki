import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

const harness = resolve(import.meta.dirname, '..', 'harness', 'sea-orm')
// A rustup shim answers even when the component is missing, so presence is the
// exit status rather than merely being spawnable.
const hasCargo = spawnSync('cargo', ['--version'], { stdio: 'ignore' }).status === 0
const hasRustfmt = spawnSync('rustfmt', ['--version'], { stdio: 'ignore' }).status === 0

function rustFiles(dir: string) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.rs'))
    .map((f) => join(dir, f))
}

// A CI leg has every toolchain; a local run may not.
const ON_CI = (process.env.CI ?? '') !== ''

describe('sea-orm', () => {
  // Skipping keeps `vp test` runnable without Rust installed; a CI leg that
  // silently skipped would be a false green.
  it.runIf(ON_CI)('the Rust toolchain is installed', () => {
    expect({ cargo: hasCargo, rustfmt: hasRustfmt }).toStrictEqual({ cargo: true, rustfmt: true })
  })

  // `--check` parses the entities and also holds them to rustfmt's layout: a project that runs
  // `cargo fmt --check` over its generated entities must find nothing to change.
  it.skipIf(!hasRustfmt)('generated entities are as rustfmt writes them', () => {
    // The PostgreSQL entities, and the SQLite and MySQL ones test/lang/setup.ts writes into
    // src/variants/ (which `cargo check` below builds through src/variants/mod.rs).
    const files = [
      join(harness, 'src', 'entities'),
      join(harness, 'src', 'variants', 'sqlite'),
      join(harness, 'src', 'variants', 'mysql'),
    ].flatMap((directory) => rustFiles(directory))
    expect(files.length).toBeGreaterThan(0)

    const result = spawnSync('rustfmt', ['--edition', '2021', '--check', ...files], {
      cwd: harness,
      stdio: ['ignore', 'inherit', 'inherit'],
    })
    expect(result.status).toBe(0)
  })

  // cargo check expands every DeriveEntityModel / DeriveActiveEnum /
  // DeriveRelation macro against the real sea-orm API. `-D warnings` matches
  // what setup-rust-toolchain injects in CI, so a lint in generated code (a
  // non_camel_case enum variant, say) fails locally too.
  it.skipIf(!hasCargo)('type-checks against the real sea-orm API', () => {
    const result = spawnSync('cargo', ['check', '--locked', '--quiet'], {
      cwd: harness,
      stdio: 'inherit',
      env: { ...process.env, RUSTFLAGS: '-D warnings' },
    })
    expect(result.status).toBe(0)
  })
})
