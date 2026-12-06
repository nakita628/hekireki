import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { beforeAll, describe, expect, it } from 'vite-plus/test'

const harness = resolve(import.meta.dirname, '..', 'harness', 'eloquent')
const hasPhp = spawnSync('php', ['--version'], { stdio: 'ignore' }).status === 0
const hasComposer = spawnSync('composer', ['--version'], { stdio: 'ignore' }).status === 0
const canLoad = hasPhp && hasComposer

// A CI leg has every toolchain; a local run may not.
const ON_CI = (process.env.CI ?? '') !== ''

describe('eloquent', () => {
  // Skipping keeps `vp test` runnable without PHP installed; a CI leg that
  // silently skipped would be a false green.
  it.runIf(ON_CI)('the PHP toolchain is installed', () => {
    expect({ php: hasPhp, composer: hasComposer }).toStrictEqual({ php: true, composer: true })
  })

  beforeAll(() => {
    if (!hasComposer) return
    const installed = spawnSync('composer', ['install', '--quiet', '--no-interaction'], {
      cwd: harness,
      stdio: 'inherit',
    })
    expect(installed.status).toBe(0)
  })

  it.skipIf(!hasPhp)('generated models parse', () => {
    const models = join(harness, 'models')
    const files = readdirSync(models).filter((f) => f.endsWith('.php'))
    expect(files.length).toBeGreaterThan(0)

    for (const file of files) {
      const result = spawnSync('php', ['-l', join(models, file)], {
        cwd: harness,
        stdio: ['ignore', 'ignore', 'inherit'],
      })
      expect(result.status).toBe(0)
    }
  })

  // smoke.php instantiates every model and resolves its casts, so a bad
  // $casts entry or an unknown relation method fails here.
  it.skipIf(!canLoad)('loads against the real Eloquent API', () => {
    const result = spawnSync('php', ['smoke.php'], { cwd: harness, stdio: 'inherit' })
    expect(result.status).toBe(0)
  })

  // The *_key.php scripts run the models of eloquent.prisma on SQLite. Eloquent eager loads an 'int'
  // key through (int), and casts a 'string' one with (string) in whereKey(), which a backed enum
  // refuses.
  it.skipIf(!canLoad)('finds and eager loads a model keyed by an enum', () => {
    const result = spawnSync('php', ['enum_key.php'], { cwd: harness, stdio: 'inherit' })
    expect(result.status).toBe(0)
  })

  // A relation matches the key with the foreign key as Eloquent reads them: with no cast, a key is
  // the text SQLite holds, and the foreign key a Carbon. (string) makes a Carbon `Y-m-d H:i:s` in
  // its own time zone, which is not the text Prisma writes.
  it.skipIf(!canLoad)('finds and eager loads a model keyed by a DateTime', () => {
    const result = spawnSync('php', ['date_key.php'], { cwd: harness, stdio: 'inherit' })
    expect(result.status).toBe(0)
  })

  // SQLite hands a Decimal key over as a float; its cast makes it the string AsDecimal reads, as the
  // foreign key is.
  it.skipIf(!canLoad)('finds and eager loads a model keyed by a Decimal', () => {
    const result = spawnSync('php', ['decimal_key.php'], { cwd: harness, stdio: 'inherit' })
    expect(result.status).toBe(0)
  })

  it.skipIf(!canLoad)('finds and eager loads a model keyed by a Float', () => {
    const result = spawnSync('php', ['float_key.php'], { cwd: harness, stdio: 'inherit' })
    expect(result.status).toBe(0)
  })
})
