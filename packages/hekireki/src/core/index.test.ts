import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import type { GeneratorOptions } from '@prisma/generator-helper'
import type { FileSystem } from 'effect'
import { Effect, Exit } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parse } from 'yaml'

import { activerecord } from './activerecord.js'
import { ajv } from './ajv.js'
import { arktype } from './arktype.js'
import { atlas } from './atlas.js'
import { django } from './django.js'
import { drizzle } from './drizzle.js'
import { ecto } from './ecto.js'
import { efcore } from './efcore.js'
import { effect } from './effect.js'
import { eloquent } from './eloquent.js'
import { exposed } from './exposed.js'
import { gorm } from './gorm.js'
import { kysely } from './kysely.js'
import { openapi } from './openapi.js'
import { pydantic } from './pydantic.js'
import { seaOrm } from './sea-orm.js'
import { sqlalchemy } from './sqlalchemy.js'
import { typebox } from './typebox.js'
import { valibot } from './valibot.js'
import { voidCloud } from './void.js'
import { zodOpenapiHono } from './zod-openapi-hono.js'
import { zod } from './zod.js'

const dirs: string[] = []

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-core-'))
  dirs.push(dir)
  return dir
}

const MODELS = [
  {
    name: 'User',
    documentation: 'A user.',
    dbName: null,
    schema: null,
    primaryKey: null,
    uniqueFields: [],
    uniqueIndexes: [],
    isGenerated: false,
    fields: [
      {
        name: 'id',
        kind: 'scalar',
        type: 'Int',
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: true,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
      {
        name: 'name',
        kind: 'scalar',
        type: 'String',
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: false,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
      {
        name: 'role',
        kind: 'enum',
        type: 'Role',
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: false,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
      {
        name: 'posts',
        kind: 'object',
        type: 'Post',
        relationName: 'PostToUser',
        isList: true,
        isRequired: false,
        isUnique: false,
        isId: false,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
    ],
  },
  {
    name: 'Post',
    dbName: null,
    schema: null,
    primaryKey: null,
    uniqueFields: [],
    uniqueIndexes: [],
    isGenerated: false,
    fields: [
      {
        name: 'id',
        kind: 'scalar',
        type: 'Int',
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: true,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
      {
        name: 'title',
        kind: 'scalar',
        type: 'String',
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: false,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
      {
        name: 'authorId',
        kind: 'scalar',
        type: 'Int',
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: false,
        isReadOnly: true,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
      {
        name: 'author',
        kind: 'object',
        type: 'User',
        relationName: 'PostToUser',
        relationFromFields: ['authorId'],
        relationToFields: ['id'],
        isList: false,
        isRequired: true,
        isUnique: false,
        isId: false,
        isReadOnly: false,
        isGenerated: false,
        isUpdatedAt: false,
        hasDefaultValue: false,
      },
    ],
  },
]

const ENUMS = [
  {
    name: 'Role',
    dbName: null,
    values: [
      { name: 'USER', dbName: null },
      { name: 'ADMIN', dbName: null },
    ],
  },
]

/** The slice of `GeneratorOptions` the core entrypoints read. */
function options(
  output: string | null,
  config: Record<string, string> = {},
  provider = 'postgresql',
) {
  return {
    generator: {
      isCustomOutput: output !== null,
      output: output === null ? null : { fromEnvVar: null, value: output },
      config,
    },
    datasources: [{ activeProvider: provider }],
    // The schema as written, which Ecto and Exposed read what DMMF drops from.
    datamodel: '',
    dmmf: { datamodel: { models: MODELS, enums: ENUMS, types: [], indexes: [] } },
  } as unknown as GeneratorOptions
}

function run(
  generator: (options: GeneratorOptions) => Effect.Effect<void, unknown, FileSystem.FileSystem>,
  output: string | null,
  config: Record<string, string> = {},
  provider = 'postgresql',
) {
  return Effect.runPromiseExit(
    Effect.provide(generator(options(output, config, provider)), NodeFileSystem.layer),
  )
}

/** The message of a failure, whichever way it failed. */
function defined<T>(value: T | undefined) {
  if (value === undefined) throw new Error('expected a value')
  return value
}

function failure(exit: Exit.Exit<unknown, unknown>) {
  return Exit.isFailure(exit) ? String(exit.cause) : ''
}

describe('core generators', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // Every generator refuses to guess a destination. The pretty name in the message is what a user
  // sees in `prisma generate` output, so it is part of the contract, not a detail.
  describe.each([
    ['activerecord', activerecord, 'Hekireki-ActiveRecord'],
    ['ajv', ajv, 'Hekireki-AJV'],
    ['arktype', arktype, 'Hekireki-ArkType'],
    ['atlas', atlas, 'Hekireki-Atlas'],
    ['django', django, 'Hekireki-Django'],
    ['drizzle', drizzle, 'Hekireki-Drizzle'],
    ['ecto', ecto, 'Hekireki-Ecto'],
    ['effect', effect, 'Hekireki-Effect'],
    ['efcore', efcore, 'Hekireki-EFCore'],
    ['eloquent', eloquent, 'Hekireki-Eloquent'],
    ['exposed', exposed, 'Hekireki-Exposed'],
    ['gorm', gorm, 'Hekireki-GORM'],
    ['kysely', kysely, 'Hekireki-Kysely'],
    ['openapi', openapi, 'Hekireki-OpenAPI'],
    ['pydantic', pydantic, 'Hekireki-Pydantic'],
    ['sea-orm', seaOrm, 'Hekireki-SeaORM'],
    ['sqlalchemy', sqlalchemy, 'Hekireki-SQLAlchemy'],
    ['typebox', typebox, 'Hekireki-TypeBox'],
    ['valibot', valibot, 'Hekireki-Valibot'],
    ['void', voidCloud, 'Hekireki-Void'],
    ['zod', zod, 'Hekireki-Zod'],
    ['zod-openapi-hono', zodOpenapiHono, 'Hekireki-ZodOpenAPIHono'],
  ])('%s', (_name, generator, prettyName) => {
    it('says which generator is missing its output', async () => {
      expect(failure(await run(generator, null))).toBe(
        `Cause([Fail(GeneratorConfigError: output is required for ${prettyName}. Please specify output in your generator config.)])`,
      )
    })

    it('treats an output that is set but empty as no output at all', async () => {
      expect(failure(await run(generator, ''))).toBe(
        `Cause([Fail(GeneratorConfigError: output is required for ${prettyName}. Please specify output in your generator config.)])`,
      )
    })
  })

  // A directory output means "put the file where this target conventionally puts it". Getting the
  // name wrong publishes a file nobody imports, which no type check would catch.
  describe.each([
    ['ajv', ajv, 'index.ts'],
    ['arktype', arktype, 'index.ts'],
    ['atlas', atlas, 'schema.hcl'],
    ['django', django, 'models.py'],
    ['drizzle', drizzle, 'schema.ts'],
    ['effect', effect, 'index.ts'],
    ['gorm', gorm, 'models.go'],
    ['kysely', kysely, 'types.ts'],
    ['openapi', openapi, 'openapi.yaml'],
    ['pydantic', pydantic, 'models.py'],
    ['sqlalchemy', sqlalchemy, 'models.py'],
    ['typebox', typebox, 'index.ts'],
    ['valibot', valibot, 'index.ts'],
    ['void', voidCloud, 'schema.ts'],
    ['zod', zod, 'index.ts'],
  ])('%s', (_name, generator, defaultFile) => {
    it(`writes ${defaultFile} when the output names a directory`, async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(generator, dir))).toBe(true)
      expect(readdirSync(dir)).toStrictEqual([defaultFile])
      expect(readFileSync(path.join(dir, defaultFile), 'utf8').length).toBeGreaterThan(0)
    })

    it('writes the file itself when the output already names one', async () => {
      const dir = tmp()
      const file = path.join(dir, `chosen${path.extname(defaultFile)}`)
      expect(Exit.isSuccess(await run(generator, file))).toBe(true)
      expect(readdirSync(dir)).toStrictEqual([path.basename(file)])
    })
  })

  // The other six write one file per model, so their output is always a directory.
  describe.each([
    ['activerecord', activerecord, ['post.rb', 'user.rb']],
    ['ecto', ecto, ['post.ex', 'user.ex']],
    ['efcore', efcore, ['AppDbContext.cs', 'Post.cs', 'Role.cs', 'User.cs']],
    ['eloquent', eloquent, ['Post.php', 'Role.php', 'User.php']],
    [
      'exposed',
      exposed,
      [
        'ColumnTypes.kt',
        'PostEntity.kt',
        'PostTable.kt',
        'PrismaSchema.kt',
        'Role.kt',
        'UserEntity.kt',
        'UserTable.kt',
      ],
    ],
    ['sea-orm', seaOrm, ['mod.rs', 'post.rs', 'prelude.rs', 'role.rs', 'user.rs']],
  ])('%s', (_name, generator, files) => {
    it('writes one file per model into the output directory', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(generator, dir))).toBe(true)
      expect(new Set(readdirSync(dir))).toStrictEqual(new Set(files))
    })
  })

  describe('generator config', () => {
    // A `@ar.` translation leaves the model for config/locales, laid out as the
    // Rails i18n guide organises locale files: models/<model>/<locale>.yml.
    // The directories under `locales` are the generator's to create, and a
    // model with nothing translated (Post) gets none.
    const translated = (output: string, config: Record<string, string> = {}) => {
      const base = options(output, config)
      const [user, ...rest] = base.dmmf.datamodel.models
      const fields = user?.fields ?? []
      const name = fields.findIndex((f) => f.name === 'name')
      const named = fields[name]
      if (named === undefined) throw new Error('fixture')
      return {
        ...base,
        dmmf: {
          datamodel: {
            ...base.dmmf.datamodel,
            models: [
              {
                ...user,
                documentation: 'A user.\n@ar.name(ja: "利用者", en: "User")',
                fields: fields.with(name, {
                  ...named,
                  documentation: '@ar.presence(message: { ja: "を入力してください" })',
                }),
              },
              ...rest,
            ],
          },
        },
      } as unknown as GeneratorOptions
    }

    it('writes Active Record locale files as models/<model>/<locale>.yml beside app/models', async () => {
      const root = tmp()
      const output = path.join(root, 'app', 'models')
      const exit = await Effect.runPromiseExit(
        Effect.provide(activerecord(translated(output)), NodeFileSystem.layer),
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      const locales = path.join(root, 'config', 'locales')
      expect(readdirSync(locales)).toStrictEqual(['models'])
      expect(readdirSync(path.join(locales, 'models'))).toStrictEqual(['user'])
      expect(new Set(readdirSync(path.join(locales, 'models', 'user')))).toStrictEqual(
        new Set(['en.yml', 'ja.yml']),
      )
      expect(readFileSync(path.join(locales, 'models', 'user', 'ja.yml'), 'utf8')).toBe(`ja:
  activerecord:
    models:
      user: "利用者"
    errors:
      models:
        user:
          attributes:
            name:
              blank: "を入力してください"
`)
      expect(readFileSync(path.join(output, 'user.rb'), 'utf8')).toBe(`# A user.
class User < ApplicationRecord
  self.table_name = "User"

  enum :role, { user: "USER", admin: "ADMIN" }, validate: true

  validates :name, presence: true

  has_many :posts, foreign_key: "authorId", inverse_of: :author, dependent: :restrict_with_error
end
`)
    })

    it('puts the locale tree under the `locales` directory when it is configured', async () => {
      const root = tmp()
      const output = path.join(root, 'out')
      const exit = await Effect.runPromiseExit(
        Effect.provide(
          activerecord(translated(output, { locales: '../i18n' })),
          NodeFileSystem.layer,
        ),
      )
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(new Set(readdirSync(path.join(root, 'i18n', 'models', 'user')))).toStrictEqual(
        new Set(['en.yml', 'ja.yml']),
      )
    })

    it('asks for `locales` when a translation has nowhere to go', async () => {
      const exit = await Effect.runPromiseExit(
        Effect.provide(activerecord(translated(path.join(tmp(), 'out'))), NodeFileSystem.layer),
      )
      expect(failure(exit)).toBe(
        'Cause([Fail(GeneratorConfigError: locales is required for Hekireki-ActiveRecord when a `@ar.` message names a locale: the directory config/locales is written to, relative to output.)])',
      )
    })

    it('defaults the Ecto app module to MyApp and reads the one that is configured', async () => {
      const fallback = tmp()
      const configured = tmp()
      expect(Exit.isSuccess(await run(ecto, fallback))).toBe(true)
      expect(Exit.isSuccess(await run(ecto, configured, { app: 'Shop' }))).toBe(true)
      expect(readFileSync(path.join(fallback, 'user.ex'), 'utf8')).toBe(`defmodule MyApp.User do
  @moduledoc """
  A user.
  """

  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          name: String.t(),
          role: atom(),
          posts: [MyApp.Post.t()]
        }

  schema "User" do
    field(:id, :integer, primary_key: true)
    field(:name, :string)
    field(:role, Ecto.Enum, values: [:USER, :ADMIN])
    has_many(:posts, MyApp.Post, foreign_key: :author_id, references: :id)
  end
end`)
      expect(readFileSync(path.join(configured, 'user.ex'), 'utf8')).toBe(`defmodule Shop.User do
  @moduledoc """
  A user.
  """

  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          name: String.t(),
          role: atom(),
          posts: [Shop.Post.t()]
        }

  schema "User" do
    field(:id, :integer, primary_key: true)
    field(:name, :string)
    field(:role, Ecto.Enum, values: [:USER, :ADMIN])
    has_many(:posts, Shop.Post, foreign_key: :author_id, references: :id)
  end
end`)
    })

    it('defaults the Eloquent namespace to App\\Models and reads the one that is configured', async () => {
      const fallback = tmp()
      const configured = tmp()
      expect(Exit.isSuccess(await run(eloquent, fallback))).toBe(true)
      expect(Exit.isSuccess(await run(eloquent, configured, { namespace: 'Shop\\Models' }))).toBe(
        true,
      )
      expect(readFileSync(path.join(fallback, 'User.php'), 'utf8')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

/** A user. */
class User extends Model
{
    protected $table = 'User';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
        'name',
        'role',
    ];

    protected $casts = [
        'role' => Role::class,
    ];

    public function posts(): HasMany
    {
        return $this->hasMany(Post::class, 'authorId');
    }
}`)
      expect(readFileSync(path.join(configured, 'User.php'), 'utf8')).toBe(`<?php

namespace Shop\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

/** A user. */
class User extends Model
{
    protected $table = 'User';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
        'name',
        'role',
    ];

    protected $casts = [
        'role' => Role::class,
    ];

    public function posts(): HasMany
    {
        return $this->hasMany(Post::class, 'authorId');
    }
}`)
    })

    it('defaults the GORM package to model and reads the one that is configured', async () => {
      const fallback = tmp()
      const configured = tmp()
      expect(Exit.isSuccess(await run(gorm, fallback))).toBe(true)
      expect(Exit.isSuccess(await run(gorm, configured, { package: 'entity' }))).toBe(true)
      expect(readFileSync(path.join(fallback, 'models.go'), 'utf8')).toBe(`package model

// A user.
type User struct {
	ID    int    \`gorm:"column:id;primaryKey;autoIncrement:false;size:32" json:"id"\`
	Name  string \`gorm:"column:name;not null" json:"name"\`
	Role  string \`gorm:"column:role;not null" json:"role"\`
	Posts []Post \`gorm:"foreignKey:AuthorID;constraint:Post_authorId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

type Post struct {
	ID       int    \`gorm:"column:id;primaryKey;autoIncrement:false;size:32" json:"id"\`
	Title    string \`gorm:"column:title;not null" json:"title"\`
	AuthorID int    \`gorm:"column:authorId;size:32;not null" json:"authorId"\`
	Author   *User  \`gorm:"foreignKey:AuthorID;belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}
`)
      expect(readFileSync(path.join(configured, 'models.go'), 'utf8')).toBe(`package entity

// A user.
type User struct {
	ID    int    \`gorm:"column:id;primaryKey;autoIncrement:false;size:32" json:"id"\`
	Name  string \`gorm:"column:name;not null" json:"name"\`
	Role  string \`gorm:"column:role;not null" json:"role"\`
	Posts []Post \`gorm:"foreignKey:AuthorID;constraint:Post_authorId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

type Post struct {
	ID       int    \`gorm:"column:id;primaryKey;autoIncrement:false;size:32" json:"id"\`
	Title    string \`gorm:"column:title;not null" json:"title"\`
	AuthorID int    \`gorm:"column:authorId;size:32;not null" json:"authorId"\`
	Author   *User  \`gorm:"foreignKey:AuthorID;belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}
`)
    })

    it('passes the SeaORM renameAll through to the serde attribute', async () => {
      const plain = tmp()
      const renamed = tmp()
      expect(Exit.isSuccess(await run(seaOrm, plain))).toBe(true)
      expect(Exit.isSuccess(await run(seaOrm, renamed, { renameAll: 'camelCase' }))).toBe(true)
      expect(readFileSync(path.join(plain, 'user.rs'), 'utf8')).toBe(`use super::role::Role;
use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

/// A user.
#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "User")]
pub struct Model {
    #[sea_orm(primary_key, auto_increment = false)]
    pub id: i32,
    #[sea_orm(column_type = "Text")]
    pub name: String,
    pub role: Role,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(has_many = "super::post::Entity")]
    Posts,
}

impl Related<super::post::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::Posts.def()
    }
}

impl ActiveModelBehavior for ActiveModel {}
`)
      expect(readFileSync(path.join(renamed, 'user.rs'), 'utf8')).toBe(`use super::role::Role;
use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

/// A user.
#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[sea_orm(table_name = "User")]
pub struct Model {
    #[sea_orm(primary_key, auto_increment = false)]
    pub id: i32,
    #[sea_orm(column_type = "Text")]
    pub name: String,
    pub role: Role,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(has_many = "super::post::Entity")]
    Posts,
}

impl Related<super::post::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::Posts.def()
    }
}

impl ActiveModelBehavior for ActiveModel {}
`)
    })

    // sqlx has no Rust type it reads a PostgreSQL TIMETZ into, so no SeaORM entity could hold one.
    it('refuses @db.Timetz for SeaORM and writes nothing', async () => {
      const dir = tmp()
      const base = options(dir)
      const [first, ...rest] = base.dmmf.datamodel.models
      const user = defined(first)
      const withTimetz = {
        ...base,
        dmmf: {
          datamodel: {
            ...base.dmmf.datamodel,
            models: [
              {
                ...user,
                fields: [
                  ...user.fields,
                  {
                    name: 'opens',
                    kind: 'scalar',
                    type: 'DateTime',
                    nativeType: ['Timetz', []],
                    isList: false,
                    isRequired: true,
                    isUnique: false,
                    isId: false,
                    isReadOnly: false,
                    isGenerated: false,
                    isUpdatedAt: false,
                    hasDefaultValue: false,
                  },
                ],
              },
              ...rest,
            ],
          },
        },
      } as unknown as GeneratorOptions
      const exit = await Effect.runPromiseExit(
        Effect.provide(seaOrm(withTimetz), NodeFileSystem.layer),
      )
      expect(failure(exit)).toBe(
        'Cause([Fail(GeneratorConfigError: @db.Timetz is not supported by Hekireki-SeaORM (sqlx cannot read TIMETZ into a Rust type): User.opens. Use @db.Time or @db.Timestamptz instead.)])',
      )
      expect(readdirSync(dir)).toStrictEqual([])
    })

    it('adds the relation schemas to the zod output only when relation is on', async () => {
      const plain = tmp()
      const related = tmp()
      expect(Exit.isSuccess(await run(zod, plain, { type: 'true' }))).toBe(true)
      expect(Exit.isSuccess(await run(zod, related, { type: 'true', relation: 'true' }))).toBe(true)
      expect(readFileSync(path.join(plain, 'index.ts'), 'utf8')).toBe(`import * as z from 'zod'

/** A user. */
export const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
  role: z.enum(['USER', 'ADMIN']),
})

export type User = z.infer<typeof UserSchema>

export const PostSchema = z.object({
  id: z.number(),
  title: z.string(),
  authorId: z.number(),
})

export type Post = z.infer<typeof PostSchema>
`)
      expect(readFileSync(path.join(related, 'index.ts'), 'utf8')).toBe(`import * as z from 'zod'

/** A user. */
export const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
  role: z.enum(['USER', 'ADMIN']),
})

export type User = z.infer<typeof UserSchema>

export const PostSchema = z.object({
  id: z.number(),
  title: z.string(),
  authorId: z.number(),
})

export type Post = z.infer<typeof PostSchema>

export const UserRelationsSchema = z.object({
  ...UserSchema.shape,
  posts: z.array(PostSchema),
})

export type UserRelations = z.infer<typeof UserRelationsSchema>

export const PostRelationsSchema = z.object({
  ...PostSchema.shape,
  author: UserSchema,
})

export type PostRelations = z.infer<typeof PostRelationsSchema>
`)
    })

    it('defaults the EF Core namespace and DbContext and reads the ones that are configured', async () => {
      const fallback = tmp()
      const configured = tmp()
      expect(Exit.isSuccess(await run(efcore, fallback))).toBe(true)
      expect(
        Exit.isSuccess(
          await run(efcore, configured, { namespace: 'Shop.Data', context: 'ShopContext' }),
        ),
      ).toBe(true)
      expect(readFileSync(path.join(fallback, 'AppDbContext.cs'), 'utf8')).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Post> Posts { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        npgsql.MapEnum<Role>("Role");
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        dataSource.MapEnum<Role>("Role");
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresEnum<Role>(name: "Role");

        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Name).HasColumnName("name");
            entity.Property(e => e.Role).HasColumnName("role");
        });

        modelBuilder.Entity<Post>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Post_pkey");

            entity.ToTable("Post");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Title).HasColumnName("title");
            entity.Property(e => e.AuthorId).HasColumnName("authorId");

            entity.HasOne(d => d.Author).WithMany(p => p.Posts)
                .HasForeignKey(d => d.AuthorId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Post_authorId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
      expect(readFileSync(path.join(configured, 'ShopContext.cs'), 'utf8')).toBe(`#nullable enable

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure;

namespace Shop.Data;

public partial class ShopContext : DbContext
{
    public ShopContext(DbContextOptions<ShopContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Post> Posts { get; set; }

    public static void MapEnums(NpgsqlDbContextOptionsBuilder npgsql)
    {
        npgsql.MapEnum<Role>("Role");
    }

    public static void MapEnums(NpgsqlDataSourceBuilder dataSource)
    {
        dataSource.MapEnum<Role>("Role");
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresEnum<Role>(name: "Role");

        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Name).HasColumnName("name");
            entity.Property(e => e.Role).HasColumnName("role");
        });

        modelBuilder.Entity<Post>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Post_pkey");

            entity.ToTable("Post");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            entity.Property(e => e.Title).HasColumnName("title");
            entity.Property(e => e.AuthorId).HasColumnName("authorId");

            entity.HasOne(d => d.Author).WithMany(p => p.Posts)
                .HasForeignKey(d => d.AuthorId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Post_authorId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
`)
      expect(new Set(readdirSync(configured))).toStrictEqual(
        new Set(['Post.cs', 'Role.cs', 'ShopContext.cs', 'User.cs']),
      )
    })

    it('writes /// comments into the C# as XML doc comments, and no other comment', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(efcore, dir))).toBe(true)
      expect(readFileSync(path.join(dir, 'User.cs'), 'utf8')).toBe(`#nullable enable

using System.Collections.Generic;

namespace Models;

/// <summary>
/// A user.
/// </summary>
public partial class User
{
    public int Id { get; set; }

    public string Name { get; set; } = null!;

    public Role Role { get; set; }

    public virtual ICollection<Post> Posts { get; set; } = new List<Post>();
}
`)
      expect(readFileSync(path.join(dir, 'Post.cs'), 'utf8')).toBe(`#nullable enable

namespace Models;

public partial class Post
{
    public int Id { get; set; }

    public string Title { get; set; } = null!;

    public int AuthorId { get; set; }

    public virtual User Author { get; set; } = null!;
}
`)
      expect(readFileSync(path.join(dir, 'Role.cs'), 'utf8')).toBe(`#nullable enable

using NpgsqlTypes;

namespace Models;

public enum Role
{
    [PgName("USER")]
    User,

    [PgName("ADMIN")]
    Admin,
}
`)
    })

    it.each([['My-App'], ['class.Models'], ['1Models'], ['Models.'], ['']])(
      'refuses %j as an EF Core namespace',
      async (namespace) => {
        const dir = tmp()
        const exit = await run(efcore, dir, { namespace })
        expect(failure(exit)).toBe(
          `Cause([Fail(GeneratorConfigError: namespace for Hekireki-EFCore must be a C# namespace such as "MyApp.Models": ${namespace})])`,
        )
        expect(readdirSync(dir)).toStrictEqual([])
      },
    )

    it.each([['App Context'], ['class'], ['My.Context'], ['db'], ['record']])(
      'refuses %j as an EF Core DbContext name',
      async (context) => {
        const exit = await run(efcore, tmp(), { context })
        expect(failure(exit)).toBe(
          `Cause([Fail(GeneratorConfigError: context for Hekireki-EFCore must be a C# class name such as "AppDbContext": ${context})])`,
        )
      },
    )

    it('defaults the Exposed package to models and reads the one that is configured', async () => {
      const fallback = tmp()
      const configured = tmp()
      expect(Exit.isSuccess(await run(exposed, fallback))).toBe(true)
      expect(Exit.isSuccess(await run(exposed, configured, { package: 'com.example.db' }))).toBe(
        true,
      )
      expect(readFileSync(path.join(fallback, 'UserTable.kt'), 'utf8')).toBe(`package models

import org.jetbrains.exposed.v1.core.dao.id.IdTable

/** A user. */
object UserTable : IdTable<Int>("\\"User\\"") {
    override val id = integer("id").entityId()
    val name = text("name")
    val role = pgEnum("role", "\\"Role\\"", Role.entries, Role::dbName)
    override val primaryKey = PrimaryKey(id, name = "\\"User_pkey\\"")
}
`)
      expect(readFileSync(path.join(configured, 'UserTable.kt'), 'utf8'))
        .toBe(`package com.example.db

import org.jetbrains.exposed.v1.core.dao.id.IdTable

/** A user. */
object UserTable : IdTable<Int>("\\"User\\"") {
    override val id = integer("id").entityId()
    val name = text("name")
    val role = pgEnum("role", "\\"Role\\"", Role.entries, Role::dbName)
    override val primaryKey = PrimaryKey(id, name = "\\"User_pkey\\"")
}
`)
    })

    it('writes the Exposed entities unless dao is false', async () => {
      const withDao = tmp()
      const withoutDao = tmp()
      expect(Exit.isSuccess(await run(exposed, withDao, { dao: 'true' }))).toBe(true)
      expect(Exit.isSuccess(await run(exposed, withoutDao, { dao: 'false' }))).toBe(true)
      expect(new Set(readdirSync(withDao))).toStrictEqual(
        new Set([
          'ColumnTypes.kt',
          'PostEntity.kt',
          'PostTable.kt',
          'PrismaSchema.kt',
          'Role.kt',
          'UserEntity.kt',
          'UserTable.kt',
        ]),
      )
      expect(new Set(readdirSync(withoutDao))).toStrictEqual(
        new Set(['ColumnTypes.kt', 'PostTable.kt', 'PrismaSchema.kt', 'Role.kt', 'UserTable.kt']),
      )
    })

    it.each([['com-example'], ['class.models'], ['1models'], ['models.'], ['com..db'], ['']])(
      'refuses %j as a Kotlin package',
      async (packageName) => {
        const dir = tmp()
        const exit = await run(exposed, dir, { package: packageName })
        expect(failure(exit)).toBe(
          `Cause([Fail(GeneratorConfigError: package for Hekireki-Exposed must be a Kotlin package such as "com.example.db": ${packageName})])`,
        )
        expect(readdirSync(dir)).toStrictEqual([])
      },
    )

    it.each([['yes'], ['TRUE'], ['0'], ['']])(
      'refuses %j as the Exposed dao switch',
      async (dao) => {
        const dir = tmp()
        const exit = await run(exposed, dir, { dao })
        expect(failure(exit)).toBe(
          `Cause([Fail(GeneratorConfigError: dao for Hekireki-Exposed must be true or false: ${dao})])`,
        )
        expect(readdirSync(dir)).toStrictEqual([])
      },
    )

    it('names the schema in the Atlas output when schemaName is configured', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(atlas, dir, { schemaName: 'shop' }))).toBe(true)
      expect(readFileSync(path.join(dir, 'schema.hcl'), 'utf8')).toBe(`enum "Role" {
  schema = schema.shop
  values = ["USER", "ADMIN"]
}

# A user.
table "User" {
  schema = schema.shop
  column "id" {
    null = false
    type = integer
  }
  column "name" {
    null = false
    type = text
  }
  column "role" {
    null = false
    type = enum.Role
  }
}

table "Post" {
  schema = schema.shop
  column "id" {
    null = false
    type = integer
  }
  column "title" {
    null = false
    type = text
  }
  column "authorId" {
    null = false
    type = integer
  }
  foreign_key "Post_authorId_fkey" {
    columns     = [column.authorId]
    ref_columns = [table.User.column.id]
    on_update   = CASCADE
    on_delete   = RESTRICT
  }
}

schema "shop" {}
`)
    })
  })

  describe('datasource provider', () => {
    it.each(['postgresql', 'cockroachdb', 'mysql', 'sqlite'])(
      'accepts %s for Atlas',
      async (provider) => {
        expect(Exit.isSuccess(await run(atlas, tmp(), {}, provider))).toBe(true)
      },
    )

    it('names the unsupported provider it was given, and the ones it takes', async () => {
      expect(failure(await run(atlas, tmp(), {}, 'mongodb'))).toBe(
        'Cause([Fail(GeneratorConfigError: Unsupported provider for Hekireki-Atlas: mongodb. Supported providers are postgresql, cockroachdb, mysql, and sqlite.)])',
      )
    })

    // The bug this test was written for: an unsupported provider used to be *returned* out of the
    // Effect.gen block as a success value, so `prisma generate` reported the target as done and
    // wrote no schema at all.
    it('fails on a provider Drizzle has no dialect for, rather than reporting success', async () => {
      const exit = await run(drizzle, tmp(), {}, 'mongodb')
      expect(Exit.isSuccess(exit)).toBe(false)
      expect(failure(exit)).toBe(
        'Cause([Fail(GeneratorConfigError: Unsupported provider for Hekireki-Drizzle: mongodb. Supported providers are postgresql, cockroachdb, mysql, and sqlite.)])',
      )
    })

    it.each(['sqlserver', 'cockroachdb', 'mongodb'])(
      'refuses %s for EF Core, which it maps onto PostgreSQL, MySQL and SQLite only',
      async (provider) => {
        const dir = tmp()
        const exit = await run(efcore, dir, {}, provider)
        expect(failure(exit)).toBe(
          `Cause([Fail(GeneratorConfigError: Unsupported provider for Hekireki-EFCore: ${provider}. Supported providers are postgresql, mysql and sqlite.)])`,
        )
        expect(readdirSync(dir)).toStrictEqual([])
      },
    )

    it.each([
      [
        'mysql',
        `entity.Property(e => e.Name)
                .HasMaxLength(191)
                .HasColumnName("name");`,
        `entity.Property(e => e.Title)
                .HasMaxLength(191)
                .HasColumnName("title");`,
      ],
      [
        'sqlite',
        'entity.Property(e => e.Name).HasColumnName("name");',
        'entity.Property(e => e.Title).HasColumnName("title");',
      ],
    ])('writes EF Core models for %s that do not name Npgsql', async (provider, name, title) => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(efcore, dir, {}, provider))).toBe(true)
      expect(readFileSync(path.join(dir, 'AppDbContext.cs'), 'utf8')).toBe(`#nullable enable

using System;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Models;

public partial class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Post> Posts { get; set; }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove<ForeignKeyIndexConvention>();
        ConfigureConventionsPartial(configurationBuilder);
    }

    partial void ConfigureConventionsPartial(ModelConfigurationBuilder configurationBuilder);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("User_pkey");

            entity.ToTable("User");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            ${name}
            entity.Property(e => e.Role)
                .HasConversion<RoleConverter>()
                .HasColumnName("role");
        });

        modelBuilder.Entity<Post>(entity =>
        {
            entity.HasKey(e => e.Id).HasName("Post_pkey");

            entity.ToTable("Post");

            entity.Property(e => e.Id)
                .ValueGeneratedNever()
                .HasColumnName("id");
            ${title}
            entity.Property(e => e.AuthorId).HasColumnName("authorId");

            entity.HasOne(d => d.Author).WithMany(p => p.Posts)
                .HasForeignKey(d => d.AuthorId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("Post_authorId_fkey");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}

file sealed class RoleConverter : ValueConverter<Role, string>
{
    public RoleConverter()
        : base(v => v == Role.User ? "USER" : v == Role.Admin ? "ADMIN" : v.ToString(), v => v == "USER" ? Role.User : v == "ADMIN" ? Role.Admin : Enum.Parse<Role>(v))
    {
    }
}
`)
    })

    it('names the provider Void has no database for, and writes nothing', async () => {
      const dir = tmp()
      expect(failure(await run(voidCloud, dir, {}, 'sqlserver'))).toBe(
        'Cause([Fail(GeneratorConfigError: Unsupported provider for Hekireki-Void: sqlserver. Supported providers are sqlite (D1), postgresql, cockroachdb, and mysql.)])',
      )
      expect(readdirSync(dir)).toStrictEqual([])
    })

    it('leaves out the table `external` names, which `externalModule` exports', async () => {
      const dir = tmp()
      const exit = await run(
        voidCloud,
        dir,
        { externalModule: '@auth-schema', external: 'User:userTable' },
        'sqlite',
      )
      expect(failure(exit)).toBe('')
      expect(readFileSync(path.join(dir, 'schema.ts'), 'utf8'))
        .toBe(`import { foreignKey, integer, sqliteTable, text } from 'void/schema-d1'
import { userTable } from '@auth-schema'

export const post = sqliteTable(
  'Post',
  {
    id: integer('id').primaryKey(),
    title: text('title').notNull(),
    authorId: integer('authorId').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'Post_authorId_fkey',
      columns: [table.authorId],
      foreignColumns: [userTable.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
  ],
)
`)
    })

    it('asks for the module of the tables `external` names, and writes nothing', async () => {
      const dir = tmp()
      expect(failure(await run(voidCloud, dir, { external: 'User:userTable' }, 'sqlite'))).toBe(
        'Cause([Fail(GeneratorConfigError: Hekireki-Void: `external` needs `externalModule`, the module that exports the tables (externalModule = "@auth-schema").)])',
      )
      expect(readdirSync(dir)).toStrictEqual([])
    })

    it.each(['userTable', 'User:', ':userTable'])(
      'refuses the `external` entry %s, which is not a table and its export',
      async (entry) => {
        const dir = tmp()
        const exit = await run(
          voidCloud,
          dir,
          { externalModule: '@auth-schema', external: entry },
          'sqlite',
        )
        expect(failure(exit)).toBe(
          `Cause([Fail(GeneratorConfigError: Hekireki-Void: an \`external\` entry is a table and its export, "user:userTable": ${entry})])`,
        )
        expect(readdirSync(dir)).toStrictEqual([])
      },
    )

    it('refuses an export of `external` that is not an identifier', async () => {
      const dir = tmp()
      const exit = await run(
        voidCloud,
        dir,
        { externalModule: '@auth-schema', external: 'User:user-table' },
        'sqlite',
      )
      expect(failure(exit)).toBe(
        'Cause([Fail(GeneratorConfigError: Hekireki-Void: the export of the external table User is not an identifier: user-table.)])',
      )
      expect(readdirSync(dir)).toStrictEqual([])
    })

    it.each(['mysql', 'sqlite', 'sqlserver', 'cockroachdb', 'mongodb'])(
      'refuses %s for Exposed, which it maps onto PostgreSQL only',
      async (provider) => {
        const dir = tmp()
        const exit = await run(exposed, dir, {}, provider)
        expect(failure(exit)).toBe(
          `Cause([Fail(GeneratorConfigError: Unsupported provider for Hekireki-Exposed: ${provider}. Supported providers are postgresql.)])`,
        )
        expect(readdirSync(dir)).toStrictEqual([])
      },
    )

    it('writes nothing when the provider is refused', async () => {
      const dir = tmp()
      await run(drizzle, dir, {}, 'mongodb')
      expect(readdirSync(dir)).toStrictEqual([])
    })
  })

  describe('ZodOpenAPIHono', () => {
    it('writes the document and the app Hono Takibi makes of it, the handlers calling prisma', async () => {
      const dir = tmp()
      const exit = await run(zodOpenapiHono, dir)
      expect(failure(exit)).toBe('')
      expect(readdirSync(dir).toSorted()).toStrictEqual([
        'handlers',
        'index.ts',
        'openapi.yaml',
        'routes.ts',
      ])
      expect(readFileSync(path.join(dir, 'handlers', 'user.ts'), 'utf8'))
        .toBe(`import type { RouteHandler } from '@hono/zod-openapi'
import type {
  getUsersRoute,
  postUsersRoute,
  getUsersIdRoute,
  patchUsersIdRoute,
  deleteUsersIdRoute,
} from '../routes'
import { prisma } from '../prisma'

export const getUsersRouteHandler: RouteHandler<typeof getUsersRoute> = async (c) => {
  const { limit, offset } = c.req.valid('query')
  const [rows, total] = await Promise.all([
    prisma.user.findMany({ take: limit, skip: offset, orderBy: [{ id: 'asc' }] }),
    prisma.user.count(),
  ])
  return c.json(rows, 200, { 'X-Total-Count': String(total) })
}

export const postUsersRouteHandler: RouteHandler<typeof postUsersRoute> = async (c) => {
  const data = c.req.valid('json')
  const row = await prisma.user.create({ data })
  return c.json(row, 201)
}

export const getUsersIdRouteHandler: RouteHandler<typeof getUsersIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const row = await prisma.user.findFirst({ where: { id: data.id } })
  if (row === null) return c.body(null, 404)
  return c.json(row, 200)
}

export const patchUsersIdRouteHandler: RouteHandler<typeof patchUsersIdRoute> = async (c) => {
  const data = { ...c.req.valid('param'), ...c.req.valid('json') }
  const { count } = await prisma.user.updateMany({ where: { id: data.id }, data })
  if (count === 0) return c.body(null, 404)
  const row = await prisma.user.findFirstOrThrow({ where: { id: data.id } })
  return c.json(row, 200)
}

export const deleteUsersIdRouteHandler: RouteHandler<typeof deleteUsersIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const { count } = await prisma.user.deleteMany({ where: { id: data.id } })
  if (count === 0) return c.body(null, 404)
  return c.body(null, 204)
}
`)
    })

    it('keeps a handler written by hand when it runs again', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(zodOpenapiHono, dir))).toBe(true)
      const file = path.join(dir, 'handlers', 'user.ts')
      const edited = readFileSync(file, 'utf8').replace(
        'prisma.user.count()',
        "prisma.user.count({ where: { name: 'kept' } })",
      )
      expect(edited).not.toBe(readFileSync(file, 'utf8'))
      writeFileSync(file, edited)
      expect(Exit.isSuccess(await run(zodOpenapiHono, dir))).toBe(true)
      expect(readFileSync(file, 'utf8')).toBe(`import type { RouteHandler } from '@hono/zod-openapi'
import type {
  deleteUsersIdRoute,
  getUsersIdRoute,
  getUsersRoute,
  patchUsersIdRoute,
  postUsersRoute,
} from '../routes'
import { prisma } from '../prisma'

export const getUsersRouteHandler: RouteHandler<typeof getUsersRoute> = async (c) => {
  const { limit, offset } = c.req.valid('query')
  const [rows, total] = await Promise.all([
    prisma.user.findMany({ take: limit, skip: offset, orderBy: [{ id: 'asc' }] }),
    prisma.user.count({ where: { name: 'kept' } }),
  ])
  return c.json(rows, 200, { 'X-Total-Count': String(total) })
}

export const postUsersRouteHandler: RouteHandler<typeof postUsersRoute> = async (c) => {
  const data = c.req.valid('json')
  const row = await prisma.user.create({ data })
  return c.json(row, 201)
}

export const getUsersIdRouteHandler: RouteHandler<typeof getUsersIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const row = await prisma.user.findFirst({ where: { id: data.id } })
  if (row === null) return c.body(null, 404)
  return c.json(row, 200)
}

export const patchUsersIdRouteHandler: RouteHandler<typeof patchUsersIdRoute> = async (c) => {
  const data = { ...c.req.valid('param'), ...c.req.valid('json') }
  const { count } = await prisma.user.updateMany({ where: { id: data.id }, data })
  if (count === 0) return c.body(null, 404)
  const row = await prisma.user.findFirstOrThrow({ where: { id: data.id } })
  return c.json(row, 200)
}

export const deleteUsersIdRouteHandler: RouteHandler<typeof deleteUsersIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const { count } = await prisma.user.deleteMany({ where: { id: data.id } })
  if (count === 0) return c.body(null, 404)
  return c.body(null, 204)
}
`)
    })

    it('imports prisma from the module prisma names, as the handlers see it', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(zodOpenapiHono, dir, { prisma: '../lib/db' }))).toBe(true)
      expect(readFileSync(path.join(dir, 'handlers', 'post.ts'), 'utf8'))
        .toBe(`import type { RouteHandler } from '@hono/zod-openapi'
import type {
  getPostsRoute,
  postPostsRoute,
  getPostsIdRoute,
  patchPostsIdRoute,
  deletePostsIdRoute,
} from '../routes'
import { prisma } from '../../lib/db'

export const getPostsRouteHandler: RouteHandler<typeof getPostsRoute> = async (c) => {
  const { limit, offset } = c.req.valid('query')
  const [rows, total] = await Promise.all([
    prisma.post.findMany({ take: limit, skip: offset, orderBy: [{ id: 'asc' }] }),
    prisma.post.count(),
  ])
  return c.json(rows, 200, { 'X-Total-Count': String(total) })
}

export const postPostsRouteHandler: RouteHandler<typeof postPostsRoute> = async (c) => {
  const data = c.req.valid('json')
  const row = await prisma.post.create({ data })
  return c.json(row, 201)
}

export const getPostsIdRouteHandler: RouteHandler<typeof getPostsIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const row = await prisma.post.findFirst({ where: { id: data.id } })
  if (row === null) return c.body(null, 404)
  return c.json(row, 200)
}

export const patchPostsIdRouteHandler: RouteHandler<typeof patchPostsIdRoute> = async (c) => {
  const data = { ...c.req.valid('param'), ...c.req.valid('json') }
  const { count } = await prisma.post.updateMany({ where: { id: data.id }, data })
  if (count === 0) return c.body(null, 404)
  const row = await prisma.post.findFirstOrThrow({ where: { id: data.id } })
  return c.json(row, 200)
}

export const deletePostsIdRouteHandler: RouteHandler<typeof deletePostsIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const { count } = await prisma.post.deleteMany({ where: { id: data.id } })
  if (count === 0) return c.body(null, 404)
  return c.body(null, 204)
}
`)
      const aliased = tmp()
      expect(Exit.isSuccess(await run(zodOpenapiHono, aliased, { prisma: '@/db' }))).toBe(true)
      expect(readFileSync(path.join(aliased, 'handlers', 'post.ts'), 'utf8'))
        .toBe(`import type { RouteHandler } from '@hono/zod-openapi'
import type {
  getPostsRoute,
  postPostsRoute,
  getPostsIdRoute,
  patchPostsIdRoute,
  deletePostsIdRoute,
} from '../routes'
import { prisma } from '@/db'

export const getPostsRouteHandler: RouteHandler<typeof getPostsRoute> = async (c) => {
  const { limit, offset } = c.req.valid('query')
  const [rows, total] = await Promise.all([
    prisma.post.findMany({ take: limit, skip: offset, orderBy: [{ id: 'asc' }] }),
    prisma.post.count(),
  ])
  return c.json(rows, 200, { 'X-Total-Count': String(total) })
}

export const postPostsRouteHandler: RouteHandler<typeof postPostsRoute> = async (c) => {
  const data = c.req.valid('json')
  const row = await prisma.post.create({ data })
  return c.json(row, 201)
}

export const getPostsIdRouteHandler: RouteHandler<typeof getPostsIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const row = await prisma.post.findFirst({ where: { id: data.id } })
  if (row === null) return c.body(null, 404)
  return c.json(row, 200)
}

export const patchPostsIdRouteHandler: RouteHandler<typeof patchPostsIdRoute> = async (c) => {
  const data = { ...c.req.valid('param'), ...c.req.valid('json') }
  const { count } = await prisma.post.updateMany({ where: { id: data.id }, data })
  if (count === 0) return c.body(null, 404)
  const row = await prisma.post.findFirstOrThrow({ where: { id: data.id } })
  return c.json(row, 200)
}

export const deletePostsIdRouteHandler: RouteHandler<typeof deletePostsIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const { count } = await prisma.post.deleteMany({ where: { id: data.id } })
  if (count === 0) return c.body(null, 404)
  return c.body(null, 204)
}
`)
    })

    it('guards every model with the JWT auth.ts, keeping an auth.ts that is there', async () => {
      const dir = tmp()
      expect(failure(await run(zodOpenapiHono, dir, { auth: 'jwt' }))).toBe('')
      expect(readFileSync(path.join(dir, 'auth.ts'), 'utf8'))
        .toBe(`import { env } from 'hono/adapter'
import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import { jwt } from 'hono/jwt'

/** The longest a token may live, from its \`iat\` to its \`exp\`: one issued for longer is refused. */
const MAX_TOKEN_LIFETIME_SECONDS = 60 * 60

/** The fewest bytes \`JWT_SECRET\` may have: HS256 takes a key no shorter than its 32-byte hash. */
const MIN_SECRET_BYTES = 32

/** A claim of the token's payload when it is a number, and undefined otherwise. */
function numberClaim(payload: unknown, name: string) {
  if (typeof payload !== 'object' || payload === null) return undefined
  const value: unknown = Reflect.get(payload, name)
  return typeof value === 'number' ? value : undefined
}

/** The 401 a token is refused with when it is missing or lacks a claim it must have. */
function unauthorized(description: string) {
  return new HTTPException(401, {
    res: new Response('Unauthorized', {
      status: 401,
      headers: {
        'WWW-Authenticate': 'Bearer error="invalid_token",error_description="' + description + '"',
      },
    }),
  })
}

/** The claim of the token that holds the roles of its user: a string, or an array of strings. */
const ROLE_CLAIM = 'role'

/**
 * The roles of which a token must hold one to reach the API, answered 403 otherwise. The API
 * writes every model, so only an admin reaches it until this says who else may; an empty list
 * lets any valid token through.
 */
const REQUIRED_ROLES: readonly string[] = ['admin']

/** The roles the token's payload holds under ROLE_CLAIM. */
function rolesOf(payload: unknown): readonly string[] {
  if (typeof payload !== 'object' || payload === null) return []
  const value: unknown = Reflect.get(payload, ROLE_CLAIM)
  if (typeof value === 'string') return [value]
  return Array.isArray(value) ? value.filter((role) => typeof role === 'string') : []
}

/** Whether the token holds one of REQUIRED_ROLES, or none is asked for. */
function hasRequiredRole(payload: unknown) {
  if (REQUIRED_ROLES.length === 0) return true
  return rolesOf(payload).some((role) => REQUIRED_ROLES.includes(role))
}

/** The 403 a valid token is refused with when it lacks every role REQUIRED_ROLES names. */
function forbidden() {
  return new HTTPException(403, { res: new Response('Forbidden', { status: 403 }) })
}

/**
 * Lets a request through with a JWT in \`Authorization: Bearer <token>\`, signed with HS256 by the
 * secret \`JWT_SECRET\`, issued by \`JWT_ISSUER\` for \`JWT_AUDIENCE\`, with an \`exp\` at most
 * MAX_TOKEN_LIFETIME_SECONDS after its \`iat\`, and answers 401 otherwise; a token without one of
 * REQUIRED_ROLES is answered 403. The variables are read from the environment of the runtime
 * (\`process.env\` on Node, the bindings on Workers). Without one of them, or with a secret shorter
 * than MIN_SECRET_BYTES, every request fails with 500: the app never runs unguarded. A handler
 * reads the token's payload with \`c.get('jwtPayload')\`.
 */
export const auth = createMiddleware(async (c, next) => {
  const { JWT_SECRET, JWT_ISSUER, JWT_AUDIENCE } = env<{
    JWT_SECRET?: string
    JWT_ISSUER?: string
    JWT_AUDIENCE?: string
  }>(c)
  if (!JWT_SECRET || new TextEncoder().encode(JWT_SECRET).length < MIN_SECRET_BYTES) {
    throw new Error('JWT_SECRET must be a random secret of at least 32 bytes')
  }
  if (!JWT_ISSUER || !JWT_AUDIENCE) throw new Error('JWT_ISSUER and JWT_AUDIENCE must be set')
  const verify = jwt({
    secret: JWT_SECRET,
    alg: 'HS256',
    verification: { iss: JWT_ISSUER, aud: JWT_AUDIENCE },
  })
  return verify(c, async () => {
    // hono/jwt checks exp and iat only when the token has them: one without either never expires.
    const payload = c.get('jwtPayload')
    const exp = numberClaim(payload, 'exp')
    const iat = numberClaim(payload, 'iat')
    if (exp === undefined || iat === undefined) throw unauthorized('token without exp or iat')
    if (exp - iat > MAX_TOKEN_LIFETIME_SECONDS) throw unauthorized('token lives too long')
    if (!hasRequiredRole(payload)) throw forbidden()
    await next()
  })
})
`)
      expect(readFileSync(path.join(dir, 'index.ts'), 'utf8'))
        .toBe(`import { OpenAPIHono } from '@hono/zod-openapi'
import {
  getUsersRoute,
  postUsersRoute,
  getUsersIdRoute,
  patchUsersIdRoute,
  deleteUsersIdRoute,
  getPostsRoute,
  postPostsRoute,
  getPostsIdRoute,
  patchPostsIdRoute,
  deletePostsIdRoute,
} from './routes'
import {
  getUsersRouteHandler,
  postUsersRouteHandler,
  getUsersIdRouteHandler,
  patchUsersIdRouteHandler,
  deleteUsersIdRouteHandler,
  getPostsRouteHandler,
  postPostsRouteHandler,
  getPostsIdRouteHandler,
  patchPostsIdRouteHandler,
  deletePostsIdRouteHandler,
} from './handlers'
import { auth } from './auth'

const app = new OpenAPIHono()

app.use('/users/*', auth)
app.use('/posts/*', auth)

export const api = app
  .openapi(getUsersRoute, getUsersRouteHandler)
  .openapi(postUsersRoute, postUsersRouteHandler)
  .openapi(getUsersIdRoute, getUsersIdRouteHandler)
  .openapi(patchUsersIdRoute, patchUsersIdRouteHandler)
  .openapi(deleteUsersIdRoute, deleteUsersIdRouteHandler)
  .openapi(getPostsRoute, getPostsRouteHandler)
  .openapi(postPostsRoute, postPostsRouteHandler)
  .openapi(getPostsIdRoute, getPostsIdRouteHandler)
  .openapi(patchPostsIdRoute, patchPostsIdRouteHandler)
  .openapi(deletePostsIdRoute, deletePostsIdRouteHandler)

export default app
`)
      const document = parse(readFileSync(path.join(dir, 'openapi.yaml'), 'utf8')) as {
        readonly components: { readonly securitySchemes: unknown }
      }
      expect(document.components.securitySchemes).toStrictEqual({
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      })
      writeFileSync(path.join(dir, 'auth.ts'), 'export const auth = custom\n')
      expect(failure(await run(zodOpenapiHono, dir, { auth: 'jwt' }))).toBe('')
      expect(readFileSync(path.join(dir, 'auth.ts'), 'utf8')).toBe('export const auth = custom\n')
      // Hono Takibi sorts the imports it merges.
      expect(readFileSync(path.join(dir, 'index.ts'), 'utf8'))
        .toBe(`import { OpenAPIHono } from '@hono/zod-openapi'
import {
  deletePostsIdRoute,
  deleteUsersIdRoute,
  getPostsIdRoute,
  getPostsRoute,
  getUsersIdRoute,
  getUsersRoute,
  patchPostsIdRoute,
  patchUsersIdRoute,
  postPostsRoute,
  postUsersRoute,
} from './routes'
import {
  deletePostsIdRouteHandler,
  deleteUsersIdRouteHandler,
  getPostsIdRouteHandler,
  getPostsRouteHandler,
  getUsersIdRouteHandler,
  getUsersRouteHandler,
  patchPostsIdRouteHandler,
  patchUsersIdRouteHandler,
  postPostsRouteHandler,
  postUsersRouteHandler,
} from './handlers'
import { auth } from './auth'

const app = new OpenAPIHono()

app.use('/users/*', auth)
app.use('/posts/*', auth)

export const api = app
  .openapi(getUsersRoute, getUsersRouteHandler)
  .openapi(postUsersRoute, postUsersRouteHandler)
  .openapi(getUsersIdRoute, getUsersIdRouteHandler)
  .openapi(patchUsersIdRoute, patchUsersIdRouteHandler)
  .openapi(deleteUsersIdRoute, deleteUsersIdRouteHandler)
  .openapi(getPostsRoute, getPostsRouteHandler)
  .openapi(postPostsRoute, postPostsRouteHandler)
  .openapi(getPostsIdRoute, getPostsIdRouteHandler)
  .openapi(patchPostsIdRoute, patchPostsIdRouteHandler)
  .openapi(deletePostsIdRoute, deletePostsIdRouteHandler)

export default app
`)
    })

    it('guards every model with the JWKS auth.ts', async () => {
      const dir = tmp()
      expect(failure(await run(zodOpenapiHono, dir, { auth: 'jwks' }))).toBe('')
      expect(readFileSync(path.join(dir, 'auth.ts'), 'utf8'))
        .toBe(`import { env } from 'hono/adapter'
import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import { jwk } from 'hono/jwk'
import { decode } from 'hono/jwt'
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws'

/** The algorithms a token may be signed with: asymmetric only, so no key here signs one. */
const ALGORITHMS = ['RS256', 'PS256', 'ES256', 'EdDSA'] as const

/** A claim of the token's payload when it is a number, and undefined otherwise. */
function numberClaim(payload: unknown, name: string) {
  if (typeof payload !== 'object' || payload === null) return undefined
  const value: unknown = Reflect.get(payload, name)
  return typeof value === 'number' ? value : undefined
}

/** The 401 a token is refused with when it is missing or lacks a claim it must have. */
function unauthorized(description: string) {
  return new HTTPException(401, {
    res: new Response('Unauthorized', {
      status: 401,
      headers: {
        'WWW-Authenticate': 'Bearer error="invalid_token",error_description="' + description + '"',
      },
    }),
  })
}

/** The claim of the token that holds the roles of its user: a string, or an array of strings. */
const ROLE_CLAIM = 'role'

/**
 * The roles of which a token must hold one to reach the API, answered 403 otherwise. The API
 * writes every model, so only an admin reaches it until this says who else may; an empty list
 * lets any valid token through.
 */
const REQUIRED_ROLES: readonly string[] = ['admin']

/** The roles the token's payload holds under ROLE_CLAIM. */
function rolesOf(payload: unknown): readonly string[] {
  if (typeof payload !== 'object' || payload === null) return []
  const value: unknown = Reflect.get(payload, ROLE_CLAIM)
  if (typeof value === 'string') return [value]
  return Array.isArray(value) ? value.filter((role) => typeof role === 'string') : []
}

/** Whether the token holds one of REQUIRED_ROLES, or none is asked for. */
function hasRequiredRole(payload: unknown) {
  if (REQUIRED_ROLES.length === 0) return true
  return rolesOf(payload).some((role) => REQUIRED_ROLES.includes(role))
}

/** The 403 a valid token is refused with when it lacks every role REQUIRED_ROLES names. */
function forbidden() {
  return new HTTPException(403, { res: new Response('Forbidden', { status: 403 }) })
}

/** How long the keys fetched from the issuer are used before they are fetched again. */
const JWKS_CACHE_SECONDS = 10 * 60

/** The least time between two fetches for a \`kid\` the cache lacks: no token hammers the issuer. */
const JWKS_REFETCH_SECONDS = 60

let cache: { uri: string; keys: HonoJsonWebKey[]; fetchedAt: number } | undefined

/** The keys the issuer publishes, fetched and cached. */
async function fetchKeys(uri: string) {
  const response = await fetch(uri)
  if (!response.ok) throw new Error('The issuer answered ' + response.status + ' for its keys')
  const body: unknown = await response.json()
  const keys: unknown =
    typeof body === 'object' && body !== null ? Reflect.get(body, 'keys') : undefined
  if (!Array.isArray(keys)) throw new Error('The issuer answered no keys')
  cache = { uri, keys, fetchedAt: Date.now() }
  return cache.keys
}

/** The keys for a token: the cached ones, fetched again when they are old or lack its \`kid\`. */
async function keysFor(uri: string, token: string | undefined) {
  if (cache === undefined || cache.uri !== uri) return fetchKeys(uri)
  const age = (Date.now() - cache.fetchedAt) / 1000
  if (age > JWKS_CACHE_SECONDS) return fetchKeys(uri)
  const kid = token === undefined ? undefined : decode(token).header.kid
  const known = cache.keys.some((key) => key.kid === kid)
  return known || age < JWKS_REFETCH_SECONDS ? cache.keys : fetchKeys(uri)
}

/** \`JWKS_URI\` when it is https, or http on this machine (an issuer run for development). */
function jwksUri(uri: string) {
  const url = new URL(uri)
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return url.href
  throw new Error('JWKS_URI must be an https URL')
}

/**
 * Lets a request through with a JWT in \`Authorization: Bearer <token>\`, signed with a key the
 * issuer publishes at \`JWKS_URI\`, issued by \`JWT_ISSUER\` for \`JWT_AUDIENCE\`, with an \`exp\`, and
 * answers 401 otherwise; a token without one of REQUIRED_ROLES is answered 403. The variables are
 * read from the environment of the runtime (\`process.env\` on Node, the bindings on Workers).
 * Without one of them every request fails with 500: the app never runs unguarded. A handler reads
 * the token's payload with \`c.get('jwtPayload')\`.
 */
export const auth = createMiddleware(async (c, next) => {
  const { JWKS_URI, JWT_ISSUER, JWT_AUDIENCE } = env<{
    JWKS_URI?: string
    JWT_ISSUER?: string
    JWT_AUDIENCE?: string
  }>(c)
  if (!JWKS_URI || !JWT_ISSUER || !JWT_AUDIENCE) {
    throw new Error('JWKS_URI, JWT_ISSUER and JWT_AUDIENCE must be set')
  }
  const uri = jwksUri(JWKS_URI)
  const verify = jwk({
    keys: (ctx) => keysFor(uri, ctx.req.header('Authorization')?.split(/\\s+/)[1]),
    alg: [...ALGORITHMS],
    verification: { iss: JWT_ISSUER, aud: JWT_AUDIENCE },
  })
  return verify(c, async () => {
    // hono/jwt checks exp only when the token has it: one without it never expires.
    const payload = c.get('jwtPayload')
    if (numberClaim(payload, 'exp') === undefined) throw unauthorized('token without exp')
    if (!hasRequiredRole(payload)) throw forbidden()
    await next()
  })
})
`)
      expect(readFileSync(path.join(dir, 'index.ts'), 'utf8'))
        .toBe(`import { OpenAPIHono } from '@hono/zod-openapi'
import {
  getUsersRoute,
  postUsersRoute,
  getUsersIdRoute,
  patchUsersIdRoute,
  deleteUsersIdRoute,
  getPostsRoute,
  postPostsRoute,
  getPostsIdRoute,
  patchPostsIdRoute,
  deletePostsIdRoute,
} from './routes'
import {
  getUsersRouteHandler,
  postUsersRouteHandler,
  getUsersIdRouteHandler,
  patchUsersIdRouteHandler,
  deleteUsersIdRouteHandler,
  getPostsRouteHandler,
  postPostsRouteHandler,
  getPostsIdRouteHandler,
  patchPostsIdRouteHandler,
  deletePostsIdRouteHandler,
} from './handlers'
import { auth } from './auth'

const app = new OpenAPIHono()

app.use('/users/*', auth)
app.use('/posts/*', auth)

export const api = app
  .openapi(getUsersRoute, getUsersRouteHandler)
  .openapi(postUsersRoute, postUsersRouteHandler)
  .openapi(getUsersIdRoute, getUsersIdRouteHandler)
  .openapi(patchUsersIdRoute, patchUsersIdRouteHandler)
  .openapi(deleteUsersIdRoute, deleteUsersIdRouteHandler)
  .openapi(getPostsRoute, getPostsRouteHandler)
  .openapi(postPostsRoute, postPostsRouteHandler)
  .openapi(getPostsIdRoute, getPostsIdRouteHandler)
  .openapi(patchPostsIdRoute, patchPostsIdRouteHandler)
  .openapi(deletePostsIdRoute, deletePostsIdRouteHandler)

export default app
`)
      const document = parse(readFileSync(path.join(dir, 'openapi.yaml'), 'utf8')) as {
        readonly components: { readonly securitySchemes: unknown }
      }
      expect(document.components.securitySchemes).toStrictEqual({
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      })
    })

    it('guards every model with the Cloudflare Access auth.ts, naming its header in the document', async () => {
      const dir = tmp()
      expect(failure(await run(zodOpenapiHono, dir, { auth: 'cloudflare-access' }))).toBe('')
      expect(readFileSync(path.join(dir, 'auth.ts'), 'utf8'))
        .toBe(`import { env } from 'hono/adapter'
import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import { decode, verifyWithJwks } from 'hono/jwt'
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws'

/** The header Cloudflare Access puts its token in, as it is, without \`Bearer\`. */
const ACCESS_HEADER = 'Cf-Access-Jwt-Assertion'

/** The path under the team domain where Access publishes its keys. */
const ACCESS_CERTS_PATH = '/cdn-cgi/access/certs'

/** A claim of the token's payload when it is a number, and undefined otherwise. */
function numberClaim(payload: unknown, name: string) {
  if (typeof payload !== 'object' || payload === null) return undefined
  const value: unknown = Reflect.get(payload, name)
  return typeof value === 'number' ? value : undefined
}

/** The 401 a token is refused with when it is missing or lacks a claim it must have. */
function unauthorized(description: string) {
  return new HTTPException(401, {
    res: new Response('Unauthorized', {
      status: 401,
      headers: {
        'WWW-Authenticate': 'Bearer error="invalid_token",error_description="' + description + '"',
      },
    }),
  })
}

/** The claim of the token that holds the roles of its user: a string, or an array of strings. */
const ROLE_CLAIM = 'role'

/**
 * The roles of which a token must hold one, answered 403 otherwise. Cloudflare Access's token
 * carries no role: its policy decides who reaches the app, so none is asked for here. Name roles
 * (and ROLE_CLAIM) when the identity provider's groups are passed into the token.
 */
const REQUIRED_ROLES: readonly string[] = []

/** The roles the token's payload holds under ROLE_CLAIM. */
function rolesOf(payload: unknown): readonly string[] {
  if (typeof payload !== 'object' || payload === null) return []
  const value: unknown = Reflect.get(payload, ROLE_CLAIM)
  if (typeof value === 'string') return [value]
  return Array.isArray(value) ? value.filter((role) => typeof role === 'string') : []
}

/** Whether the token holds one of REQUIRED_ROLES, or none is asked for. */
function hasRequiredRole(payload: unknown) {
  if (REQUIRED_ROLES.length === 0) return true
  return rolesOf(payload).some((role) => REQUIRED_ROLES.includes(role))
}

/** The 403 a valid token is refused with when it lacks every role REQUIRED_ROLES names. */
function forbidden() {
  return new HTTPException(403, { res: new Response('Forbidden', { status: 403 }) })
}

/** How long the keys fetched from the issuer are used before they are fetched again. */
const JWKS_CACHE_SECONDS = 10 * 60

/** The least time between two fetches for a \`kid\` the cache lacks: no token hammers the issuer. */
const JWKS_REFETCH_SECONDS = 60

let cache: { uri: string; keys: HonoJsonWebKey[]; fetchedAt: number } | undefined

/** The keys the issuer publishes, fetched and cached. */
async function fetchKeys(uri: string) {
  const response = await fetch(uri)
  if (!response.ok) throw new Error('The issuer answered ' + response.status + ' for its keys')
  const body: unknown = await response.json()
  const keys: unknown =
    typeof body === 'object' && body !== null ? Reflect.get(body, 'keys') : undefined
  if (!Array.isArray(keys)) throw new Error('The issuer answered no keys')
  cache = { uri, keys, fetchedAt: Date.now() }
  return cache.keys
}

/** The keys for a token: the cached ones, fetched again when they are old or lack its \`kid\`. */
async function keysFor(uri: string, token: string | undefined) {
  if (cache === undefined || cache.uri !== uri) return fetchKeys(uri)
  const age = (Date.now() - cache.fetchedAt) / 1000
  if (age > JWKS_CACHE_SECONDS) return fetchKeys(uri)
  const kid = token === undefined ? undefined : decode(token).header.kid
  const known = cache.keys.some((key) => key.kid === kid)
  return known || age < JWKS_REFETCH_SECONDS ? cache.keys : fetchKeys(uri)
}

/** The team domain, \`https://<team>.cloudflareaccess.com\`, as the token's \`iss\` names it. */
function teamDomain(domain: string) {
  const url = new URL(domain)
  if (url.protocol !== 'https:') throw new Error('CF_ACCESS_TEAM_DOMAIN must be an https URL')
  return url.origin
}

/**
 * Lets a request through with the token Cloudflare Access puts in \`Cf-Access-Jwt-Assertion\`,
 * signed with a key the team publishes, issued by \`CF_ACCESS_TEAM_DOMAIN\` for the application
 * \`CF_ACCESS_AUD\` (its Application Audience tag), with an \`exp\`, and answers 401 otherwise. The
 * variables are read from the environment of the runtime (\`process.env\` on Node, the bindings
 * on Workers). Without one of them every request fails with 500: the app never runs unguarded. A
 * handler reads the token's payload (\`email\`, \`sub\`) with \`c.get('jwtPayload')\`.
 */
export const auth = createMiddleware(async (c, next) => {
  const { CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD } = env<{
    CF_ACCESS_TEAM_DOMAIN?: string
    CF_ACCESS_AUD?: string
  }>(c)
  if (!CF_ACCESS_TEAM_DOMAIN || !CF_ACCESS_AUD) {
    throw new Error('CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD must be set')
  }
  const issuer = teamDomain(CF_ACCESS_TEAM_DOMAIN)
  const token = c.req.header(ACCESS_HEADER)
  if (!token) throw unauthorized('no ' + ACCESS_HEADER)
  const payload = await keysFor(issuer + ACCESS_CERTS_PATH, token)
    .then((keys) =>
      verifyWithJwks(token, {
        keys,
        allowedAlgorithms: ['RS256'],
        verification: { iss: issuer, aud: CF_ACCESS_AUD },
      }),
    )
    .catch((error: unknown) => {
      // The keys not fetched is the app's failure (500); anything else is the token's (401).
      if (error instanceof Error && error.constructor === Error) throw error
      throw unauthorized('token verification failure')
    })
  // hono/jwt checks exp only when the token has it: one without it never expires.
  if (numberClaim(payload, 'exp') === undefined) throw unauthorized('token without exp')
  if (!hasRequiredRole(payload)) throw forbidden()
  c.set('jwtPayload', payload)
  await next()
})
`)
      expect(readFileSync(path.join(dir, 'index.ts'), 'utf8'))
        .toBe(`import { OpenAPIHono } from '@hono/zod-openapi'
import {
  getUsersRoute,
  postUsersRoute,
  getUsersIdRoute,
  patchUsersIdRoute,
  deleteUsersIdRoute,
  getPostsRoute,
  postPostsRoute,
  getPostsIdRoute,
  patchPostsIdRoute,
  deletePostsIdRoute,
} from './routes'
import {
  getUsersRouteHandler,
  postUsersRouteHandler,
  getUsersIdRouteHandler,
  patchUsersIdRouteHandler,
  deleteUsersIdRouteHandler,
  getPostsRouteHandler,
  postPostsRouteHandler,
  getPostsIdRouteHandler,
  patchPostsIdRouteHandler,
  deletePostsIdRouteHandler,
} from './handlers'
import { auth } from './auth'

const app = new OpenAPIHono()

app.use('/users/*', auth)
app.use('/posts/*', auth)

export const api = app
  .openapi(getUsersRoute, getUsersRouteHandler)
  .openapi(postUsersRoute, postUsersRouteHandler)
  .openapi(getUsersIdRoute, getUsersIdRouteHandler)
  .openapi(patchUsersIdRoute, patchUsersIdRouteHandler)
  .openapi(deleteUsersIdRoute, deleteUsersIdRouteHandler)
  .openapi(getPostsRoute, getPostsRouteHandler)
  .openapi(postPostsRoute, postPostsRouteHandler)
  .openapi(getPostsIdRoute, getPostsIdRouteHandler)
  .openapi(patchPostsIdRoute, patchPostsIdRouteHandler)
  .openapi(deletePostsIdRoute, deletePostsIdRouteHandler)

export default app
`)
      const document = parse(readFileSync(path.join(dir, 'openapi.yaml'), 'utf8')) as {
        readonly components: { readonly securitySchemes: unknown }
      }
      expect(document.components.securitySchemes).toStrictEqual({
        cloudflareAccess: { type: 'apiKey', in: 'header', name: 'Cf-Access-Jwt-Assertion' },
      })
    })

    it('refuses an auth it does not know', async () => {
      expect(failure(await run(zodOpenapiHono, tmp(), { auth: 'session' }))).toBe(
        'Cause([Fail(GeneratorConfigError: auth for Hekireki-ZodOpenAPIHono must be one of "jwt", "jwks", "cloudflare-access": session)])',
      )
    })

    it('refuses an output that names a file', async () => {
      const dir = tmp()
      expect(failure(await run(zodOpenapiHono, path.join(dir, 'app.ts')))).toBe(
        `Cause([Fail(GeneratorConfigError: output for Hekireki-ZodOpenAPIHono is the directory of the app, not a file: ${path.join(dir, 'app.ts')})])`,
      )
    })

    it('writes no auth without the option', async () => {
      const dir = tmp()
      expect(failure(await run(zodOpenapiHono, dir))).toBe('')
      expect(readdirSync(dir).toSorted()).toStrictEqual([
        'handlers',
        'index.ts',
        'openapi.yaml',
        'routes.ts',
      ])
      expect(readFileSync(path.join(dir, 'index.ts'), 'utf8'))
        .toBe(`import { OpenAPIHono } from '@hono/zod-openapi'
import {
  getUsersRoute,
  postUsersRoute,
  getUsersIdRoute,
  patchUsersIdRoute,
  deleteUsersIdRoute,
  getPostsRoute,
  postPostsRoute,
  getPostsIdRoute,
  patchPostsIdRoute,
  deletePostsIdRoute,
} from './routes'
import {
  getUsersRouteHandler,
  postUsersRouteHandler,
  getUsersIdRouteHandler,
  patchUsersIdRouteHandler,
  deleteUsersIdRouteHandler,
  getPostsRouteHandler,
  postPostsRouteHandler,
  getPostsIdRouteHandler,
  patchPostsIdRouteHandler,
  deletePostsIdRouteHandler,
} from './handlers'

const app = new OpenAPIHono()

export const api = app
  .openapi(getUsersRoute, getUsersRouteHandler)
  .openapi(postUsersRoute, postUsersRouteHandler)
  .openapi(getUsersIdRoute, getUsersIdRouteHandler)
  .openapi(patchUsersIdRoute, patchUsersIdRouteHandler)
  .openapi(deleteUsersIdRoute, deleteUsersIdRouteHandler)
  .openapi(getPostsRoute, getPostsRouteHandler)
  .openapi(postPostsRoute, postPostsRouteHandler)
  .openapi(getPostsIdRoute, getPostsIdRouteHandler)
  .openapi(patchPostsIdRoute, patchPostsIdRouteHandler)
  .openapi(deletePostsIdRoute, deletePostsIdRouteHandler)

export default app
`)
    })
  })

  describe('OpenAPI', () => {
    it('fills info from title and version, and takes the defaults otherwise', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(openapi, dir))).toBe(true)
      expect(readFileSync(path.join(dir, 'openapi.yaml'), 'utf8')).toBe(`openapi: 3.1.0
info:
  title: Generated from schema.prisma
  version: 1.0.0
components:
  schemas:
    User:
      type: object
      properties:
        id:
          type: integer
        name:
          type: string
        role:
          type: string
          enum:
            - USER
            - ADMIN
      required:
        - id
        - name
        - role
      description: |
        A user.
    Post:
      type: object
      properties:
        id:
          type: integer
        title:
          type: string
        authorId:
          type: integer
      required:
        - id
        - title
        - authorId
      description: |
        FK Post_authorId_fkey: (authorId) -> User
`)
      const named = tmp()
      expect(
        Exit.isSuccess(await run(openapi, named, { title: 'Blog API', version: '2.3.0' })),
      ).toBe(true)
      expect(readFileSync(path.join(named, 'openapi.yaml'), 'utf8')).toBe(`openapi: 3.1.0
info:
  title: Blog API
  version: 2.3.0
components:
  schemas:
    User:
      type: object
      properties:
        id:
          type: integer
        name:
          type: string
        role:
          type: string
          enum:
            - USER
            - ADMIN
      required:
        - id
        - name
        - role
      description: |
        A user.
    Post:
      type: object
      properties:
        id:
          type: integer
        title:
          type: string
        authorId:
          type: integer
      required:
        - id
        - title
        - authorId
      description: |
        FK Post_authorId_fkey: (authorId) -> User
`)
    })

    it('writes JSON when the output ends in .json', async () => {
      const dir = tmp()
      const file = path.join(dir, 'openapi.json')
      expect(Exit.isSuccess(await run(openapi, file))).toBe(true)
      const document = JSON.parse(readFileSync(file, 'utf8')) as {
        readonly components: { readonly schemas: Record<string, unknown> }
      }
      expect(Object.keys(document.components.schemas)).toStrictEqual(['User', 'Post'])
    })

    it('writes YAML when the output ends in .yml', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(openapi, path.join(dir, 'api.yml')))).toBe(true)
      expect(readFileSync(path.join(dir, 'api.yml'), 'utf8')).toBe(`openapi: 3.1.0
info:
  title: Generated from schema.prisma
  version: 1.0.0
components:
  schemas:
    User:
      type: object
      properties:
        id:
          type: integer
        name:
          type: string
        role:
          type: string
          enum:
            - USER
            - ADMIN
      required:
        - id
        - name
        - role
      description: |
        A user.
    Post:
      type: object
      properties:
        id:
          type: integer
        title:
          type: string
        authorId:
          type: integer
      required:
        - id
        - title
        - authorId
      description: |
        FK Post_authorId_fkey: (authorId) -> User
`)
    })

    it('refuses an output with an extension it has no format for, and writes nothing', async () => {
      const dir = tmp()
      const exit = await run(openapi, path.join(dir, 'openapi.toml'))
      expect(failure(exit)).toBe(
        `Cause([Fail(GeneratorConfigError: output for Hekireki-OpenAPI must end in .yaml, .yml or .json: ${path.join(dir, 'openapi.toml')})])`,
      )
      expect(readdirSync(dir)).toStrictEqual([])
    })

    it('writes the CRUD paths and the input schemas with paths, and none without', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(openapi, dir, { paths: 'true' }))).toBe(true)
      const document = parse(readFileSync(path.join(dir, 'openapi.yaml'), 'utf8')) as {
        readonly paths: Record<string, unknown>
        readonly components: { readonly schemas: Record<string, unknown> }
      }
      expect(Object.keys(document.paths)).toStrictEqual([
        '/users',
        '/users/{id}',
        '/posts',
        '/posts/{id}',
      ])
      expect(Object.keys(document.components.schemas)).toStrictEqual([
        'User',
        'User_create',
        'User_update',
        'Post',
        'Post_create',
        'Post_update',
      ])
      const plain = tmp()
      expect(Exit.isSuccess(await run(openapi, plain))).toBe(true)
      expect(readFileSync(path.join(plain, 'openapi.yaml'), 'utf8')).toBe(`openapi: 3.1.0
info:
  title: Generated from schema.prisma
  version: 1.0.0
components:
  schemas:
    User:
      type: object
      properties:
        id:
          type: integer
        name:
          type: string
        role:
          type: string
          enum:
            - USER
            - ADMIN
      required:
        - id
        - name
        - role
      description: |
        A user.
    Post:
      type: object
      properties:
        id:
          type: integer
        title:
          type: string
        authorId:
          type: integer
      required:
        - id
        - title
        - authorId
      description: |
        FK Post_authorId_fkey: (authorId) -> User
`)
    })

    it('describes a table with its /// comment and its foreign keys', async () => {
      const dir = tmp()
      expect(Exit.isSuccess(await run(openapi, dir))).toBe(true)
      expect(readFileSync(path.join(dir, 'openapi.yaml'), 'utf8')).toBe(`openapi: 3.1.0
info:
  title: Generated from schema.prisma
  version: 1.0.0
components:
  schemas:
    User:
      type: object
      properties:
        id:
          type: integer
        name:
          type: string
        role:
          type: string
          enum:
            - USER
            - ADMIN
      required:
        - id
        - name
        - role
      description: |
        A user.
    Post:
      type: object
      properties:
        id:
          type: integer
        title:
          type: string
        authorId:
          type: integer
      required:
        - id
        - title
        - authorId
      description: |
        FK Post_authorId_fkey: (authorId) -> User
`)
    })
  })
})
