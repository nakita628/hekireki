import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { activeRecordModelFiles } from './activerecord.js'
import { atlasSchema } from './atlas.js'
import { dbmlContent } from './dbml.js'
import { djangoCode } from './django.js'
import { drizzleSchema } from './drizzle.js'
import { ectoSchemaFiles } from './ecto.js'
import { eloquentModelFiles } from './eloquent.js'
import { generateGormModels } from './gorm.js'
import { kyselySchema } from './kysely.js'
import { seaOrmFiles } from './sea-orm.js'
import { generateSingleFile } from './sqlalchemy.js'

const REPORTS = 'reports   Employee[] @relation("Mgr")'
const MANAGER_ID = 'managerId Int?'
const MANAGER = 'manager   Employee?  @relation("Mgr", fields: [managerId], references: [id])'

/** The datamodel `getDMMF` parsed, or its parse error thrown. */
function parsedDatamodel(result: ReturnType<typeof getDMMF>) {
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

function datamodelOf(fields: readonly string[]) {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {\n  provider = "postgresql"\n}\nmodel Employee {\n  id Int @id @default(autoincrement())\n  ${fields.join('\n  ')}\n}\n`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

// A self one-to-many whose list end is declared before the foreign key: the list's other end is
// `manager`, not the list itself, so there is no implicit join table `_Mgr` to write.
const listFirst = datamodelOf([REPORTS, MANAGER_ID, MANAGER])
const listLast = datamodelOf([MANAGER_ID, MANAGER, REPORTS])

describe('a self one-to-many declared list first', () => {
  it.each([
    ['atlas', (dm: DMMF.Datamodel) => atlasSchema(dm, 'postgresql', {})],
    ['gorm', (dm: DMMF.Datamodel) => generateGormModels(dm.models, dm.enums, dm.indexes)],
    ['kysely', (dm: DMMF.Datamodel) => kyselySchema(dm)],
    ['sea-orm', (dm: DMMF.Datamodel) => seaOrmFiles(dm.models, dm.enums)],
    ['sqlalchemy', (dm: DMMF.Datamodel) => generateSingleFile(dm.models, dm.enums)],
    ['activerecord', (dm: DMMF.Datamodel) => activeRecordModelFiles(dm.models, dm.enums)],
  ])('%s writes what it writes with the list declared last', (_, render) => {
    expect(render(listFirst)).toStrictEqual(render(listLast))
  })

  // drizzle lists a model's relations in declaration order, so the list-first schema is read whole.
  it('drizzle relates the list to the model, not to a join table', () => {
    const code = drizzleSchema(listFirst, 'postgresql', listFirst.indexes)
    expect(code).toBe(`import { foreignKey, integer, pgTable, serial } from 'drizzle-orm/pg-core'
import { defineRelations } from 'drizzle-orm'

export const employee = pgTable('Employee', { id: serial('id').primaryKey(), managerId: integer('managerId') }, (table) => [foreignKey({ name: 'Employee_managerId_fkey', columns: [table.managerId], foreignColumns: [table.id] }).onDelete('set null').onUpdate('cascade')])

export const relations = defineRelations({ employee }, (r) => ({ employee: { reports: r.many.employee({ alias: 'Mgr' }), manager: r.one.employee({ from: r.employee.managerId, to: r.employee.id, alias: 'Mgr' }) } }))`)
  })
})

// A self many-to-many: `_Follow` holds a row's own key in `A` for the field whose name sorts first
// (`aFollowing`) and in `B` for the other, so the two ends read the table in opposite directions.
// `zFollowers` is declared first to keep declaration order from deciding it.
describe('a self many-to-many', () => {
  const follow = datamodelOf([
    'zFollowers Employee[] @relation("Follow")',
    'aFollowing Employee[] @relation("Follow")',
  ])

  it('gorm joins each end on its own column', () => {
    const code = generateGormModels(follow.models, follow.enums, follow.indexes)
    expect(code).toBe(`package model

import "gorm.io/gorm/schema"

var NamingStrategy = schema.NamingStrategy{SingularTable: true, NoLowerCase: true}

type Employee struct {
	ID         int        \`gorm:"column:id;primaryKey;autoIncrement;size:32" json:"id"\`
	ZFollowers []Employee \`gorm:"many2many:_Follow;joinForeignKey:B;joinReferences:A"\`
	AFollowing []Employee \`gorm:"many2many:_Follow;joinForeignKey:A;joinReferences:B"\`
}

func (Employee) TableName() string {
	return "Employee"
}
`)
  })

  it('activerecord joins each end on its own column', () => {
    const [first] = activeRecordModelFiles(follow.models, follow.enums)
    expect(first?.code).toBe(`class Employee < ApplicationRecord
  self.table_name = "Employee"

  has_and_belongs_to_many :z_followers, class_name: "Employee", join_table: "_Follow", foreign_key: "B",
                                        association_foreign_key: "A"
  has_and_belongs_to_many :a_following, class_name: "Employee", join_table: "_Follow", foreign_key: "A",
                                        association_foreign_key: "B"
end
`)
  })

  // Both columns point at Employee, so each end reads the join table `through` its own column.
  it('drizzle names the column each end reads', () => {
    const code = drizzleSchema(follow, 'postgresql', follow.indexes)
    expect(code)
      .toBe(`import { foreignKey, index, integer, pgTable, primaryKey, serial } from 'drizzle-orm/pg-core'
import { defineRelations } from 'drizzle-orm'

export const employee = pgTable('Employee', { id: serial('id').primaryKey() })

export const follow = pgTable('_Follow', { A: integer('A').notNull(), B: integer('B').notNull() }, (table) => [primaryKey({ name: '_Follow_AB_pkey', columns: [table.A, table.B] }), index('_Follow_B_index').on(table.B), foreignKey({ name: '_Follow_A_fkey', columns: [table.A], foreignColumns: [employee.id] }).onDelete('cascade').onUpdate('cascade'), foreignKey({ name: '_Follow_B_fkey', columns: [table.B], foreignColumns: [employee.id] }).onDelete('cascade').onUpdate('cascade')])

export const relations = defineRelations({ employee, follow }, (r) => ({ employee: { zFollowers: r.many.employee({ from: r.employee.id.through(r.follow.B), to: r.employee.id.through(r.follow.A) }), aFollowing: r.many.employee({ from: r.employee.id.through(r.follow.A), to: r.employee.id.through(r.follow.B) }) }, follow: { employee: r.one.employee({ from: r.follow.A, to: r.employee.id, optional: false }), employee_: r.one.employee({ from: r.follow.B, to: r.employee.id, optional: false }) } }))`)
  })

  // `Related<Entity>` could name only one end, and the join table's two keys would both be
  // `employee_id`: the keys take their columns' names, and each end is a `Linked`.
  it('sea-orm links each end through its own column', () => {
    const files = seaOrmFiles(follow.models, follow.enums)
    expect(files.find((f) => f.fileName === 'employee.rs')?.code).toBe(
      'use sea_orm::entity::prelude::*;\nuse serde::{Deserialize, Serialize};\n\n#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]\n#[sea_orm(table_name = "Employee")]\npub struct Model {\n    #[sea_orm(primary_key)]\n    pub id: i32,\n}\n\n#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]\npub enum Relation {}\n\npub struct ZFollowersLink;\n\nimpl Linked for ZFollowersLink {\n    type FromEntity = Entity;\n    type ToEntity = Entity;\n\n    fn link(&self) -> Vec<RelationDef> {\n        vec![\n            super::follow::Relation::B.def().rev(),\n            super::follow::Relation::A.def(),\n        ]\n    }\n}\n\npub struct AFollowingLink;\n\nimpl Linked for AFollowingLink {\n    type FromEntity = Entity;\n    type ToEntity = Entity;\n\n    fn link(&self) -> Vec<RelationDef> {\n        vec![\n            super::follow::Relation::A.def().rev(),\n            super::follow::Relation::B.def(),\n        ]\n    }\n}\n\nimpl ActiveModelBehavior for ActiveModel {}\n',
    )
    expect(files.find((f) => f.fileName === 'follow.rs')?.code).toBe(
      'use sea_orm::entity::prelude::*;\nuse serde::{Deserialize, Serialize};\n\n#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]\n#[sea_orm(table_name = "_Follow")]\npub struct Model {\n    #[sea_orm(primary_key, auto_increment = false, column_name = "A")]\n    pub a: i32,\n    #[sea_orm(primary_key, auto_increment = false, column_name = "B")]\n    pub b: i32,\n}\n\n#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]\npub enum Relation {\n    #[sea_orm(\n        belongs_to = "super::employee::Entity",\n        from = "Column::A",\n        to = "super::employee::Column::Id",\n        fk_name = "_Follow_A_fkey"\n    )]\n    A,\n    #[sea_orm(\n        belongs_to = "super::employee::Entity",\n        from = "Column::B",\n        to = "super::employee::Column::Id",\n        fk_name = "_Follow_B_fkey"\n    )]\n    B,\n}\n\nimpl ActiveModelBehavior for ActiveModel {}\n',
    )
  })
})

// sea-orm names an entity's key column after the field, so the join table refers to `PostId`
// and `Slug`, not to an `Id` neither entity has.
describe('a many-to-many between keys not named id', () => {
  it('sea-orm refers to each key column by its name', () => {
    const result = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          'datasource db {\n  provider = "postgresql"\n}\nmodel Post {\n  postId Int @id\n  tags Tag[]\n}\nmodel Tag {\n  slug String @id\n  posts Post[]\n}\n',
        ],
      ],
    })
    const { models, enums } = parsedDatamodel(result)
    const code = seaOrmFiles(models, enums).find((f) => f.fileName === 'post_to_tag.rs')?.code
    expect(code).toBe(`use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "_PostToTag")]
pub struct Model {
    #[sea_orm(primary_key, auto_increment = false, column_name = "A")]
    pub post_id: i32,
    #[sea_orm(primary_key, auto_increment = false, column_name = "B")]
    pub tag_id: String,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(
        belongs_to = "super::post::Entity",
        from = "Column::PostId",
        to = "super::post::Column::PostId",
        fk_name = "_PostToTag_A_fkey"
    )]
    Post,
    #[sea_orm(
        belongs_to = "super::tag::Entity",
        from = "Column::TagId",
        to = "super::tag::Column::Slug",
        fk_name = "_PostToTag_B_fkey"
    )]
    Tag,
}

impl ActiveModelBehavior for ActiveModel {}
`)
  })
})

// Prisma lets two pairs of models share a relation name. `User.posts` is the end of `Post.user`;
// `Post.team` is "owner" too, but it points at Team, so it is not the key `posts` is joined on.
describe('one relation name between two pairs of models', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model User {
  id    Int    @id
  posts Post[] @relation("owner")
}
model Team {
  id    Int    @id
  posts Post[] @relation("owner")
}
model Post {
  id     Int  @id
  teamId Int
  team   Team @relation("owner", fields: [teamId], references: [id])
  userId Int
  user   User @relation("owner", fields: [userId], references: [id])
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const { models, enums, indexes } = result.datamodel
  const codeOf = (files: readonly { fileName: string; code: string }[], fileName: string) =>
    files.find((f) => f.fileName === fileName)?.code

  it('gorm joins each model on its own key', () => {
    const code = generateGormModels(models, enums, indexes)
    expect(code).toBe(`package model

type User struct {
	ID    int    \`gorm:"column:id;primaryKey;autoIncrement:false;size:32" json:"id"\`
	Posts []Post \`gorm:"foreignKey:UserID;constraint:Post_userId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (User) TableName() string {
	return "User"
}

type Team struct {
	ID    int    \`gorm:"column:id;primaryKey;autoIncrement:false;size:32" json:"id"\`
	Posts []Post \`gorm:"foreignKey:TeamID;constraint:Post_teamId_fkey,OnUpdate:CASCADE,OnDelete:RESTRICT"\`
}

func (Team) TableName() string {
	return "Team"
}

type Post struct {
	ID     int   \`gorm:"column:id;primaryKey;autoIncrement:false;size:32" json:"id"\`
	TeamID int   \`gorm:"column:teamId;size:32;not null" json:"teamId"\`
	UserID int   \`gorm:"column:userId;size:32;not null" json:"userId"\`
	Team   *Team \`gorm:"belongsTo"\`
	User   *User \`gorm:"belongsTo"\`
}

func (Post) TableName() string {
	return "Post"
}
`)
  })

  it('activerecord joins each model on its own key', () => {
    const files = activeRecordModelFiles(models, enums)
    expect(codeOf(files, 'user.rb')).toBe(`class User < ApplicationRecord
  self.table_name = "User"

  has_many :posts, foreign_key: "userId", inverse_of: :user, dependent: :restrict_with_error
end
`)
    expect(codeOf(files, 'team.rb')).toBe(`class Team < ApplicationRecord
  self.table_name = "Team"

  has_many :posts, foreign_key: "teamId", inverse_of: :team, dependent: :restrict_with_error
end
`)
  })

  it('ecto joins each model on its own key', () => {
    const files = ectoSchemaFiles(models, 'App', enums)
    expect(codeOf(files, 'user.ex')).toBe(`defmodule App.User do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          posts: [App.Post.t()]
        }

  schema "User" do
    field(:id, :integer, primary_key: true)
    has_many(:posts, App.Post, foreign_key: :user_id, references: :id)
  end
end`)
    expect(codeOf(files, 'team.ex')).toBe(`defmodule App.Team do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          posts: [App.Post.t()]
        }

  schema "Team" do
    field(:id, :integer, primary_key: true)
    has_many(:posts, App.Post, foreign_key: :team_id, references: :id)
  end
end`)
  })

  it('eloquent joins each model on its own key', () => {
    const files = eloquentModelFiles(models, 'App\\Models', enums)
    expect(codeOf(files, 'User.php')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class User extends Model
{
    protected $table = 'User';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];

    public function posts(): HasMany
    {
        return $this->hasMany(Post::class, 'userId');
    }
}`)
    expect(codeOf(files, 'Team.php')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class Team extends Model
{
    protected $table = 'Team';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];

    public function posts(): HasMany
    {
        return $this->hasMany(Post::class, 'teamId');
    }
}`)
  })
})

// The other end of `User.posts` is `Post.user`, though `Post.team` and `Team.owner` are "owner"
// too: the key a has_many is held back by, and what kind of reference `Post.team` is, come from
// the ends of each relation, not from the first field of the name.
describe('one relation name across three models', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
/// @ecto
model User {
  id    Int    @id
  posts Post[] @relation("owner")
  teams Team[] @relation("owner")
}
model Team {
  id      Int    @id
  ownerId Int?
  owner   User?  @relation("owner", fields: [ownerId], references: [id])
  posts   Post[] @relation("owner")
}
model Post {
  id     Int  @id
  teamId Int
  team   Team @relation("owner", fields: [teamId], references: [id], onDelete: Cascade)
  userId Int
  user   User @relation("owner", fields: [userId], references: [id])
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const datamodel = result.datamodel

  // `Post.user` is required and names no action, so the database refuses to delete a user who
  // has posts; `Post.team` cascades and would refuse nothing.
  it('ecto holds a has_many back by the key of its own relation', () => {
    const user = ectoSchemaFiles(datamodel.models, 'App', datamodel.enums, {
      provider: 'postgresql',
    }).find((f) => f.fileName === 'user.ex')
    expect(user?.code).toBe(`defmodule App.User do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          posts: [App.Post.t()],
          teams: [App.Team.t()]
        }

  schema "User" do
    field(:id, :integer, primary_key: true)
    has_many(:posts, App.Post, foreign_key: :user_id, references: :id)
    has_many(:teams, App.Team, foreign_key: :owner_id, references: :id)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(user, attrs) do
    user
    |> cast(attrs, [:id])
    |> validate_required([:id])
    |> no_assoc_constraint(:posts, name: "Post_userId_fkey")
  end
end`)
  })

  it('dbml makes Post.team many-to-one, as Team.posts is a list', () => {
    expect(dbmlContent(datamodel)).toBe(`Table User {
  id Int [pk]
}

Table Team {
  id Int [pk]
  ownerId Int
}

Table Post {
  id Int [pk]
  teamId Int [not null]
  userId Int [not null]
}

Ref Team_ownerId_fk: Team.ownerId > User.id

Ref Post_teamId_fk: Post.teamId > Team.id [delete: cascade]

Ref Post_userId_fk: Post.userId > User.id`)
  })
})

// `User.posts` is one-to-many: that `Post.tags` and `Tag.posts` are an implicit many-to-many of
// the same name does not make `_owner` a join table of User.
describe('a one-to-many and a many-to-many of one name', () => {
  it('django joins the many-to-many between its own two models', () => {
    const result = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          `datasource db {
  provider = "postgresql"
}
model User {
  id    Int    @id
  posts Post[] @relation("owner")
}
model Post {
  id     Int   @id
  tags   Tag[] @relation("owner")
  userId Int
  user   User  @relation("owner", fields: [userId], references: [id])
}
model Tag {
  id    Int    @id
  posts Post[] @relation("owner")
}
`,
        ],
      ],
    })
    const { models, enums, indexes } = parsedDatamodel(result)
    const code = djangoCode(models, enums, indexes, 'postgresql')
    expect(code).toBe(`from django.db import models


class User(models.Model):
    id = models.IntegerField(primary_key=True)

    class Meta:
        db_table = "User"


class Post(models.Model):
    id = models.IntegerField(primary_key=True)
    tags: "models.ManyToManyField[Tag, Owner]" = models.ManyToManyField("Tag", through="Owner", related_name="posts")
    user = models.ForeignKey("User", on_delete=models.RESTRICT, related_name="posts", db_column="userId", db_index=False)

    class Meta:
        db_table = "Post"


class Tag(models.Model):
    id = models.IntegerField(primary_key=True)

    class Meta:
        db_table = "Tag"


class Owner(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Post", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Tag", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_owner"
        indexes = [
            models.Index(fields=["b"]),
        ]
`)
  })
})
