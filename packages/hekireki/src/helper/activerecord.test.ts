import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  activeRecordClassNames,
  activeRecordLocaleFiles,
  activeRecordModels,
  activeRecordProblems,
} from './activerecord.js'

/** The datamodel `getDMMF` parsed, or its parse error thrown. */
function datamodelOf(result: ReturnType<typeof getDMMF>) {
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

function makeModel(overrides: Partial<DMMF.Model> & { name: string }): DMMF.Model {
  return {
    dbName: null,
    fields: [],
    uniqueFields: [],
    uniqueIndexes: [],
    primaryKey: null,
    isGenerated: false,
    schema: null,
    ...overrides,
  }
}

function makeField(overrides: Partial<DMMF.Field> & { name: string; type: string }): DMMF.Field {
  return {
    kind: 'scalar',
    isList: false,
    isRequired: true,
    isUnique: false,
    isId: false,
    isReadOnly: false,
    isGenerated: false,
    isUpdatedAt: false,
    hasDefaultValue: false,
    ...overrides,
  }
}

describe('activeRecordModels', () => {
  it('generates belongs_to and has_many for a one-to-many relation', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'name', type: 'String' }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostToUser',
        }),
      ],
    })
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'title', type: 'String' }),
        makeField({ name: 'userId', type: 'String', isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'PostToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(activeRecordModels([user], [user, post])).toBe(`class User < ApplicationRecord
  self.table_name = "User"

  attribute :id, default: -> { SecureRandom.uuid }

  validates :name, presence: true

  has_many :posts, foreign_key: "userId", inverse_of: :user, dependent: :restrict_with_error
end`)

    expect(activeRecordModels([post], [user, post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  attribute :id, default: -> { SecureRandom.uuid }

  validates :title, presence: true

  belongs_to :user, foreign_key: "userId", inverse_of: :posts
end`)
  })

  it('generates has_one for a one-to-one relation', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'profile',
          type: 'Profile',
          kind: 'object',
          isRequired: false,
          relationName: 'ProfileToUser',
        }),
      ],
    })
    const profile = makeModel({
      name: 'Profile',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'userId', type: 'String', isUnique: true, isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'ProfileToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(activeRecordModels([user], [user, profile])).toBe(`class User < ApplicationRecord
  self.table_name = "User"

  attribute :id, default: -> { SecureRandom.uuid }

  has_one :profile, foreign_key: "userId", inverse_of: :user, dependent: :restrict_with_error
end`)
  })

  it('marks belongs_to as optional when the relation field is optional', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
      ],
    })
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'userId', type: 'String', isRequired: false, isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          isRequired: false,
          relationName: 'PostToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(activeRecordModels([post], [user, post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  attribute :id, default: -> { SecureRandom.uuid }

  belongs_to :user, foreign_key: "userId", optional: true
end`)
  })

  it('generates enum with string values', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Role',
        values: [
          { name: 'ADMIN', dbName: null },
          { name: 'USER', dbName: null },
        ],
        dbName: null,
      },
    ]
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'role', type: 'Role', kind: 'enum' }),
      ],
    })

    expect(activeRecordModels([user], [user], enums)).toBe(`class User < ApplicationRecord
  self.table_name = "User"

  attribute :id, default: -> { SecureRandom.uuid }

  enum :role, { admin: "ADMIN", user: "USER" }, validate: true
end`)
  })

  it('generates composite primary key with self.primary_key array', () => {
    const like = makeModel({
      name: 'Like',
      primaryKey: { name: null, fields: ['userId', 'postId'] },
      fields: [
        makeField({ name: 'userId', type: 'String', isReadOnly: true }),
        makeField({ name: 'postId', type: 'String', isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'LikeToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'likes',
          type: 'Like',
          kind: 'object',
          isList: true,
          relationName: 'LikeToUser',
        }),
      ],
    })

    expect(activeRecordModels([like], [like, user])).toBe(`class Like < ApplicationRecord
  self.table_name = "Like"
  self.primary_key = %w[userId postId]

  belongs_to :user, foreign_key: "userId", inverse_of: :likes
end`)
  })

  it('sets self.primary_key when the primary key column is not id', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'userId',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'name', type: 'String' }),
      ],
    })

    expect(activeRecordModels([user])).toBe(`class User < ApplicationRecord
  self.table_name = "User"
  self.primary_key = "userId"

  attribute :userId, default: -> { SecureRandom.uuid }

  validates :name, presence: true
end`)
  })

  it('generates has_and_belongs_to_many for an implicit many-to-many relation', () => {
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'tags',
          type: 'Tag',
          kind: 'object',
          isList: true,
          relationName: 'PostToTag',
        }),
      ],
    })
    const tag = makeModel({
      name: 'Tag',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostToTag',
        }),
      ],
    })

    expect(activeRecordModels([post], [post, tag])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  attribute :id, default: -> { SecureRandom.uuid }

  has_and_belongs_to_many :tags, join_table: "_PostToTag", foreign_key: "A", association_foreign_key: "B"
end`)

    expect(activeRecordModels([tag], [post, tag])).toBe(`class Tag < ApplicationRecord
  self.table_name = "Tag"

  attribute :id, default: -> { SecureRandom.uuid }

  has_and_belongs_to_many :posts, join_table: "_PostToTag", foreign_key: "B", association_foreign_key: "A"
end`)
  })

  it('uses the relation name for the join table of a named implicit many-to-many relation', () => {
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'tags',
          type: 'Tag',
          kind: 'object',
          isList: true,
          relationName: 'PostTags',
        }),
      ],
    })
    const tag = makeModel({
      name: 'Tag',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostTags',
        }),
      ],
    })

    expect(activeRecordModels([post], [post, tag])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  attribute :id, default: -> { SecureRandom.uuid }

  has_and_belongs_to_many :tags, join_table: "_PostTags", foreign_key: "A", association_foreign_key: "B"
end`)
  })

  it('uses @map and @@map database names for table, foreign key, and primary key options', () => {
    const user = makeModel({
      name: 'User',
      dbName: 'users',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostToUser',
        }),
      ],
    })
    const post = makeModel({
      name: 'Post',
      dbName: 'posts',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'userId', type: 'String', dbName: 'user_id', isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'PostToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(activeRecordModels([user], [user, post])).toBe(`class User < ApplicationRecord
  attribute :id, default: -> { SecureRandom.uuid }

  has_many :posts, dependent: :restrict_with_error
end`)

    expect(activeRecordModels([post], [user, post])).toBe(`class Post < ApplicationRecord
  attribute :id, default: -> { SecureRandom.uuid }

  belongs_to :user, inverse_of: :posts
end`)
  })

  it('adds primary_key option when belongs_to references a non-id column', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'email', type: 'String', isUnique: true }),
      ],
    })
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'userEmail', type: 'String', isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'PostToUser',
          relationFromFields: ['userEmail'],
          relationToFields: ['email'],
        }),
      ],
    })

    expect(activeRecordModels([post], [user, post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  attribute :id, default: -> { SecureRandom.uuid }

  belongs_to :user, foreign_key: "userEmail", primary_key: "email"
end`)
  })

  it('writes the documentation above the class', () => {
    const user = makeModel({
      name: 'User',
      documentation: 'Application user account.',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
      ],
    })

    expect(activeRecordModels([user])).toBe(`# Application user account.
class User < ApplicationRecord
  self.table_name = "User"

  attribute :id, default: -> { SecureRandom.uuid }
end`)
  })

  it('writes the conventional pair with no options, but the plural inverse Rails does not infer', () => {
    const user = makeModel({
      name: 'User',
      dbName: 'users',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'profile',
          type: 'Profile',
          kind: 'object',
          isRequired: false,
          relationName: 'ProfileToUser',
        }),
        makeField({
          name: 'todos',
          type: 'Todo',
          kind: 'object',
          isList: true,
          relationName: 'TodoToUser',
        }),
      ],
    })
    const profile = makeModel({
      name: 'Profile',
      dbName: 'profiles',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'userId',
          type: 'Int',
          dbName: 'user_id',
          isUnique: true,
          isReadOnly: true,
        }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'ProfileToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })
    const todo = makeModel({
      name: 'Todo',
      dbName: 'todos',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'userId', type: 'Int', dbName: 'user_id', isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'TodoToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })
    const all = [user, profile, todo]

    expect(activeRecordModels([user], all)).toBe(`class User < ApplicationRecord
  has_one :profile, dependent: :restrict_with_error
  has_many :todos, dependent: :restrict_with_error
end`)
    expect(activeRecordModels([profile], all)).toBe(`class Profile < ApplicationRecord
  validates :user_id, uniqueness: true

  belongs_to :user
end`)
    expect(activeRecordModels([todo], all)).toBe(`class Todo < ApplicationRecord
  belongs_to :user, inverse_of: :todos
end`)
  })

  it('keeps inverse_of when the belongs_to is named otherwise than its class', () => {
    const user = makeModel({
      name: 'User',
      dbName: 'users',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostToUser',
        }),
      ],
    })
    const post = makeModel({
      name: 'Post',
      dbName: 'posts',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'authorId',
          type: 'Int',
          dbName: 'author_id',
          isReadOnly: true,
        }),
        makeField({
          name: 'author',
          type: 'User',
          kind: 'object',
          relationName: 'PostToUser',
          relationFromFields: ['authorId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(activeRecordModels([post], [user, post])).toBe(`class Post < ApplicationRecord
  belongs_to :author, class_name: "User", inverse_of: :posts
end`)
    expect(activeRecordModels([user], [user, post])).toBe(`class User < ApplicationRecord
  has_many :posts, foreign_key: "author_id", inverse_of: :author, dependent: :restrict_with_error
end`)
  })

  it('generates two belongs_to for a self-referencing relation', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'followers',
          type: 'Follow',
          kind: 'object',
          isList: true,
          relationName: 'Follower',
        }),
        makeField({
          name: 'following',
          type: 'Follow',
          kind: 'object',
          isList: true,
          relationName: 'Following',
        }),
      ],
    })
    const follow = makeModel({
      name: 'Follow',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'followerId', type: 'String', isReadOnly: true }),
        makeField({ name: 'followingId', type: 'String', isReadOnly: true }),
        makeField({
          name: 'follower',
          type: 'User',
          kind: 'object',
          relationName: 'Following',
          relationFromFields: ['followerId'],
          relationToFields: ['id'],
        }),
        makeField({
          name: 'following',
          type: 'User',
          kind: 'object',
          relationName: 'Follower',
          relationFromFields: ['followingId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(activeRecordModels([follow], [user, follow])).toBe(`class Follow < ApplicationRecord
  self.table_name = "Follow"

  attribute :id, default: -> { SecureRandom.uuid }

  belongs_to :follower, class_name: "User", foreign_key: "followerId", inverse_of: :following
  belongs_to :following, class_name: "User", foreign_key: "followingId", inverse_of: :followers
end`)

    expect(activeRecordModels([user], [user, follow])).toBe(`class User < ApplicationRecord
  self.table_name = "User"

  attribute :id, default: -> { SecureRandom.uuid }

  has_many :followers, class_name: "Follow", foreign_key: "followingId", inverse_of: :following,
                       dependent: :restrict_with_error
  has_many :following, class_name: "Follow", foreign_key: "followerId", inverse_of: :follower,
                       dependent: :restrict_with_error
end`)
  })

  it('uses @map database names for enum symbol and enum values', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Role',
        values: [
          { name: 'ADMIN', dbName: 'admin' },
          { name: 'USER', dbName: 'user' },
        ],
        dbName: null,
      },
    ]
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'role', type: 'Role', kind: 'enum', dbName: 'user_role' }),
      ],
    })

    expect(activeRecordModels([user], [user], enums)).toBe(`class User < ApplicationRecord
  self.table_name = "User"

  attribute :id, default: -> { SecureRandom.uuid }

  enum :user_role, { admin: "admin", user: "user" }, validate: true
end`)
  })

  it('combines primary_key and optional options on belongs_to', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'email', type: 'String', isUnique: true }),
      ],
    })
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'userEmail', type: 'String', isRequired: false, isReadOnly: true }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          isRequired: false,
          relationName: 'PostToUser',
          relationFromFields: ['userEmail'],
          relationToFields: ['email'],
        }),
      ],
    })

    expect(activeRecordModels([post], [user, post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  attribute :id, default: -> { SecureRandom.uuid }

  belongs_to :user, foreign_key: "userEmail", primary_key: "email", optional: true
end`)
  })

  it('sets self.primary_key from an @map-ped id column', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          dbName: 'user_id',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'name', type: 'String' }),
      ],
    })

    expect(activeRecordModels([user])).toBe(`class User < ApplicationRecord
  self.table_name = "User"
  self.primary_key = "user_id"

  attribute :user_id, default: -> { SecureRandom.uuid }

  validates :name, presence: true
end`)
  })

  it('converts camelCase association names to snake_case symbols', () => {
    const agent = makeModel({
      name: 'Agent',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'missionAssignments',
          type: 'MissionAssignment',
          kind: 'object',
          isList: true,
          relationName: 'AgentToMissionAssignment',
        }),
      ],
    })
    const assignment = makeModel({
      name: 'MissionAssignment',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'agentId', type: 'String', isReadOnly: true }),
        makeField({
          name: 'agent',
          type: 'Agent',
          kind: 'object',
          relationName: 'AgentToMissionAssignment',
          relationFromFields: ['agentId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(activeRecordModels([agent], [agent, assignment])).toBe(`class Agent < ApplicationRecord
  self.table_name = "Agent"

  attribute :id, default: -> { SecureRandom.uuid }

  has_many :mission_assignments, foreign_key: "agentId", inverse_of: :agent, dependent: :restrict_with_error
end`)
  })

  it('names the inverse of each side of a self-referencing tree', () => {
    const category = makeModel({
      name: 'Category',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'parentId', type: 'Int', isRequired: false, isReadOnly: true }),
        makeField({
          name: 'parent',
          type: 'Category',
          kind: 'object',
          isRequired: false,
          relationName: 'tree',
          relationFromFields: ['parentId'],
          relationToFields: ['id'],
        }),
        makeField({
          name: 'children',
          type: 'Category',
          kind: 'object',
          isList: true,
          relationName: 'tree',
        }),
      ],
    })

    expect(activeRecordModels([category])).toBe(`class Category < ApplicationRecord
  self.table_name = "Category"

  belongs_to :parent, class_name: "Category", foreign_key: "parentId", optional: true, inverse_of: :children
  has_many :children, class_name: "Category", foreign_key: "parentId", inverse_of: :parent, dependent: :nullify
end`)
  })
})

describe('timestamps', () => {
  it('aliases created_at and updated_at to Prisma-named columns', () => {
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
      ],
    })

    expect(activeRecordModels([post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  alias_attribute :created_at, :createdAt
  alias_attribute :updated_at, :updatedAt
end`)
  })

  it('aliases updated_at to an @updatedAt column of any name', () => {
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'touchedAt', type: 'DateTime', isUpdatedAt: true, dbName: 'touched_at' }),
      ],
    })

    expect(activeRecordModels([post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  alias_attribute :updated_at, :touched_at
end`)
  })

  it('adds every other @updatedAt column to the ones Active Record bumps', () => {
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
        makeField({ name: 'changedAt', type: 'DateTime', isUpdatedAt: true, dbName: 'changed_at' }),
        makeField({ name: 'seenAt', type: 'DateTime', isUpdatedAt: true, isRequired: false }),
      ],
    })

    expect(activeRecordModels([post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  alias_attribute :updated_at, :updatedAt
  def self.timestamp_attributes_for_update
    super + %w[changed_at seenAt]
  end
  private_class_method :timestamp_attributes_for_update
end`)
  })

  it('needs no alias when the columns already carry the Rails names', () => {
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          dbName: 'created_at',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', dbName: 'updated_at', isUpdatedAt: true }),
      ],
    })

    expect(activeRecordModels([post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"
end`)
  })

  it('lists the aliases after the attribute defaults', () => {
    const post = makeModel({
      name: 'Post',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
      ],
    })

    expect(activeRecordModels([post])).toBe(`class Post < ApplicationRecord
  self.table_name = "Post"

  attribute :id, default: -> { SecureRandom.uuid }
  alias_attribute :updated_at, :updatedAt
end`)
  })
})

describe('uuid v7 primary key', () => {
  it('generates a SecureRandom.uuid_v7 attribute default', () => {
    const event = makeModel({
      name: 'Event',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [7] },
        }),
        makeField({ name: 'name', type: 'String' }),
      ],
    })

    expect(activeRecordModels([event])).toBe(`class Event < ApplicationRecord
  self.table_name = "Event"

  attribute :id, default: -> { SecureRandom.uuid_v7 }

  validates :name, presence: true
end`)
  })
})

describe('ulid primary key', () => {
  it('generates a ULID.generate attribute default', () => {
    const ticket = makeModel({
      name: 'Ticket',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'ulid', args: [] },
        }),
        makeField({ name: 'label', type: 'String' }),
      ],
    })

    expect(activeRecordModels([ticket])).toBe(`class Ticket < ApplicationRecord
  self.table_name = "Ticket"

  attribute :id, default: -> { ULID.generate }

  validates :label, presence: true
end`)
  })
})

describe('cuid and nanoid primary keys', () => {
  it('generates each id with its gem', () => {
    const fields = (name: string, args: (string | number)[]) => [
      makeField({
        name: 'id',
        type: 'String',
        isId: true,
        hasDefaultValue: true,
        default: { name, args },
      }),
    ]
    const models = [
      makeModel({ name: 'Legacy', fields: fields('cuid', []) }),
      makeModel({ name: 'Badge', fields: fields('cuid', [2]) }),
      makeModel({ name: 'Coupon', fields: fields('nanoid', [10]) }),
      makeModel({ name: 'Voucher', fields: fields('nanoid', []) }),
    ]

    expect(activeRecordModels(models)).toBe(`class Legacy < ApplicationRecord
  self.table_name = "Legacy"

  attribute :id, default: -> { Cuid.generate }
end

class Badge < ApplicationRecord
  self.table_name = "Badge"

  attribute :id, default: -> { Cuid2.call }
end

class Coupon < ApplicationRecord
  self.table_name = "Coupon"

  attribute :id, default: -> { Nanoid.generate(size: 10) }
end

class Voucher < ApplicationRecord
  self.table_name = "Voucher"

  attribute :id, default: -> { Nanoid.generate }
end`)
  })
})

describe('single-table inheritance guard', () => {
  it('disables the inheritance column when a scalar column is named type', () => {
    const keyword = makeModel({
      name: 'Keyword',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'type', type: 'String' }),
      ],
    })

    expect(activeRecordModels([keyword])).toBe(`class Keyword < ApplicationRecord
  self.table_name = "Keyword"
  self.inheritance_column = nil

  attribute :id, default: -> { SecureRandom.uuid }

  validates :type, presence: true
end`)
  })
})

describe('literal defaults', () => {
  it('writes each scalar default as a Ruby value', () => {
    const torture = makeModel({
      name: 'Torture',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'flag', type: 'Boolean', hasDefaultValue: true, default: false }),
        makeField({ name: 'negInt', type: 'Int', hasDefaultValue: true, default: -42 }),
        makeField({ name: 'ratio', type: 'Float', hasDefaultValue: true, default: -2.5 }),
        makeField({
          name: 'big',
          type: 'BigInt',
          hasDefaultValue: true,
          default: '9007199254740993',
        }),
        makeField({
          name: 'precise',
          type: 'Decimal',
          hasDefaultValue: true,
          default: '12345.6789',
        }),
        makeField({
          name: 'quoted',
          type: 'String',
          hasDefaultValue: true,
          default: 'it\'s a "quote", a \\ backslash and #{not} interpolated',
        }),
        makeField({
          name: 'born',
          type: 'DateTime',
          hasDefaultValue: true,
          default: '2020-02-29T23:59:59.999+00:00',
        }),
        makeField({
          name: 'doc',
          type: 'Json',
          hasDefaultValue: true,
          default: '{"a":1,"b":[true,null,"x"]}',
        }),
        makeField({ name: 'raw', type: 'Bytes', hasDefaultValue: true, default: 'AQID' }),
        makeField({
          name: 'stamp',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({
          name: 'code',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'dbgenerated', args: ['md5(random()::text)'] },
        }),
      ],
    })

    expect(activeRecordModels([torture])).toBe(`class Torture < ApplicationRecord
  self.table_name = "Torture"

  attribute :flag, default: false
  attribute :negInt, default: -42
  attribute :ratio, default: -2.5
  attribute :big, default: 9_007_199_254_740_993
  attribute :precise, default: BigDecimal("12345.6789")
  attribute :quoted, default: "it's a \\"quote\\", a \\\\ backslash and \\#{not} interpolated"
  attribute :born, default: Time.iso8601("2020-02-29T23:59:59.999+00:00")
  attribute :doc, default: -> { JSON.parse("{\\"a\\":1,\\"b\\":[true,null,\\"x\\"]}") }
end`)
  })

  it('hands a list default out of a lambda, an empty one when the schema has none', () => {
    const inventory = makeModel({
      name: 'Inventory',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'tags',
          type: 'String',
          isList: true,
          hasDefaultValue: true,
          default: [],
        }),
        makeField({
          name: 'codes',
          type: 'Int',
          isList: true,
          hasDefaultValue: true,
          default: [1, 2, 3],
        }),
        makeField({
          name: 'labels',
          type: 'String',
          isList: true,
          hasDefaultValue: true,
          default: ['a', 'b'],
        }),
        makeField({ name: 'weights', type: 'Float', isList: true }),
        makeField({ name: 'audiences', type: 'Visibility', kind: 'enum', isList: true }),
      ],
    })

    expect(activeRecordModels([inventory])).toBe(`class Inventory < ApplicationRecord
  self.table_name = "Inventory"

  attribute :tags, default: -> { [] }
  attribute :codes, default: -> { [ 1, 2, 3 ] }
  attribute :labels, default: -> { %w[a b] }
  attribute :weights, default: -> { [] }
  attribute :audiences, default: -> { [] }
end`)
  })

  it('names the enum default by its key, and prefixes a key Ruby already defines', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Visibility',
        values: [
          { name: 'PUBLIC', dbName: 'public' },
          { name: 'LINK_ONLY', dbName: 'link_only' },
        ],
        dbName: null,
      },
    ]
    const board = makeModel({
      name: 'Board',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'visibility',
          type: 'Visibility',
          kind: 'enum',
          hasDefaultValue: true,
          default: 'LINK_ONLY',
        }),
        makeField({
          name: 'fallback',
          type: 'Visibility',
          kind: 'enum',
          isRequired: false,
          hasDefaultValue: true,
          default: 'PUBLIC',
        }),
      ],
    })

    expect(activeRecordModels([board], [board], enums)).toBe(`class Board < ApplicationRecord
  self.table_name = "Board"

  enum :visibility, { public: "public", link_only: "link_only" }, default: :link_only, prefix: true, validate: true
  enum :fallback, { public: "public", link_only: "link_only" }, default: :public, prefix: true,
                                                                validate: { allow_nil: true }
end`)
  })

  it('prefixes a key ActiveRecord::Relation already defines', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'ChartType',
        values: [
          { name: 'linear', dbName: null },
          { name: 'bar', dbName: null },
          { name: 'map', dbName: null },
        ],
        dbName: null,
      },
    ]
    const report = makeModel({
      name: 'Report',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'chartType', type: 'ChartType', kind: 'enum' }),
      ],
    })

    expect(activeRecordModels([report], [report], enums)).toBe(`class Report < ApplicationRecord
  self.table_name = "Report"

  enum :chartType, { linear: "linear", bar: "bar", map: "map" }, prefix: true, validate: true
end`)
  })

  // #157: `type_condition` is Active Record's own (single-table inheritance).
  it('puts the keys behind the suffix where the prefix makes a name Active Record defines', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'WorkflowStepType',
        values: [
          { name: 'TRIGGER', dbName: null },
          { name: 'CONDITION', dbName: null },
          { name: 'EXIT', dbName: null },
        ],
        dbName: null,
      },
    ]
    const step = makeModel({
      name: 'WorkflowStep',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'type', type: 'WorkflowStepType', kind: 'enum' }),
      ],
    })

    expect(activeRecordModels([step], [step], enums)).toBe(`class WorkflowStep < ApplicationRecord
  self.table_name = "WorkflowStep"
  self.inheritance_column = nil

  enum :type, { trigger: "TRIGGER", condition: "CONDITION", exit: "EXIT" }, suffix: true, validate: true
end`)
  })

  it('leaves out the scopes and predicates where every affix makes a name that is taken', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Kind',
        values: [
          { name: 'NEW', dbName: null },
          { name: 'CONDITION', dbName: null },
        ],
        dbName: null,
      },
      {
        name: 'Other',
        values: [{ name: 'NEW_TYPE', dbName: null }],
        dbName: null,
      },
    ]
    const step = makeModel({
      name: 'Step',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'other', type: 'Other', kind: 'enum' }),
        makeField({ name: 'type', type: 'Kind', kind: 'enum' }),
      ],
    })

    expect(activeRecordModels([step], [step], enums)).toBe(`class Step < ApplicationRecord
  self.table_name = "Step"
  self.inheritance_column = nil

  enum :other, { new_type: "NEW_TYPE" }, validate: true
  enum :type, { new: "NEW", condition: "CONDITION" }, scopes: false, instance_methods: false, validate: true
end`)
  })

  // #156: Rails defines `values` for the enum, and ActiveRecord::Relation already has it.
  it('validates the stored values instead of an enum whose plural Active Record defines', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'ExerciseAttributeValueEnum',
        values: [
          { name: 'BODYWEIGHT', dbName: null },
          { name: 'STRENGTH', dbName: null },
        ],
        dbName: null,
      },
    ]
    const attribute = makeModel({
      name: 'ExerciseAttributeValue',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'value',
          type: 'ExerciseAttributeValueEnum',
          kind: 'enum',
          hasDefaultValue: true,
          default: 'STRENGTH',
        }),
        makeField({
          name: 'other',
          type: 'ExerciseAttributeValueEnum',
          kind: 'enum',
          isRequired: false,
          dbName: 'values',
        }),
      ],
    })

    expect(activeRecordModels([attribute], [attribute], enums))
      .toBe(`class ExerciseAttributeValue < ApplicationRecord
  self.table_name = "ExerciseAttributeValue"

  attribute :value, default: "STRENGTH"
  validates :value, inclusion: { in: %w[BODYWEIGHT STRENGTH] }
  validates :values, inclusion: { in: %w[BODYWEIGHT STRENGTH], allow_nil: true }
end`)
  })
})

describe('validations', () => {
  it('validates presence, length and uniqueness from the column definitions', () => {
    const profile = makeModel({
      name: 'Profile',
      uniqueFields: [['nickname', 'accountId']],
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'accountId', type: 'String', isUnique: true, isReadOnly: true }),
        makeField({
          name: 'account',
          type: 'Account',
          kind: 'object',
          relationName: 'AccountToProfile',
          relationFromFields: ['accountId'],
          relationToFields: ['id'],
        }),
        makeField({ name: 'email', type: 'String', isUnique: true }),
        makeField({
          name: 'nickname',
          type: 'String',
          nativeType: ['VarChar', ['64']],
          hasDefaultValue: true,
          default: 'anonymous',
        }),
        makeField({ name: 'bio', type: 'String', isRequired: false, nativeType: ['Text', []] }),
        makeField({ name: 'handle', type: 'String', isRequired: false, isUnique: true }),
        makeField({ name: 'code', type: 'String', nativeType: ['Char', ['3']] }),
        makeField({ name: 'age', type: 'Int', isRequired: false }),
        makeField({ name: 'score', type: 'Float' }),
        makeField({ name: 'verified', type: 'Boolean' }),
        makeField({ name: 'meta', type: 'Json' }),
        makeField({ name: 'avatar', type: 'Bytes' }),
        makeField({ name: 'pinned', type: 'Boolean', hasDefaultValue: true, default: false }),
        makeField({ name: 'tags', type: 'String', isList: true }),
        makeField({ name: 'createdAt', type: 'DateTime' }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
      ],
    })

    expect(activeRecordModels([profile])).toBe(`class Profile < ApplicationRecord
  self.table_name = "Profile"

  attribute :nickname, default: "anonymous"
  attribute :pinned, default: false
  attribute :tags, default: -> { [] }
  alias_attribute :created_at, :createdAt
  alias_attribute :updated_at, :updatedAt

  validates :accountId, uniqueness: true
  validates :email, presence: true, uniqueness: true
  validates :nickname, length: { maximum: 64 }, uniqueness: { scope: :accountId }
  validates :handle, uniqueness: { allow_nil: true }
  validates :code, presence: true, length: { maximum: 3 }
  validates :score, presence: true
  validates :verified, inclusion: { in: [ true, false ] }
  validates :meta, exclusion: { in: [ nil ] }
  validates :avatar, exclusion: { in: [ nil ] }

  belongs_to :account, foreign_key: "accountId"
end`)
  })

  it('scopes a wider @@unique on the remaining columns and skips composite key parts', () => {
    const stock = makeModel({
      name: 'Stock',
      primaryKey: { name: null, fields: ['x', 'y'] },
      uniqueFields: [['country', 'code', 'shelf']],
      fields: [
        makeField({ name: 'x', type: 'Int' }),
        makeField({ name: 'y', type: 'Int' }),
        makeField({ name: 'country', type: 'String', dbName: 'country_code' }),
        makeField({ name: 'code', type: 'String' }),
        makeField({ name: 'shelf', type: 'String', dbName: 'shelf_no' }),
      ],
    })

    expect(activeRecordModels([stock])).toBe(`class Stock < ApplicationRecord
  self.table_name = "Stock"
  self.primary_key = %w[x y]

  validates :country_code, presence: true, uniqueness: { scope: %i[code shelf_no] }
  validates :code, presence: true
  validates :shelf_no, presence: true
end`)
  })

  it('validates a @@unique pair on its own column, scoped by the foreign key', () => {
    const comment = makeModel({
      name: 'Comment',
      dbName: 'comments',
      uniqueFields: [
        ['postId', 'slot'],
        ['postId', 'userId'],
      ],
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'slot', type: 'Int' }),
        makeField({ name: 'postId', type: 'Int', dbName: 'post_id' }),
        makeField({
          name: 'post',
          type: 'Post',
          kind: 'object',
          relationName: 'CommentToPost',
          relationFromFields: ['postId'],
          relationToFields: ['id'],
        }),
        makeField({ name: 'userId', type: 'Int', dbName: 'user_id' }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'CommentToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
      ],
    })
    expect(activeRecordModels([comment])).toBe(`class Comment < ApplicationRecord
  validates :slot, presence: true, uniqueness: { scope: :post_id }
  validates :post_id, uniqueness: { scope: :user_id }

  belongs_to :post
  belongs_to :user
end`)
  })

  it('gives each unique set its own column, and a column its own line for a second set', () => {
    const member = makeModel({
      name: 'Member',
      dbName: 'members',
      uniqueFields: [
        ['tenantId', 'email'],
        ['tenantId', 'handle'],
        ['email', 'handle'],
      ],
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'tenantId', type: 'Int', dbName: 'tenant_id' }),
        makeField({ name: 'email', type: 'String' }),
        makeField({ name: 'handle', type: 'String', isRequired: false }),
      ],
    })
    // tenantId is no foreign key here, so the first set is its own; the
    // second passes over tenantId, which the first took, for handle; the
    // third takes email, still free.
    expect(activeRecordModels([member])).toBe(`class Member < ApplicationRecord
  validates :tenant_id, presence: true, uniqueness: { scope: :email }
  validates :email, presence: true, uniqueness: { scope: :handle, conditions: -> { where.not(handle: nil) } }
  validates :handle, uniqueness: { scope: :tenant_id, allow_nil: true }
end`)
    // Two sets with one column that is not a foreign key: both are that
    // column's, the second on a line of its own, and an @ar.uniqueness on the
    // column replaces both.
    const code = (doc: Pick<DMMF.Field, 'documentation'> = {}) =>
      makeModel({
        name: 'Code',
        dbName: 'codes',
        uniqueFields: [
          ['code', 'postId'],
          ['code', 'userId'],
        ],
        fields: [
          makeField({ name: 'id', type: 'Int', isId: true }),
          makeField({ name: 'code', type: 'String', ...doc }),
          makeField({ name: 'postId', type: 'Int', dbName: 'post_id' }),
          makeField({
            name: 'post',
            type: 'Post',
            kind: 'object',
            relationName: 'CodeToPost',
            relationFromFields: ['postId'],
            relationToFields: ['id'],
          }),
          makeField({ name: 'userId', type: 'Int', dbName: 'user_id' }),
          makeField({
            name: 'user',
            type: 'User',
            kind: 'object',
            relationName: 'CodeToUser',
            relationFromFields: ['userId'],
            relationToFields: ['id'],
          }),
        ],
      })
    expect(activeRecordModels([code()])).toBe(`class Code < ApplicationRecord
  validates :code, presence: true, uniqueness: { scope: :post_id }
  validates :code, uniqueness: { scope: :user_id }

  belongs_to :post
  belongs_to :user
end`)
    // The own uniqueness stands in for the set on the column's line; the other set is another constraint.
    expect(
      activeRecordModels([
        code({ documentation: '@ar.uniqueness(scope: :post_id, case_sensitive: false)' }),
      ]),
    ).toBe(`class Code < ApplicationRecord
  validates :code, presence: true, uniqueness: { scope: :post_id, case_sensitive: false }
  validates :code, uniqueness: { scope: :user_id }

  belongs_to :post
  belongs_to :user
end`)
  })

  it('keeps rows with an empty nullable scope column out of the check, as the index does', () => {
    const category = makeModel({
      name: 'Category',
      dbName: 'categories',
      uniqueFields: [['parentId', 'name']],
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'name', type: 'String' }),
        makeField({ name: 'parentId', type: 'Int', isRequired: false, dbName: 'parent_id' }),
        makeField({
          name: 'parent',
          type: 'Category',
          kind: 'object',
          isRequired: false,
          relationName: 'Tree',
          relationFromFields: ['parentId'],
          relationToFields: ['id'],
        }),
        makeField({
          name: 'children',
          type: 'Category',
          kind: 'object',
          isList: true,
          isRequired: false,
          relationName: 'Tree',
        }),
      ],
    })
    expect(activeRecordModels([category])).toBe(`class Category < ApplicationRecord
  validates :name, presence: true, uniqueness: { scope: :parent_id, conditions: -> { where.not(parent_id: nil) } }

  belongs_to :parent, class_name: "Category", optional: true, inverse_of: :children
  has_many :children, class_name: "Category", foreign_key: "parent_id", inverse_of: :parent, dependent: :nullify
end`)
  })

  it('leaves an enum or list member of a @@unique set to the scope', () => {
    const enums: DMMF.DatamodelEnum[] = [
      { name: 'Role', values: [{ name: 'ADMIN', dbName: null }], dbName: null },
    ]
    const membership = makeModel({
      name: 'Membership',
      dbName: 'memberships',
      uniqueFields: [['userId', 'role']],
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'userId', type: 'Int', dbName: 'user_id' }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'MembershipToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
        }),
        makeField({ name: 'role', type: 'Role', kind: 'enum' }),
      ],
    })
    expect(activeRecordModels([membership], [membership], enums))
      .toBe(`class Membership < ApplicationRecord
  enum :role, { admin: "ADMIN" }, validate: true

  validates :user_id, uniqueness: { scope: :role }

  belongs_to :user
end`)
  })
})

describe('a whole model from its constraints', () => {
  it('writes the Todo of the README', () => {
    const todo = makeModel({
      name: 'Todo',
      dbName: 'todos',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'title', type: 'String', nativeType: ['VarChar', ['255']] }),
        makeField({ name: 'completed', type: 'Boolean', hasDefaultValue: true, default: false }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          dbName: 'created_at',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', dbName: 'updated_at', isUpdatedAt: true }),
      ],
    })

    expect(activeRecordModels([todo])).toBe(`class Todo < ApplicationRecord
  attribute :completed, default: false

  validates :title, presence: true, length: { maximum: 255 }
end`)
  })
})

describe('dependent', () => {
  it('follows the foreign key action of each relation', () => {
    const parent = makeModel({
      name: 'Parent',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'cascades',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'cascade',
        }),
        makeField({
          name: 'nulls',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'setnull',
        }),
        makeField({
          name: 'noacts',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'noaction',
        }),
        makeField({
          name: 'defaults',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'setdefault',
        }),
        makeField({
          name: 'unspecified',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'implicit',
        }),
        makeField({
          name: 'optionals',
          type: 'Child',
          kind: 'object',
          isList: true,
          relationName: 'optional',
        }),
      ],
    })
    const relation = (name: string, relationName: string, extra: Partial<DMMF.Field> = {}) =>
      makeField({
        name,
        type: 'Parent',
        kind: 'object',
        relationName,
        relationFromFields: [`${name}Id`],
        relationToFields: ['id'],
        ...extra,
      })
    const child = makeModel({
      name: 'Child',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'cascadeId', type: 'Int', isReadOnly: true }),
        relation('cascade', 'cascade', { relationOnDelete: 'Cascade' }),
        makeField({ name: 'setNullId', type: 'Int', isRequired: false, isReadOnly: true }),
        relation('setNull', 'setnull', { isRequired: false, relationOnDelete: 'SetNull' }),
        makeField({ name: 'noActionId', type: 'Int', isReadOnly: true }),
        relation('noAction', 'noaction', { relationOnDelete: 'NoAction' }),
        makeField({ name: 'setDefaultId', type: 'Int', isReadOnly: true }),
        relation('setDefault', 'setdefault', { relationOnDelete: 'SetDefault' }),
        makeField({ name: 'implicitId', type: 'Int', isReadOnly: true }),
        relation('implicit', 'implicit'),
        makeField({ name: 'optionalId', type: 'Int', isRequired: false, isReadOnly: true }),
        relation('optional', 'optional', { isRequired: false }),
      ],
    })

    expect(activeRecordModels([parent], [parent, child])).toBe(`class Parent < ApplicationRecord
  self.table_name = "Parent"

  has_many :cascades, class_name: "Child", foreign_key: "cascadeId", inverse_of: :cascade, dependent: :destroy
  has_many :nulls, class_name: "Child", foreign_key: "setNullId", inverse_of: :set_null, dependent: :nullify
  has_many :noacts, class_name: "Child", foreign_key: "noActionId", inverse_of: :no_action,
                    dependent: :restrict_with_error
  has_many :defaults, class_name: "Child", foreign_key: "setDefaultId", inverse_of: :set_default
  has_many :unspecified, class_name: "Child", foreign_key: "implicitId", inverse_of: :implicit,
                         dependent: :restrict_with_error
  has_many :optionals, class_name: "Child", foreign_key: "optionalId", inverse_of: :optional, dependent: :nullify
end`)
  })
})

describe('implicit order', () => {
  it('orders a random primary key by the created timestamp', () => {
    const fields = (def: DMMF.FieldDefault) => [
      makeField({ name: 'id', type: 'String', isId: true, hasDefaultValue: true, default: def }),
      makeField({
        name: 'createdAt',
        type: 'DateTime',
        dbName: 'created_at',
        hasDefaultValue: true,
        default: { name: 'now', args: [] },
      }),
    ]
    const v4 = makeModel({ name: 'V4', fields: fields({ name: 'uuid', args: [4] }) })
    const v7 = makeModel({ name: 'V7', fields: fields({ name: 'uuid', args: [7] }) })
    const bare = makeModel({
      name: 'Bare',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'cuid', args: [] },
        }),
      ],
    })

    expect(activeRecordModels([v4])).toBe(`class V4 < ApplicationRecord
  self.table_name = "V4"
  self.implicit_order_column = "created_at"

  attribute :id, default: -> { SecureRandom.uuid }
end`)
    expect(activeRecordModels([v7])).toBe(`class V7 < ApplicationRecord
  self.table_name = "V7"

  attribute :id, default: -> { SecureRandom.uuid_v7 }
end`)
    expect(activeRecordModels([bare])).toBe(`class Bare < ApplicationRecord
  self.table_name = "Bare"

  attribute :id, default: -> { Cuid.generate }
end`)
  })
})

describe('line length', () => {
  it('moves the keywords down when the first one would not fit', () => {
    const enums: DMMF.DatamodelEnum[] = [
      {
        name: 'Status',
        values: [
          { name: 'ACTIVE', dbName: null },
          { name: 'INACTIVE', dbName: null },
          { name: 'PENDING_REVIEW', dbName: null },
        ],
        dbName: null,
      },
    ]
    const profile = makeModel({
      name: 'Profile',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'mood', type: 'Status', kind: 'enum', isRequired: false }),
        makeField({
          name: 'visibility',
          type: 'Status',
          kind: 'enum',
          hasDefaultValue: true,
          default: 'PENDING_REVIEW',
        }),
      ],
    })

    expect(activeRecordModels([profile], [profile], enums)).toBe(`class Profile < ApplicationRecord
  self.table_name = "Profile"

  enum :mood, { active: "ACTIVE", inactive: "INACTIVE", pending_review: "PENDING_REVIEW" },
       validate: { allow_nil: true }
  enum :visibility, { active: "ACTIVE", inactive: "INACTIVE", pending_review: "PENDING_REVIEW" },
       default: :pending_review, prefix: true, validate: true
end`)
  })
})

describe('@ar. annotations', () => {
  it('turns each validator call into an option of the field, replacing what the schema implied', () => {
    const enums: DMMF.DatamodelEnum[] = [
      { name: 'Role', values: [{ name: 'ADMIN', dbName: null }], dbName: null },
    ]
    const todo = makeModel({
      name: 'Todo',
      documentation: 'A thing to do.\n@ar.validates :title, :note, presence: true, on: :create',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'title',
          type: 'String',
          nativeType: ['VarChar', ['255']],
          documentation:
            '@ar.presence(message: "Title is required")\n@ar.length(maximum: 255, message: "Title must be 255 characters or less")',
        }),
        makeField({
          name: 'email',
          type: 'String',
          isUnique: true,
          documentation: '@ar.format(with: URI::MailTo::EMAIL_REGEXP)',
        }),
        makeField({
          name: 'note',
          type: 'String',
          isRequired: false,
          documentation: '@ar.presence',
        }),
        makeField({
          name: 'age',
          type: 'Int',
          isRequired: false,
          documentation: 'In years.\n@ar.numericality(only_integer: true, greater_than: 0)',
        }),
        makeField({
          name: 'role',
          type: 'Role',
          kind: 'enum',
          documentation: '@ar.inclusion(in: %w[ADMIN])',
        }),
      ],
    })

    expect(activeRecordModels([todo], [todo], enums)).toBe(`# A thing to do.
#
# age:: In years.
class Todo < ApplicationRecord
  self.table_name = "Todo"

  enum :role, { admin: "ADMIN" }, validate: true

  validates :title, presence: { message: "Title is required" },
                    length: { maximum: 255, message: "Title must be 255 characters or less" }
  validates :email, presence: true, uniqueness: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :note, presence: true
  validates :age, numericality: { only_integer: true, greater_than: 0 }
  validates :role, inclusion: { in: %w[ADMIN] }

  validates :title, :note, presence: true, on: :create
end`)
  })

  it('writes the model lines after the associations, so a has_many :through finds its through', () => {
    const post = makeModel({
      name: 'Post',
      dbName: 'posts',
      documentation: '@ar.has_many :tags, through: :post_tags',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'title', type: 'String' }),
        makeField({
          name: 'postTags',
          type: 'PostTag',
          kind: 'object',
          isList: true,
          isRequired: false,
          relationName: 'PostToPostTag',
        }),
      ],
    })
    const postTag = makeModel({
      name: 'PostTag',
      dbName: 'post_tags',
      primaryKey: { name: null, fields: ['postId', 'tagId'] },
      fields: [
        makeField({ name: 'postId', type: 'Int', dbName: 'post_id' }),
        makeField({
          name: 'post',
          type: 'Post',
          kind: 'object',
          relationName: 'PostToPostTag',
          relationFromFields: ['postId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
        makeField({ name: 'tagId', type: 'Int', dbName: 'tag_id' }),
      ],
    })
    expect(activeRecordModels([post], [post, postTag])).toBe(`class Post < ApplicationRecord
  validates :title, presence: true

  has_many :post_tags, dependent: :destroy

  has_many :tags, through: :post_tags
end`)
  })

  it('leaves the digest of has_secure_password to it, which reports a blank password once', () => {
    const user = (line: string, digest: string) =>
      makeModel({
        name: 'User',
        dbName: 'users',
        documentation: `@ar.${line}`,
        fields: [
          makeField({ name: 'id', type: 'Int', isId: true }),
          makeField({
            name: 'emailAddress',
            type: 'String',
            isUnique: true,
            dbName: 'email_address',
          }),
          makeField({ name: 'digest', type: 'String', dbName: digest }),
        ],
      })
    expect(activeRecordModels([user('has_secure_password', 'password_digest')]))
      .toBe(`class User < ApplicationRecord
  validates :email_address, presence: true, uniqueness: true

  has_secure_password
end`)
    // A named password validates through its own name; the default one keeps its presence.
    expect(activeRecordModels([user('has_secure_password :recovery', 'recovery_digest')]))
      .toBe(`class User < ApplicationRecord
  validates :email_address, presence: true, uniqueness: true

  has_secure_password :recovery
end`)
    expect(
      activeRecordModels([
        user('has_secure_password :recovery, validations: false', 'password_digest'),
      ]),
    ).toBe(`class User < ApplicationRecord
  validates :email_address, presence: true, uniqueness: true
  validates :password_digest, presence: true

  has_secure_password :recovery, validations: false
end`)
    // validations: false adds no error on the password: the column keeps its own.
    expect(activeRecordModels([user('has_secure_password validations: false', 'password_digest')]))
      .toBe(`class User < ApplicationRecord
  validates :email_address, presence: true, uniqueness: true
  validates :password_digest, presence: true

  has_secure_password validations: false
end`)
  })

  it('drops the validator the schema implied when its call says false', () => {
    const model = makeModel({
      name: 'Todo',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'title', type: 'String', documentation: '@ar.presence(false)' }),
        makeField({ name: 'done', type: 'Boolean', documentation: '@ar.presence(false)' }),
        makeField({ name: 'meta', type: 'Json', documentation: '@ar.presence(false)' }),
        makeField({
          name: 'slug',
          type: 'String',
          isUnique: true,
          nativeType: ['VarChar', ['40']],
          documentation: '@ar.uniqueness(false)\n@ar.length(false)',
        }),
      ],
    })
    expect(activeRecordProblems([model])).toStrictEqual([])
    expect(activeRecordModels([model])).toBe(`class Todo < ApplicationRecord
  self.table_name = "Todo"

  validates :slug, presence: true
end`)
  })
})

describe('translated messages', () => {
  const todo = makeModel({
    name: 'Todo',
    documentation: 'A thing to do.\n@ar.name(ja: "やること", en: "Todo")',
    fields: [
      makeField({ name: 'id', type: 'Int', isId: true }),
      makeField({
        name: 'title',
        type: 'String',
        documentation: [
          '@ar.name(ja: "タイトル", en: "Title")',
          '@ar.presence(message: { ja: "を入力してください", en: "is required" })',
          '',
          '@ar.length(maximum: 255, too_long: { ja: "%{count}文字以内で入力してください", en: "must be %{count} characters or less" })',
        ].join('\n'),
      }),
      makeField({
        name: 'note',
        type: 'String',
        isRequired: false,
        documentation: '@ar.length(message: { ja: "の長さが不正です" }, in: 1..10)',
      }),
    ],
  })

  it('keeps only the Ruby options in the model', () => {
    expect(activeRecordModels([todo])).toBe(`# A thing to do.
class Todo < ApplicationRecord
  self.table_name = "Todo"

  validates :title, presence: true, length: { maximum: 255 }
  validates :note, length: { in: 1..10 }
end`)
  })

  it('writes models/<model>/<locale>.yml, one per language, under the keys Rails reads', () => {
    expect(activeRecordLocaleFiles([todo])).toStrictEqual([
      {
        fileName: 'models/todo/en.yml',
        code: `en:
  activerecord:
    models:
      todo: "Todo"
    attributes:
      todo:
        title: "Title"
    errors:
      models:
        todo:
          attributes:
            title:
              blank: "is required"
              too_long: "must be %{count} characters or less"
`,
      },
      {
        fileName: 'models/todo/ja.yml',
        code: `ja:
  activerecord:
    models:
      todo: "やること"
    attributes:
      todo:
        title: "タイトル"
    errors:
      models:
        todo:
          attributes:
            title:
              blank: "を入力してください"
              too_long: "%{count}文字以内で入力してください"
            note:
              too_long: "の長さが不正です"
              too_short: "の長さが不正です"
              wrong_length: "の長さが不正です"
`,
      },
    ])
  })

  // `hash` is validated through its alias, and Rails looks the alias up.
  it('keys a column reached through an alias by the alias', () => {
    const file = makeModel({
      name: 'Upload',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'hash',
          type: 'String',
          documentation:
            '@ar.name(ja: "ハッシュ")\n@ar.presence(message: { ja: "を入力してください" })',
        }),
      ],
    })
    expect(activeRecordLocaleFiles([file])).toStrictEqual([
      {
        fileName: 'models/upload/ja.yml',
        code: `ja:
  activerecord:
    attributes:
      upload:
        hash_value: "ハッシュ"
    errors:
      models:
        upload:
          attributes:
            hash_value:
              blank: "を入力してください"
`,
      },
    ])
  })

  it('writes nothing when no call carries a translation', () => {
    const bare = makeModel({
      name: 'Bare',
      fields: [makeField({ name: 'id', type: 'Int', isId: true, documentation: '@ar.presence' })],
    })
    expect(activeRecordLocaleFiles([bare])).toStrictEqual([])
  })

  // The guide's layout keeps each model's names and messages in its own
  // directory: a second model never joins the first's file, a locale only one
  // of them names is only that one's file, and a model with nothing
  // translated has no directory at all.
  it('writes a relation field name under the association, which the belongs_to error names', () => {
    const session = makeModel({
      name: 'Session',
      dbName: 'sessions',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'userId',
          type: 'Int',
          dbName: 'user_id',
          documentation: '@ar.name(ja: "ユーザーID", en: "User ID")',
        }),
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'SessionToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
          documentation: '@ar.name(ja: "ユーザー", en: "User")',
        }),
        makeField({
          name: 'refreshedBy',
          type: 'User',
          kind: 'object',
          isRequired: false,
          relationName: 'RefreshedSessions',
          relationFromFields: ['refreshedById'],
          relationToFields: ['id'],
          documentation: '@ar.name(ja: "更新者")',
        }),
        makeField({ name: 'refreshedById', type: 'Int', isRequired: false }),
      ],
    })
    expect(activeRecordProblems([session])).toStrictEqual([])
    expect(activeRecordLocaleFiles([session]).find((f) => f.fileName.endsWith('ja.yml'))?.code)
      .toBe(`ja:
  activerecord:
    attributes:
      session:
        user_id: "ユーザーID"
        user: "ユーザー"
        refreshed_by: "更新者"
`)
    // The association is validated by its belongs_to, or by a line on the model.
    const presence = makeModel({
      name: 'Session',
      fields: [
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'SessionToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
          documentation:
            '@ar.name(ja: "ユーザー")\n@ar.presence(message: { ja: "を選んでください" })',
        }),
      ],
    })
    expect(activeRecordProblems([presence])).toStrictEqual([
      'field Session.user: the @ar. call "presence(message: { ja: "を選んでください" })" is on a relation field, which takes only @ar.name; validate the association with an @ar. line on the model',
    ])
    // A call arCalls refused already is one problem, not two.
    const open = makeModel({
      name: 'Session',
      fields: [
        makeField({
          name: 'user',
          type: 'User',
          kind: 'object',
          relationName: 'SessionToUser',
          relationFromFields: ['userId'],
          relationToFields: ['id'],
          documentation: '@ar.presence(message: "x"',
        }),
      ],
    })
    expect(activeRecordProblems([open])).toStrictEqual([
      'field Session.user: the @ar. call "presence(message: "x"" does not close its parentheses on its line; an @ar. call is one /// line',
    ])
  })

  it('gives each model its own directory with only the locales it names', () => {
    const tag = makeModel({
      name: 'Tag',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'label', type: 'String', documentation: '@ar.name(ja: "ラベル")' }),
      ],
    })
    const bare = makeModel({
      name: 'Bare',
      fields: [makeField({ name: 'id', type: 'Int', isId: true, documentation: '@ar.presence' })],
    })
    const files = activeRecordLocaleFiles([todo, bare, tag])
    expect(files.map((f) => f.fileName)).toStrictEqual([
      'models/todo/en.yml',
      'models/todo/ja.yml',
      'models/tag/ja.yml',
    ])
    expect(files[2]?.code).toBe(`ja:
  activerecord:
    attributes:
      tag:
        label: "ラベル"
`)
    expect(files[1]?.code).toBe(`ja:
  activerecord:
    models:
      todo: "やること"
    attributes:
      todo:
        title: "タイトル"
    errors:
      models:
        todo:
          attributes:
            title:
              blank: "を入力してください"
              too_long: "%{count}文字以内で入力してください"
            note:
              too_long: "の長さが不正です"
              too_short: "の長さが不正です"
              wrong_length: "の長さが不正です"
`)
  })
})

describe('@ar. problems', () => {
  const todo = (documentation: string) =>
    makeModel({
      name: 'Todo',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'title', type: 'String', documentation }),
      ],
    })

  it('accepts the description above the calls, blanks and other annotations between them', () => {
    const model = todo(
      [
        'やることの内容。必須で、140 文字以内。',
        '@ar.name(ja: "タイトル", en: "Title")',
        '@ar.presence(message: { ja: "を入力してください", en: "can\'t be blank" })',
        '',
        '@z.min(1)',
        '@ar.length(maximum: 140,too_long: { ja: "は%{count}文字以内で入力してください", en: "is too long (maximum is %{count} characters)" })',
      ].join('\n'),
    )
    expect(activeRecordProblems([model])).toStrictEqual([])
    expect(activeRecordModels([model])).toBe(`# title:: やることの内容。必須で、140 文字以内。
class Todo < ApplicationRecord
  self.table_name = "Todo"

  validates :title, presence: true, length: { maximum: 140 }
end`)
  })

  it('refuses a description written after a call', () => {
    expect(activeRecordProblems([todo('@ar.presence\nThe title.')])).toStrictEqual([
      'field Todo.title: the line "The title." comes after an @ar. call; write the description above them',
    ])
  })

  it('refuses a call that does not close on its line and one that is not a call', () => {
    expect(activeRecordProblems([todo('@ar.length(maximum: 140,')])).toStrictEqual([
      'field Todo.title: the @ar. call "length(maximum: 140," does not close its parentheses on its line; an @ar. call is one /// line',
    ])
    expect(activeRecordProblems([todo('@ar.presence: true')])).toStrictEqual([
      'field Todo.title: the @ar. call "presence: true" is not name or name(arguments)',
    ])
  })

  it('refuses a call written over several /// lines', () => {
    const model = todo(
      [
        '@ar.length(',
        '  maximum: 140,',
        '  too_long: { ja: "は%{count}文字以内で入力してください" }',
        ')',
      ].join('\n'),
    )
    expect(activeRecordProblems([model])).toStrictEqual([
      'field Todo.title: the @ar. call "length(" does not close its parentheses on its line; an @ar. call is one /// line',
      'field Todo.title: the line "maximum: 140," comes after an @ar. call; write the description above them',
      'field Todo.title: the line "too_long: { ja: "は%{count}文字以内で入力してください" }" comes after an @ar. call; write the description above them',
      'field Todo.title: the line ")" comes after an @ar. call; write the description above them',
    ])
  })

  it('writes a model line as it is, a lambda and all, and refuses one that ends in a comma', () => {
    const line = 'normalizes :title, with: ->(title) { title.strip }'
    const model = makeModel({
      name: 'Todo',
      documentation: `@ar.${line}`,
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'title', type: 'String' }),
      ],
    })
    expect(activeRecordProblems([model])).toStrictEqual([])
    expect(activeRecordModels([model])).toBe(`class Todo < ApplicationRecord
  self.table_name = "Todo"

  validates :title, presence: true

  normalizes :title, with: ->(title) { title.strip }
end`)
    const open = makeModel({
      name: 'Todo',
      documentation: '@ar.validates :title,\npresence: true',
      fields: [makeField({ name: 'id', type: 'Int', isId: true })],
    })
    expect(activeRecordProblems([open])).toStrictEqual([
      'model Todo: the @ar. line "validates :title," ends in a comma as if it went on; an @ar. call is one /// line',
      'model Todo: the line "presence: true" comes after an @ar. call; write the description above them',
    ])
    const notRuby = makeModel({
      name: 'Todo',
      documentation: '@ar.: title',
      fields: [makeField({ name: 'id', type: 'Int', isId: true })],
    })
    expect(activeRecordProblems([notRuby])).toStrictEqual([
      'model Todo: the @ar. line ": title" is not a Ruby call, name, name(arguments) or name arguments',
    ])
  })

  it('holds a field to name or name(arguments): a model line does not belong on it', () => {
    expect(activeRecordProblems([todo('@ar.validates :title, presence: true')])).toStrictEqual([
      'field Todo.title: the @ar. call "validates :title, presence: true" is not name or name(arguments)',
    ])
  })

  it('names the model for a problem on its own comment', () => {
    const model = makeModel({
      name: 'Todo',
      documentation: '@ar.validates :title, presence: true\nA thing to do.',
      fields: [makeField({ name: 'id', type: 'Int', isId: true })],
    })
    expect(activeRecordProblems([model])).toStrictEqual([
      'model Todo: the line "A thing to do." comes after an @ar. call; write the description above them',
    ])
  })

  it('keeps a model name call out of the class body', () => {
    const model = makeModel({
      name: 'Todo',
      documentation: 'A thing to do.\n@ar.name(ja: "やること", en: "Todo")',
      fields: [makeField({ name: 'id', type: 'Int', isId: true })],
    })
    expect(activeRecordProblems([model])).toStrictEqual([])
    expect(activeRecordModels([model])).toBe(`# A thing to do.
class Todo < ApplicationRecord
  self.table_name = "Todo"
end`)
    expect(activeRecordLocaleFiles([model])[0]?.code).toBe(`en:
  activerecord:
    models:
      todo: "Todo"
`)
  })
})

describe('message keys', () => {
  it('writes a numericality or comparison message under each key its options can raise', () => {
    const order = makeModel({
      name: 'Order',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'quantity',
          type: 'Int',
          documentation:
            '@ar.numericality(only_integer: true, greater_than: 0, message: { ja: "は1以上の整数で入力してください" })',
        }),
        makeField({
          name: 'shipsAt',
          type: 'DateTime',
          documentation:
            '@ar.comparison(greater_than_or_equal_to: :created_at, message: { ja: "は注文日以降にしてください" })',
        }),
        makeField({
          name: 'terms',
          type: 'Boolean',
          documentation: '@ar.acceptance(message: { ja: "に同意してください" })',
        }),
      ],
    })
    expect(activeRecordModels([order])).toBe(`class Order < ApplicationRecord
  self.table_name = "Order"

  validates :quantity, presence: true, numericality: { only_integer: true, greater_than: 0 }
  validates :shipsAt, presence: true, comparison: { greater_than_or_equal_to: :created_at }
  validates :terms, inclusion: { in: [ true, false ] }, acceptance: true
end`)
    expect(activeRecordLocaleFiles([order])[0]?.code).toBe(`ja:
  activerecord:
    errors:
      models:
        order:
          attributes:
            quantity:
              not_a_number: "は1以上の整数で入力してください"
              not_an_integer: "は1以上の整数で入力してください"
              greater_than: "は1以上の整数で入力してください"
            shipsAt:
              greater_than_or_equal_to: "は注文日以降にしてください"
            terms:
              accepted: "に同意してください"
`)
  })
})

describe('plural forms', () => {
  it('writes one/other under a message that interpolates count, and under a model name', () => {
    const todo = makeModel({
      name: 'Todo',
      documentation: '@ar.name(en: { one: "Todo", other: "Todos" }, ja: "やること")',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'title',
          type: 'String',
          documentation:
            '@ar.length(maximum: 140, too_long: { en: { one: "is too long (maximum is 1 character)", other: "is too long (maximum is %{count} characters)" }, ja: "は%{count}文字以内で入力してください" })',
        }),
      ],
    })

    expect(activeRecordModels([todo])).toBe(`class Todo < ApplicationRecord
  self.table_name = "Todo"

  validates :title, presence: true, length: { maximum: 140 }
end`)
    expect(activeRecordLocaleFiles([todo])).toStrictEqual([
      {
        fileName: 'models/todo/en.yml',
        code: `en:
  activerecord:
    models:
      todo:
        one: "Todo"
        other: "Todos"
    errors:
      models:
        todo:
          attributes:
            title:
              too_long:
                one: "is too long (maximum is 1 character)"
                other: "is too long (maximum is %{count} characters)"
`,
      },
      {
        fileName: 'models/todo/ja.yml',
        code: `ja:
  activerecord:
    models:
      todo: "やること"
    errors:
      models:
        todo:
          attributes:
            title:
              too_long: "は%{count}文字以内で入力してください"
`,
      },
    ])
  })

  it('leaves a hash that is not plural forms to Ruby', () => {
    const todo = makeModel({
      name: 'Todo',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'title', type: 'String', documentation: '@ar.length(in: { min: 1 })' }),
      ],
    })
    expect(activeRecordModels([todo])).toBe(`class Todo < ApplicationRecord
  self.table_name = "Todo"

  validates :title, presence: true, length: { in: { min: 1 } }
end`)
    expect(activeRecordLocaleFiles([todo])).toStrictEqual([])
  })
})

describe('DateTime columns', () => {
  const moment = (fields: DMMF.Field[]) =>
    makeModel({
      name: 'Moment',
      fields: [makeField({ name: 'id', type: 'Int', isId: true }), ...fields],
    })

  it('sends milliseconds to a column of fewer than three digits of a second', () => {
    const model = moment([
      makeField({ name: 'ts0', type: 'DateTime', nativeType: ['Timestamp', ['0']] }),
      makeField({
        name: 'tz1',
        type: 'DateTime',
        isRequired: false,
        nativeType: ['Timestamptz', ['1']],
      }),
      makeField({ name: 'time0', type: 'DateTime', nativeType: ['Time', ['0']] }),
      makeField({ name: 'ts3', type: 'DateTime', nativeType: ['Timestamp', ['3']] }),
      makeField({ name: 'ts', type: 'DateTime', nativeType: ['Timestamp', []] }),
      makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []] }),
    ])

    expect(activeRecordModels([model], [model], [], 'postgresql'))
      .toBe(`class Moment < ApplicationRecord
  self.table_name = "Moment"

  attribute :ts0, :datetime, precision: 3
  attribute :tz1, :datetime, precision: 3
  attribute :time0, :time, precision: 3

  validates :ts0, presence: true
  validates :time0, presence: true
  validates :ts3, presence: true
  validates :ts, presence: true
  validates :day, presence: true
end`)
  })

  it("reads MySQL's DateTime, Timestamp and Time without a precision as whole seconds", () => {
    const model = moment([
      makeField({ name: 'dt', type: 'DateTime', nativeType: ['DateTime', []] }),
      makeField({
        name: 'ts',
        type: 'DateTime',
        nativeType: ['Timestamp', []],
        hasDefaultValue: true,
        default: { name: 'now', args: [] },
      }),
      makeField({ name: 'time', type: 'DateTime', nativeType: ['Time', []] }),
      makeField({ name: 'dt3', type: 'DateTime', nativeType: ['DateTime', ['3']] }),
    ])

    expect(activeRecordModels([model], [model], [], 'mysql')).toBe(`class Moment < ApplicationRecord
  self.table_name = "Moment"

  attribute :dt, :datetime, precision: 3
  attribute :ts, :datetime, precision: 3
  attribute :time, :time, precision: 3

  validates :dt, presence: true
  validates :time, presence: true
  validates :dt3, presence: true
end`)
  })

  it("declares SQL Server's DateTime and SmallDateTime with PrismaDateTime, and fills now()", () => {
    const model = moment([
      makeField({ name: 'legacy', type: 'DateTime', nativeType: ['DateTime', []] }),
      makeField({ name: 'dt2', type: 'DateTime', nativeType: ['DateTime2', []] }),
      makeField({ name: 'off', type: 'DateTime', nativeType: ['DateTimeOffset', []] }),
      makeField({ name: 'time', type: 'DateTime', nativeType: ['Time', []] }),
      makeField({ name: 'small', type: 'DateTime', nativeType: ['SmallDateTime', []] }),
      makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []] }),
      makeField({
        name: 'createdAt',
        type: 'DateTime',
        hasDefaultValue: true,
        default: { name: 'now', args: [] },
      }),
    ])

    expect(activeRecordModels([model], [model], [], 'sqlserver'))
      .toBe(`class Moment < ApplicationRecord
  self.table_name = "Moment"

  attribute :legacy, PrismaDateTime.new
  attribute :small, PrismaDateTime.new("smalldatetime")
  attribute :createdAt, default: -> { Time.current }
  alias_attribute :created_at, :createdAt

  validates :legacy, presence: true
  validates :dt2, presence: true
  validates :off, presence: true
  validates :time, presence: true
  validates :small, presence: true
  validates :day, presence: true
end`)
  })

  it('reads a Timetz column as a time of day, not a String', () => {
    const model = moment([
      makeField({ name: 'at', type: 'DateTime', nativeType: ['Timetz', ['3']] }),
      makeField({ name: 'at0', type: 'DateTime', nativeType: ['Timetz', ['0']] }),
    ])

    expect(activeRecordModels([model], [model], [], 'postgresql'))
      .toBe(`class Moment < ApplicationRecord
  self.table_name = "Moment"

  attribute :at, :time
  attribute :at0, :time, precision: 3

  validates :at, presence: true
  validates :at0, presence: true
end`)
  })

  it('writes the text Prisma writes on SQLite, and fills now() as Prisma Client does', () => {
    const model = moment([
      makeField({ name: 'at', type: 'DateTime', isUnique: true }),
      makeField({
        name: 'createdAt',
        type: 'DateTime',
        hasDefaultValue: true,
        default: { name: 'now', args: [] },
      }),
      makeField({
        name: 'since',
        type: 'DateTime',
        hasDefaultValue: true,
        default: '2024-01-15T10:30:00.000Z',
      }),
      makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true, isRequired: false }),
    ])

    expect(activeRecordModels([model], [model], [], 'sqlite'))
      .toBe(`class Moment < ApplicationRecord
  self.table_name = "Moment"

  attribute :at, PrismaDateTime.new
  attribute :createdAt, PrismaDateTime.new, default: -> { Time.current }
  attribute :since, PrismaDateTime.new, default: Time.iso8601("2024-01-15T10:30:00.000Z")
  attribute :updatedAt, PrismaDateTime.new
  alias_attribute :created_at, :createdAt
  alias_attribute :updated_at, :updatedAt

  validates :at, presence: true, uniqueness: true
end`)
  })

  it('leaves now() to the database elsewhere, and a DateTime[] list as it is', () => {
    const model = moment([
      makeField({
        name: 'createdAt',
        type: 'DateTime',
        hasDefaultValue: true,
        default: { name: 'now', args: [] },
      }),
      makeField({ name: 'list', type: 'DateTime', isList: true, isRequired: false }),
    ])

    expect(activeRecordModels([model], [model], [], 'postgresql'))
      .toBe(`class Moment < ApplicationRecord
  self.table_name = "Moment"

  attribute :list, default: -> { [] }
  alias_attribute :created_at, :createdAt
end`)
  })
})

describe('names Rails would refuse or misread', () => {
  // has_many :attributes raises ArgumentError: Active Record defines
  // `attributes` on every record. The association takes the name Rails gives
  // one of its class, and the other side names it as its inverse.
  it('renames an association named after a method Active Record defines', () => {
    const contact = makeModel({
      name: 'Contact',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'attributes',
          type: 'ContactAttribute',
          kind: 'object',
          isList: true,
          relationName: 'ContactToContactAttribute',
        }),
      ],
    })
    const contactAttribute = makeModel({
      name: 'ContactAttribute',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'contactId', type: 'String' }),
        makeField({
          name: 'contact',
          type: 'Contact',
          kind: 'object',
          relationName: 'ContactToContactAttribute',
          relationFromFields: ['contactId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ],
    })
    const models = [contact, contactAttribute]
    expect(activeRecordModels(models, models)).toBe(`class Contact < ApplicationRecord
  self.table_name = "Contact"

  has_many :contact_attributes, foreign_key: "contactId", inverse_of: :contact, dependent: :destroy
end

class ContactAttribute < ApplicationRecord
  self.table_name = "ContactAttribute"

  belongs_to :contact, foreign_key: "contactId", inverse_of: :contact_attributes
end`)
  })

  // `invalid?` and `hash` are Active Record's, so the columns raise DangerousAttributeError as the
  // model first defines its attribute methods. Those methods are left to Active Record, and an
  // alias reaches each column; the alias of a column that has one of its name already is numbered,
  // and an enum key of an alias's name goes behind its prefix.
  it('reaches a column named after a method Active Record defines through an alias', () => {
    const credential = makeModel({
      name: 'Credential',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'invalid',
          type: 'Boolean',
          isRequired: false,
          hasDefaultValue: true,
          default: false,
        }),
        makeField({ name: 'hash', type: 'String', isUnique: true }),
        makeField({ name: 'hash_value', type: 'String', isRequired: false }),
        makeField({
          name: 'class',
          type: 'Kind',
          kind: 'enum',
          hasDefaultValue: true,
          default: 'PERSONAL',
        }),
        makeField({ name: 'logger', type: 'String', isRequired: false }),
        makeField({ name: 'errors', type: 'bytea', kind: 'unsupported', isRequired: false }),
        makeField({ name: 'status', type: 'Status', kind: 'enum' }),
      ],
    })
    const status: DMMF.DatamodelEnum = {
      name: 'Status',
      values: [
        { name: 'INVALID_VALUE', dbName: null },
        { name: 'OK', dbName: null },
      ],
      dbName: null,
    }
    const kind: DMMF.DatamodelEnum = {
      name: 'Kind',
      values: [
        { name: 'PERSONAL', dbName: null },
        { name: 'TEAM', dbName: null },
      ],
      dbName: null,
    }
    expect(activeRecordModels([credential], [credential], [kind, status]))
      .toBe(`class Credential < ApplicationRecord
  self.table_name = "Credential"

  def self.instance_method_already_implemented?(method_name)
    dangerous_attribute_method?(method_name) || super
  end
  private_class_method :instance_method_already_implemented?

  def read_attribute_for_serialization(name)
    if has_attribute?(name) && self.class.dangerous_attribute_method?(name)
      _read_attribute(name.to_s)
    else
      super
    end
  end

  attribute :invalid, default: false
  alias_attribute :invalid_value, :invalid
  alias_attribute :hash_value1, :hash
  alias_attribute :class_value, :class
  alias_attribute :logger_value, :logger
  alias_attribute :errors_value, :errors

  attribute :class, default: "PERSONAL"
  validates :class_value, inclusion: { in: %w[PERSONAL TEAM] }
  enum :status, { invalid_value: "INVALID_VALUE", ok: "OK" }, prefix: true, validate: true

  validates :hash_value1, presence: true, uniqueness: true
end`)
  })

  // The name Rails would give is the method again (`belongs_to :attribute` of
  // Attribute, `has_many :errors` of Errors): the model's own name goes before
  // it, and class_name says what Rails cannot infer.
  it("puts the model's name before one whose class gives the same name", () => {
    const attribute = makeModel({
      name: 'Attribute',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'options',
          type: 'AttributeOption',
          kind: 'object',
          isList: true,
          relationName: 'AttributeToAttributeOption',
        }),
      ],
    })
    const option = makeModel({
      name: 'AttributeOption',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'attributeId', type: 'String' }),
        makeField({
          name: 'attribute',
          type: 'Attribute',
          kind: 'object',
          relationName: 'AttributeToAttributeOption',
          relationFromFields: ['attributeId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ],
    })
    const organization = makeModel({
      name: 'Organization',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'errors',
          type: 'Errors',
          kind: 'object',
          isList: true,
          relationName: 'ErrorsToOrganization',
        }),
      ],
    })
    const errors = makeModel({
      name: 'Errors',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'organizationId', type: 'String' }),
        makeField({
          name: 'organization',
          type: 'Organization',
          kind: 'object',
          relationName: 'ErrorsToOrganization',
          relationFromFields: ['organizationId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ],
    })
    const models = [attribute, option, organization, errors]
    expect(activeRecordModels(models, models)).toBe(`class Attribute < ApplicationRecord
  self.table_name = "Attribute"

  has_many :options, class_name: "AttributeOption", foreign_key: "attributeId", inverse_of: :attribute_option_attribute,
                     dependent: :destroy
end

class AttributeOption < ApplicationRecord
  self.table_name = "AttributeOption"

  belongs_to :attribute_option_attribute, class_name: "Attribute", foreign_key: "attributeId", inverse_of: :options
end

class Organization < ApplicationRecord
  self.table_name = "Organization"

  has_many :organization_errors, class_name: "Errors", foreign_key: "organizationId", inverse_of: :organization,
                                 dependent: :destroy
end

class Errors < ApplicationRecord
  self.table_name = "Errors"

  belongs_to :organization, foreign_key: "organizationId", inverse_of: :organization_errors
end`)
  })

  // Rails singularizes a has_many's name before it camelizes it: event_data
  // is EventDatum and site_settings SiteSetting, neither of them the class.
  // The table is read the same way: event_data is the plural of EventData.
  it('names the class where Rails would singularize the association to another', () => {
    const event = makeModel({
      name: 'WebsiteEvent',
      dbName: 'website_event',
      fields: [
        makeField({ name: 'event_id', type: 'String', isId: true }),
        makeField({
          name: 'event_data',
          type: 'EventData',
          kind: 'object',
          isList: true,
          relationName: 'EventDataToWebsiteEvent',
        }),
        makeField({
          name: 'site_settings',
          type: 'SiteSettings',
          kind: 'object',
          isList: true,
          relationName: 'SiteSettingsToWebsiteEvent',
        }),
      ],
    })
    const data = makeModel({
      name: 'EventData',
      dbName: 'event_data',
      fields: [
        makeField({ name: 'event_data_id', type: 'String', isId: true }),
        makeField({ name: 'website_event_id', type: 'String' }),
        makeField({
          name: 'website_event',
          type: 'WebsiteEvent',
          kind: 'object',
          relationName: 'EventDataToWebsiteEvent',
          relationFromFields: ['website_event_id'],
          relationToFields: ['event_id'],
          relationOnDelete: 'Cascade',
        }),
      ],
    })
    const settings = makeModel({
      name: 'SiteSettings',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'website_event_id', type: 'String' }),
        makeField({
          name: 'website_event',
          type: 'WebsiteEvent',
          kind: 'object',
          relationName: 'SiteSettingsToWebsiteEvent',
          relationFromFields: ['website_event_id'],
          relationToFields: ['event_id'],
          relationOnDelete: 'Cascade',
        }),
      ],
    })
    const models = [event, data, settings]
    expect(activeRecordModels(models, models)).toBe(`class WebsiteEvent < ApplicationRecord
  self.table_name = "website_event"
  self.primary_key = "event_id"

  has_many :event_data, class_name: "EventData", inverse_of: :website_event, dependent: :destroy
  has_many :site_settings, class_name: "SiteSettings", inverse_of: :website_event, dependent: :destroy
end

class EventData < ApplicationRecord
  self.primary_key = "event_data_id"

  belongs_to :website_event, inverse_of: :event_data
end

class SiteSettings < ApplicationRecord
  self.table_name = "SiteSettings"

  belongs_to :website_event, inverse_of: :site_settings
end`)
  })

  // Ruby has loaded Monitor (the stdlib's) before any model, so `class
  // Monitor < ApplicationRecord` is a superclass mismatch. The model is
  // MonitorRecord, which Rails would give another table, other foreign keys
  // and other inverses than the schema's: those are written out, and every
  // association to it names the class.
  it('writes a model named after a Ruby constant as another class', () => {
    const project = makeModel({
      name: 'Project',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'monitors',
          type: 'Monitor',
          kind: 'object',
          isList: true,
          relationName: 'MonitorToProject',
        }),
      ],
    })
    const monitor = makeModel({
      name: 'Monitor',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'project_id', type: 'String' }),
        makeField({
          name: 'project',
          type: 'Project',
          kind: 'object',
          relationName: 'MonitorToProject',
          relationFromFields: ['project_id'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
        makeField({
          name: 'checks',
          type: 'Check',
          kind: 'object',
          isList: true,
          relationName: 'CheckToMonitor',
        }),
      ],
    })
    const check = makeModel({
      name: 'Check',
      dbName: 'checks',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'monitor_id', type: 'String' }),
        makeField({
          name: 'monitor',
          type: 'Monitor',
          kind: 'object',
          relationName: 'CheckToMonitor',
          relationFromFields: ['monitor_id'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ],
    })
    const models = [project, monitor, check]
    expect(activeRecordModels(models, models)).toBe(`class Project < ApplicationRecord
  self.table_name = "Project"

  has_many :monitors, class_name: "MonitorRecord", inverse_of: :project, dependent: :destroy
end

class MonitorRecord < ApplicationRecord
  self.table_name = "Monitor"

  belongs_to :project, inverse_of: :monitors
  has_many :checks, foreign_key: "monitor_id", inverse_of: :monitor, dependent: :destroy
end

class Check < ApplicationRecord
  belongs_to :monitor, class_name: "MonitorRecord", inverse_of: :checks
end`)
  })

  // A model of the schema may already be called what the renamed class would
  // be: the renamed one is numbered on, as the file names would collide.
  it('numbers the class on where another model has the name already', () => {
    expect([
      ...activeRecordClassNames([
        makeModel({ name: 'Set' }),
        makeModel({ name: 'SetRecord' }),
        makeModel({ name: 'Comparable' }),
        makeModel({ name: 'Post' }),
      ]),
    ]).toStrictEqual([
      ['Set', 'SetRecord1'],
      ['SetRecord', 'SetRecord'],
      ['Comparable', 'ComparableRecord'],
      ['Post', 'Post'],
    ])
  })

  // The locale keys are Rails': the class's i18n_key and the association's name.
  it('writes the locale keys under the class and the association as written', () => {
    const monitor = makeModel({
      name: 'Monitor',
      documentation: '@ar.name(en: "Monitor")',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({
          name: 'errors',
          type: 'MonitorError',
          kind: 'object',
          isList: true,
          relationName: 'MonitorToMonitorError',
          documentation: '@ar.name(en: "Errors")',
        }),
      ],
    })
    const error = makeModel({
      name: 'MonitorError',
      fields: [
        makeField({ name: 'id', type: 'String', isId: true }),
        makeField({ name: 'monitorId', type: 'String' }),
        makeField({
          name: 'monitor',
          type: 'Monitor',
          kind: 'object',
          relationName: 'MonitorToMonitorError',
          relationFromFields: ['monitorId'],
          relationToFields: ['id'],
        }),
      ],
    })
    expect(activeRecordLocaleFiles([monitor, error])).toStrictEqual([
      {
        fileName: 'models/monitor_record/en.yml',
        code: `en:
  activerecord:
    models:
      monitor_record: "Monitor"
    attributes:
      monitor_record:
        monitor_errors: "Errors"
`,
      },
    ])
  })
})

describe('doc comments', () => {
  it('writes the prose of a model, its attributes and its associations above the class', () => {
    const dmmf = getDMMF({
      datamodel: [
        [
          'schema.prisma',
          `datasource db {
  provider = "postgresql"
}
/// A person.
///
/// Second paragraph */ with \\\\ backslash.
model User {
  /// The key.
  id        Int      @id
  /// @z.string()
  name      String
  /// When they joined.
  /// Two lines.
  createdAt DateTime @default(now())
  /// Their posts.
  posts     Post[]
  tone      Tone
}
model Post {
  id       Int  @id
  /// Who wrote it.
  authorId Int
  /// The author.
  author   User @relation(fields: [authorId], references: [id])
}
/// How loud.
enum Tone {
  CALM
}
`,
        ],
      ],
    })
    const { models, enums } = datamodelOf(dmmf)
    expect(activeRecordModels(models, models, enums)).toBe(`# A person.
#
# Second paragraph */ with \\\\ backslash.
#
# id:: The key.
# createdAt:: When they joined.
#   Two lines.
# posts:: Their posts.
class User < ApplicationRecord
  self.table_name = "User"

  alias_attribute :created_at, :createdAt

  enum :tone, { calm: "CALM" }, validate: true

  validates :name, presence: true

  has_many :posts, foreign_key: "authorId", inverse_of: :author, dependent: :restrict_with_error
end

# authorId:: Who wrote it.
# author:: The author.
class Post < ApplicationRecord
  self.table_name = "Post"

  belongs_to :author, class_name: "User", foreign_key: "authorId", inverse_of: :posts
end`)
  })
})

/** The models and enums of a schema text, on PostgreSQL unless it names a datasource. */
function schemaOf(source: string) {
  return datamodelOf(
    getDMMF({
      datamodel: [
        [
          'schema.prisma',
          source.includes('datasource db')
            ? source
            : `datasource db {\n  provider = "postgresql"\n}\n${source}`,
        ],
      ],
    }),
  )
}

describe('a model keyed by a unique', () => {
  // next-auth's VerificationToken: no @id and no @@id, so the table has no primary key for Rails
  // to read, and `destroy` asks for `WHERE "verification_tokens"."" IS NULL`.
  it('takes the first unique as its primary key', () => {
    const { models } = schemaOf(`datasource db {
  provider = "mysql"
}
model VerificationToken {
  identifier String
  token      String   @unique
  expires    DateTime

  @@unique([identifier, token])
  @@map(name: "verification_tokens")
}`)
    expect(activeRecordModels(models, models, [], 'mysql'))
      .toBe(`class VerificationToken < ApplicationRecord
  self.primary_key = "token"

  validates :identifier, presence: true, uniqueness: { scope: :token }
  validates :token, presence: true, uniqueness: true
  validates :expires, presence: true
end`)
  })

  it('names the column of an @map-ped unique, id included, and passes over a nullable one', () => {
    const { models } = schemaOf(`model Session {
  note         String? @unique
  sessionToken String  @unique @map("session_token")
  userId       String
}
model Legacy {
  id   Int    @unique
  name String
}`)
    expect(activeRecordModels(models, models)).toBe(`class Session < ApplicationRecord
  self.table_name = "Session"
  self.primary_key = "session_token"

  validates :note, uniqueness: { allow_nil: true }
  validates :session_token, presence: true, uniqueness: true
  validates :userId, presence: true
end

class Legacy < ApplicationRecord
  self.table_name = "Legacy"
  self.primary_key = "id"

  validates :id, presence: true, uniqueness: true
  validates :name, presence: true
end`)
  })

  it('takes a compound unique as a composite primary key', () => {
    const { models } = schemaOf(`model Membership {
  teamId Int    @map("team_id")
  userId Int
  role   String

  @@unique([teamId, userId])
}`)
    expect(activeRecordModels(models, models)).toBe(`class Membership < ApplicationRecord
  self.table_name = "Membership"
  self.primary_key = %w[team_id userId]

  validates :team_id, presence: true, uniqueness: { scope: :userId }
  validates :userId, presence: true
  validates :role, presence: true
end`)
  })

  // The key Rails has is the unique, so an association to it needs no primary_key: of its own.
  it('leaves primary_key: off an association that references that unique', () => {
    const { models } = schemaOf(`model Tenant {
  slug  String @unique
  sites Site[]
}
model Site {
  id         Int    @id
  tenantSlug String
  tenant     Tenant @relation(fields: [tenantSlug], references: [slug])
}`)
    expect(activeRecordModels(models, models)).toBe(`class Tenant < ApplicationRecord
  self.table_name = "Tenant"
  self.primary_key = "slug"

  validates :slug, presence: true, uniqueness: true

  has_many :sites, foreign_key: "tenantSlug", inverse_of: :tenant, dependent: :restrict_with_error
end

class Site < ApplicationRecord
  self.table_name = "Site"

  belongs_to :tenant, foreign_key: "tenantSlug", inverse_of: :sites
end`)
  })
})

describe('a timestamp beside a column of the name Rails gives it', () => {
  // documenso's Account: `created_at` is what the OAuth provider sent, an Int. An alias of that
  // name would send it to `createdAt`; with neither, Rails would write the time into the Int.
  it('writes no alias over a real created_at column, and lists the columns Rails fills', () => {
    const { models } = schemaOf(`model Account {
  id         String   @id @default(cuid())
  createdAt  DateTime @default(now())
  created_at Int?
}`)
    expect(activeRecordModels(models, models)).toBe(`class Account < ApplicationRecord
  self.table_name = "Account"
  self.implicit_order_column = "createdAt"

  attribute :id, default: -> { Cuid.generate }
  def self.timestamp_attributes_for_create
    super - %w[created_at] + %w[createdAt]
  end
  private_class_method :timestamp_attributes_for_create
end`)
  })

  it('does the same for updated_at, with the other @updatedAt columns', () => {
    const { models } = schemaOf(`model Account {
  id         Int      @id
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  syncedAt   DateTime @updatedAt
  updated_at String?
}`)
    expect(activeRecordModels(models, models)).toBe(`class Account < ApplicationRecord
  self.table_name = "Account"

  alias_attribute :created_at, :createdAt
  def self.timestamp_attributes_for_update
    super - %w[updated_at] + %w[updatedAt syncedAt]
  end
  private_class_method :timestamp_attributes_for_update
end`)
  })

  it('leaves a DateTime column of that name among the ones Rails fills', () => {
    const { models } = schemaOf(`model Account {
  id         Int       @id
  createdAt  DateTime  @default(now())
  created_at DateTime? @map("created_at")
  stamp      DateTime  @updatedAt
  updatedAt  DateTime? @map("updated_at")
}`)
    expect(activeRecordModels(models, models)).toBe(`class Account < ApplicationRecord
  self.table_name = "Account"

  def self.timestamp_attributes_for_create
    super + %w[createdAt]
  end
  private_class_method :timestamp_attributes_for_create
  def self.timestamp_attributes_for_update
    super + %w[stamp]
  end
  private_class_method :timestamp_attributes_for_update
end`)
  })
})
