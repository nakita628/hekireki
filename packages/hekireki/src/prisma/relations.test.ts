import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  backRelation,
  implicitJoinTables,
  implicitRelationName,
  isForeignKeyField,
  isImplicitManyToMany,
  isJoinSideA,
  manyToManyRelations,
  referentialActions,
  relationEnds,
} from './relations.js'

/** The entry of that name, which the fixture has. */
function named<T extends { readonly name: string }>(items: readonly T[], name: string): T {
  const item = items.find((entry) => entry.name === name)
  if (item === undefined) throw new Error(`fixture: no ${name}`)
  return item
}

/** What a relation end says: its kind, its field, the field at its other end, and for a
 * many-to-many which side of the join table it is. */
function endSummary(end: ReturnType<typeof relationEnds>[number]) {
  if (end.kind === 'manyToMany') {
    return {
      kind: end.kind,
      field: end.field.name,
      inverse: end.inverse.name,
      isSideA: end.isSideA,
    }
  }
  return { kind: end.kind, field: end.field.name, inverse: end.inverse?.name ?? null }
}

describe('isImplicitManyToMany', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model Employee {
  id        Int        @id
  reports   Employee[] @relation("Mgr")
  managerId Int?
  manager   Employee?  @relation("Mgr", fields: [managerId], references: [id])
  friends   Employee[] @relation("Friends")
  friendOf  Employee[] @relation("Friends")
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const models = result.datamodel.models
  const [employee] = models
  if (employee === undefined) throw new Error('fixture')

  it.each([
    ['reports', false],
    ['manager', false],
    ['friends', true],
    ['friendOf', true],
  ])('%s: %s', (name, expected) => {
    expect(isImplicitManyToMany(named(employee.fields, name), employee, models)).toBe(expected)
  })
})

describe('isJoinSideA', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model User {
  id         Int    @id
  zFollowers User[] @relation("Follow")
  aFollowing User[] @relation("Follow")
  tags       Tag[]
}
model Tag {
  id    Int    @id
  users User[]
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const models = result.datamodel.models

  // Prisma's `_Follow` and `_TagToUser`: `A` is the model that sorts first, and in a self-relation
  // the field that sorts first.
  it.each([
    ['User', 'aFollowing', 'zFollowers', true],
    ['User', 'zFollowers', 'aFollowing', false],
    ['Tag', 'users', 'tags', true],
    ['User', 'tags', 'users', false],
  ])('%s.%s: %s', (modelName, fieldName, inverseName, expected) => {
    const owner = named(models, modelName)
    const field = named(owner.fields, fieldName)
    const inverse = named(
      models.flatMap((m) => m.fields),
      inverseName,
    )
    expect(isJoinSideA(field, owner, inverse)).toBe(expected)
  })
})

describe('relationEnds', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model User {
  id        Int    @id
  reports   User[] @relation("management")
  managerId Int?
  manager   User?  @relation("management", fields: [managerId], references: [id])
  profile   Profile?
  tags      Tag[]
}
model Profile {
  id     Int  @id
  userId Int  @unique
  user   User @relation(fields: [userId], references: [id])
}
model Tag {
  id    Int    @id
  users User[]
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const { models } = result.datamodel

  it('names each relation field of a model, in declaration order, with its other end', () => {
    expect(relationEnds(named(models, 'User'), models).map((end) => endSummary(end))).toStrictEqual(
      [
        { kind: 'hasMany', field: 'reports', inverse: 'manager' },
        { kind: 'belongsTo', field: 'manager', inverse: 'reports' },
        { kind: 'hasOne', field: 'profile', inverse: 'user' },
        { kind: 'manyToMany', field: 'tags', inverse: 'users', isSideA: false },
      ],
    )
  })
})

describe('the end of a relation that holds the foreign key', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model User {
  id       Int    @id
  written  Post[] @relation("Author")
  edited   Post[] @relation("Editor")
  reviewed Post[] @relation("Reviewer")
}
model Post {
  id         Int   @id
  authorId   Int
  author     User  @relation("Author", fields: [authorId], references: [id])
  editorId   Int?
  editor     User? @relation("Editor", fields: [editorId], references: [id])
  reviewerId Int?
  reviewer   User? @relation("Reviewer", fields: [reviewerId], references: [id], onDelete: Cascade, onUpdate: NoAction)
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const { models } = result.datamodel
  const user = named(models, 'User')
  const post = named(models, 'Post')

  it('is the one with fields', () => {
    const fields = models.flatMap((model) => model.fields)
    expect(
      fields.filter((field) => isForeignKeyField(field)).map((field) => field.name),
    ).toStrictEqual(['author', 'editor', 'reviewer'])
  })

  // What Prisma Migrate writes into the constraint for each of them.
  it.each([
    ['author', { onDelete: 'Restrict', onUpdate: 'Cascade' }],
    ['editor', { onDelete: 'SetNull', onUpdate: 'Cascade' }],
    ['reviewer', { onDelete: 'Cascade', onUpdate: 'NoAction' }],
  ])('%s: %j', (name, expected) => {
    expect(referentialActions(named(post.fields, name))).toStrictEqual(expected)
  })

  it('has no Restrict on SQL Server, where Prisma Migrate writes NO ACTION', () => {
    expect(referentialActions(named(post.fields, 'author'), 'sqlserver').onDelete).toBe('NoAction')
    expect(referentialActions(named(post.fields, 'editor'), 'sqlserver').onDelete).toBe('SetNull')
  })

  it('finds its other end among several relations of the same models, and the way back', () => {
    expect(backRelation(named(post.fields, 'editor'), post, models)?.name).toBe('edited')
    expect(backRelation(named(user.fields, 'edited'), user, models)?.name).toBe('editor')
  })
})

describe('the implicit many-to-many relations of a schema', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model User {
  id        Int    @id
  tags      Tag[]
  followers User[] @relation("Follow")
  following User[] @relation("Follow")
  posts     Post[]
}
model Tag {
  id    Int    @id
  users User[]
}
model Post {
  id       Int  @id
  authorId Int
  author   User @relation(fields: [authorId], references: [id])
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const { models } = result.datamodel
  const user = named(models, 'User')
  const tag = named(models, 'Tag')

  it('have one name from either end, the one Prisma makes of the two models', () => {
    expect(implicitRelationName(named(user.fields, 'tags'), user)).toBe('TagToUser')
    expect(implicitRelationName(named(tag.fields, 'users'), tag)).toBe('TagToUser')
    expect(implicitRelationName(named(user.fields, 'followers'), user)).toBe('Follow')
  })

  it('are kept in one join table each, in the order the models declare an end of them', () => {
    expect(implicitJoinTables(models)).toStrictEqual([
      { left: 'Tag', right: 'User', relationName: 'TagToUser' },
      { left: 'User', right: 'User', relationName: 'Follow' },
    ])
  })

  it('have a side for each column of it, in the order the models declare the first', () => {
    expect(
      manyToManyRelations(models).map(({ relationName, a, b }) => ({
        relationName,
        a: `${a.model.name}.${a.field.name}`,
        b: `${b.model.name}.${b.field.name}`,
      })),
    ).toStrictEqual([
      { relationName: 'Follow', a: 'User.followers', b: 'User.following' },
      { relationName: 'TagToUser', a: 'Tag.users', b: 'User.tags' },
    ])
  })
})
