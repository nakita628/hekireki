import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import type { GeneratorOptions } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { Effect, Exit } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { ecto } from './ecto.js'

const dirs: string[] = []

const SCHEMA = `datasource db {
  provider = "mysql"
}

model Doc {
  id   Int  @id @default(autoincrement())
  body Json
}
`

/** The slice of `GeneratorOptions` this generator reads, for a MySQL schema with a Json field. */
function run(config: Record<string, string | string[]>) {
  const output = mkdtempSync(path.join(tmpdir(), 'hekireki-ecto-'))
  dirs.push(output)
  const result = getDMMF({ datamodel: [['schema.prisma', SCHEMA]] })
  if ('type' in result) throw new Error(result.error.message)
  const options = {
    generator: {
      isCustomOutput: true,
      output: { fromEnvVar: null, value: output },
      config,
      sourceFilePath: path.join(output, 'schema.prisma'),
    },
    datamodel: SCHEMA,
    datasources: [{ activeProvider: 'mysql' }],
    dmmf: result,
  } as unknown as GeneratorOptions
  return Effect.runPromiseExit(Effect.provide(ecto(options), NodeFileSystem.layer)).then(
    (exit) => ({ exit, output }),
  )
}

/** The message of a failure, whichever way it failed. */
function failure(exit: Exit.Exit<unknown, { readonly message: string }>) {
  return Exit.isFailure(exit) ? String(exit.cause) : ''
}

describe('ecto', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes the PrismaJson mysqlFlavor names', async () => {
    const { exit, output } = await run({ mysqlFlavor: 'mariadb' })
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(readFileSync(path.join(output, 'prisma_json.ex'), 'utf8'))
      .toBe(`defmodule MyApp.PrismaJson do
  use Ecto.Type

  defguardp is_json(value)
            when is_map(value) or is_list(value) or is_binary(value) or is_number(value) or
                   is_boolean(value)

  @impl true
  def type, do: :any

  @impl true
  def cast(value) when is_json(value), do: {:ok, value}
  def cast(_), do: :error

  @impl true
  def load(value) when is_binary(value) do
    case Application.get_env(:myxql, :json_library, Jason).decode(value) do
      {:ok, json} -> {:ok, json}
      _ -> :error
    end
  end

  def load(value) when is_json(value), do: {:ok, value}
  def load(_), do: :error

  @impl true
  def dump(value) when is_json(value) do
    case Application.get_env(:myxql, :json_library, Jason).encode(value) do
      {:ok, text} -> {:ok, text}
      _ -> :error
    end
  end

  def dump(_), do: :error
end`)
  })

  it('refuses a list for mysqlFlavor, which names one server', async () => {
    const { exit } = await run({ mysqlFlavor: ['mysql', 'mariadb'] })
    expect(failure(exit)).toBe(
      `Cause([Fail(GeneratorConfigError: mysqlFlavor of Hekireki-Ecto is "mysql" or "mariadb", not ["mysql","mariadb"].)])`,
    )
  })

  it('refuses a mysqlFlavor that is neither mysql nor mariadb', async () => {
    const { exit } = await run({ mysqlFlavor: 'percona' })
    expect(failure(exit)).toBe(
      `Cause([Fail(GeneratorConfigError: mysqlFlavor of Hekireki-Ecto is "mysql" or "mariadb", not "percona".)])`,
    )
  })
})
