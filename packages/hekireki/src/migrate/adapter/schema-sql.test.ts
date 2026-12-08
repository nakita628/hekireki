import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeServices } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterAll, describe, expect, it } from 'vite-plus/test'

import { findSchemaEngineBinary } from './native-engine.js'
import { schemaSql } from './schema-sql.js'

const MODELS = `
model User {
  id    Int    @id @default(autoincrement())
  email String @unique
  posts Post[]
}

model Post {
  id       Int  @id @default(autoincrement())
  authorId Int
  author   User @relation(fields: [authorId], references: [id], onDelete: Cascade)
}
`

const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-schema-sql-'))

// The native engine reads the files from where they are, so each schema is written out.
function filesOf(provider: string) {
  const file = path.join(dir, `${provider}.prisma`)
  const content = `datasource db {\n  provider = "${provider}"\n}\n${MODELS}`
  writeFileSync(file, content)
  return [{ path: file, content }]
}

function run(provider: string, dialect: 'postgresql' | 'mysql' | 'sqlite') {
  return Effect.runPromise(
    schemaSql({ files: filesOf(provider), dialect, cwd: dir }).pipe(
      Effect.provide(NodeServices.layer),
    ),
  )
}

describe('schemaSql', () => {
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('writes PostgreSQL with no database behind it, a statement each', async () => {
    const statements = await run('postgresql', 'postgresql')
    // The engine's `-- CreateTable` heading is not part of the statement.
    expect(statements).toStrictEqual([
      'CREATE SCHEMA IF NOT EXISTS "public";',
      `CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);`,
      `CREATE TABLE "Post" (
    "id" SERIAL NOT NULL,
    "authorId" INTEGER NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);`,
      'CREATE UNIQUE INDEX "User_email_key" ON "User"("email");',
      'ALTER TABLE "Post" ADD CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;',
    ])
  })

  it('writes SQLite, the foreign key inside the table', async () => {
    const statements = await run('sqlite', 'sqlite')
    expect(statements).toStrictEqual([
      `CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "email" TEXT NOT NULL
);`,
      `CREATE TABLE "Post" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "authorId" INTEGER NOT NULL,
    CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);`,
      'CREATE UNIQUE INDEX "User_email_key" ON "User"("email");',
    ])
  })

  // oxlint-disable-next-line jest/no-done-callback -- vitest's test context, for skip(): the engine is looked up asynchronously
  it('writes MySQL through the native engine, where it is installed', async (context) => {
    const binary = await Effect.runPromise(
      findSchemaEngineBinary(process.cwd()).pipe(Effect.provide(NodeServices.layer)),
    )
    context.skip(binary === null, 'no native schema engine installed')
    const statements = await run('mysql', 'mysql')
    expect(statements).toStrictEqual([
      [
        'CREATE TABLE `User` (',
        '    `id` INTEGER NOT NULL AUTO_INCREMENT,',
        '    `email` VARCHAR(191) NOT NULL,',
        '',
        '    UNIQUE INDEX `User_email_key`(`email`),',
        '    PRIMARY KEY (`id`)',
        ') DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      ].join('\n'),
      [
        'CREATE TABLE `Post` (',
        '    `id` INTEGER NOT NULL AUTO_INCREMENT,',
        '    `authorId` INTEGER NOT NULL,',
        '',
        '    PRIMARY KEY (`id`)',
        ') DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      ].join('\n'),
      'ALTER TABLE `Post` ADD CONSTRAINT `Post_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;',
    ])
  })
})
