import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { prismaBlocks, relationMaps } from '../utils/prisma/schema-text.js'
import {
  ectoDateTypes,
  ectoInetType,
  ectoJsonType,
  ectoProblems,
  ectoSchemas,
  ectoTypeToTypespec,
  prismaTypeToEctoType,
} from './ecto.js'

/** The datamodel `getDMMF` parsed, or its parse error thrown. */
function datamodelOf(result: ReturnType<typeof getDMMF>) {
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

/** The `name:` every constraint in the generated code carries, in order. */
function constraintNames(code: string) {
  return [...code.matchAll(/name: "([^"]+)"/gu)].map((m) => m[1])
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

describe('ectoSchemas', () => {
  describe('timestamps', () => {
    it('generates timestamps with createdAt/updatedAt using source options', () => {
      const model = makeModel({
        name: 'Agent',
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
            name: 'createdAt',
            type: 'DateTime',
            hasDefaultValue: true,
            default: { name: 'now', args: [] },
          }),
          makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(`defmodule App.Agent do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string
  @timestamps_opts [type: App.PrismaDateTime, autogenerate: {App.PrismaDateTime, :autogenerate, []}]

  @type t :: %__MODULE__{
          id: String.t(),
          name: String.t(),
          inserted_at: DateTime.t(),
          updated_at: DateTime.t()
        }

  schema "Agent" do
    field(:name, :string)
    timestamps(inserted_at_source: :createdAt, updated_at_source: :updatedAt)
  end
end`)
    })

    it('generates timestamps with type for inserted_at/updated_at', () => {
      const model = makeModel({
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
          makeField({
            name: 'inserted_at',
            type: 'DateTime',
            hasDefaultValue: true,
            default: { name: 'now', args: [] },
          }),
          makeField({ name: 'updated_at', type: 'DateTime', isUpdatedAt: true }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(`defmodule App.Post do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string
  @timestamps_opts [type: App.PrismaDateTime, autogenerate: {App.PrismaDateTime, :autogenerate, []}]

  @type t :: %__MODULE__{
          id: String.t(),
          title: String.t(),
          inserted_at: DateTime.t(),
          updated_at: DateTime.t()
        }

  schema "Post" do
    field(:title, :string)
    timestamps()
  end
end`)
    })

    it('generates no timestamps line when no timestamp fields', () => {
      const model = makeModel({
        name: 'Tag',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'label', type: 'String' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(`defmodule App.Tag do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          label: String.t()
        }

  schema "Tag" do
    field(:label, :string)
  end
end`)
    })
  })

  describe('default values', () => {
    it('generates boolean default', () => {
      const model = makeModel({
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
            name: 'active',
            type: 'Boolean',
            hasDefaultValue: true,
            default: true,
          }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          active: boolean()\n        }\n\n  schema "User" do\n    field(:active, :boolean, default: true)\n  end\nend',
      )
    })

    it('generates integer default', () => {
      const model = makeModel({
        name: 'Mission',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({
            name: 'priority',
            type: 'Int',
            hasDefaultValue: true,
            default: 1,
          }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Mission do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          priority: integer()\n        }\n\n  schema "Mission" do\n    field(:priority, :integer, default: 1)\n  end\nend',
      )
    })

    it('generates float literal for integer-valued default on Float field', () => {
      const model = makeModel({
        name: 'Profile',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({
            name: 'score',
            type: 'Float',
            hasDefaultValue: true,
            default: 0,
          }),
          makeField({
            name: 'ratio',
            type: 'Float',
            hasDefaultValue: true,
            default: 0.5,
          }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Profile do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          score: float(),\n          ratio: float()\n        }\n\n  schema "Profile" do\n    field(:score, :float, default: 0.0)\n    field(:ratio, :float, default: 0.5)\n  end\nend',
      )
    })

    it('generates string default', () => {
      const model = makeModel({
        name: 'Config',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({
            name: 'locale',
            type: 'String',
            hasDefaultValue: true,
            default: 'en',
          }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Config do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          locale: String.t()\n        }\n\n  schema "Config" do\n    field(:locale, :string, default: "en")\n  end\nend',
      )
    })

    it("fills a now() default from the type's autogenerate/0", () => {
      const model = makeModel({
        name: 'Event',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({
            name: 'occurredAt',
            type: 'DateTime',
            hasDefaultValue: true,
            default: { name: 'now', args: [] },
          }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Event do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          occurred_at: DateTime.t()\n        }\n\n  schema "Event" do\n    field(:occurred_at, App.PrismaDateTime, autogenerate: true, source: :occurredAt)\n  end\nend',
      )
    })
  })

  describe('table naming', () => {
    it('converts PascalCase model to snake_case table', () => {
      const model = makeModel({
        name: 'MissionAssignment',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'role', type: 'String' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.MissionAssignment do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          role: String.t()\n        }\n\n  schema "MissionAssignment" do\n    field(:role, :string)\n  end\nend',
      )
    })

    it('converts simple name to lowercase table', () => {
      const model = makeModel({
        name: 'Agent',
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

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Agent do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t()\n        }\n\n  schema "Agent" do\n  end\nend',
      )
    })
  })

  describe('primary key', () => {
    it('generates a string PK with @foreign_key_type for uuid default', () => {
      const model = makeModel({
        name: 'User',
        documentation: 'A person.',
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

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  @moduledoc """\n  A person.\n  """\n\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t()\n        }\n\n  schema "User" do\n  end\nend',
      )
    })

    it('generates @primary_key false without @foreign_key_type for non-uuid String PK', () => {
      const model = makeModel({
        name: 'User',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
          }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key false\n\n  @type t :: %__MODULE__{\n          id: String.t()\n        }\n\n  schema "User" do\n    field(:id, :string, primary_key: true)\n  end\nend',
      )
    })
  })

  describe('type mapping', () => {
    it('maps all Prisma types correctly', () => {
      const model = makeModel({
        name: 'TypeTest',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'text', type: 'String' }),
          makeField({ name: 'count', type: 'Int' }),
          makeField({ name: 'flag', type: 'Boolean' }),
          makeField({ name: 'at', type: 'DateTime' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.TypeTest do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          text: String.t(),\n          count: integer(),\n          flag: boolean(),\n          at: DateTime.t()\n        }\n\n  schema "TypeTest" do\n    field(:text, :string)\n    field(:count, :integer)\n    field(:flag, :boolean)\n    field(:at, App.PrismaDateTime)\n  end\nend',
      )
    })

    it('generates correct typespecs', () => {
      const model = makeModel({
        name: 'TypeTest',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'text', type: 'String' }),
          makeField({ name: 'count', type: 'Int' }),
          makeField({ name: 'flag', type: 'Boolean' }),
          makeField({ name: 'at', type: 'DateTime' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.TypeTest do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          text: String.t(),\n          count: integer(),\n          flag: boolean(),\n          at: DateTime.t()\n        }\n\n  schema "TypeTest" do\n    field(:text, :string)\n    field(:count, :integer)\n    field(:flag, :boolean)\n    field(:at, App.PrismaDateTime)\n  end\nend',
      )
    })
  })

  describe('snake_case field names', () => {
    it('converts camelCase field names to snake_case with source', () => {
      const model = makeModel({
        name: 'Agent',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'codeName', type: 'String' }),
          makeField({ name: 'isActive', type: 'Boolean' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Agent do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          code_name: String.t(),\n          is_active: boolean()\n        }\n\n  schema "Agent" do\n    field(:code_name, :string, source: :codeName)\n    field(:is_active, :boolean, source: :isActive)\n  end\nend',
      )
    })

    it('keeps already snake_case field names without source', () => {
      const model = makeModel({
        name: 'Agent',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'name', type: 'String' }),
          makeField({ name: 'is_active', type: 'Boolean' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Agent do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          name: String.t(),\n          is_active: boolean()\n        }\n\n  schema "Agent" do\n    field(:name, :string)\n    field(:is_active, :boolean)\n  end\nend',
      )
    })
  })

  describe('associations', () => {
    it('generates belongs_to with snake_case FK and define_field: false', () => {
      const agentModel = makeModel({
        name: 'Agent',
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
            name: 'profile',
            type: 'Profile',
            kind: 'object',
            isList: false,
            isRequired: false,
            relationName: 'AgentToProfile',
          }),
        ],
      })

      const profileModel = makeModel({
        name: 'Profile',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'bio', type: 'String' }),
          makeField({ name: 'agentId', type: 'String', isUnique: true }),
          makeField({
            name: 'agent',
            type: 'Agent',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'AgentToProfile',
            relationFromFields: ['agentId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [agentModel, profileModel]
      const profileResult = ectoSchemas([profileModel], 'App', allModels)

      expect(profileResult).toBe(
        'defmodule App.Profile do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          bio: String.t(),\n          agent: App.Agent.t() | nil\n        }\n\n  schema "Profile" do\n    field(:bio, :string)\n    field(:agent_id, :string, source: :agentId)\n    belongs_to(:agent, App.Agent, foreign_key: :agent_id, define_field: false)\n  end\nend',
      )
    })

    it('generates has_one association with snake_case FK', () => {
      const agentModel = makeModel({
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
            name: 'profile',
            type: 'Profile',
            kind: 'object',
            isList: false,
            isRequired: false,
            relationName: 'AgentToProfile',
          }),
        ],
      })

      const profileModel = makeModel({
        name: 'Profile',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'agentId', type: 'String', isUnique: true }),
          makeField({
            name: 'agent',
            type: 'Agent',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'AgentToProfile',
            relationFromFields: ['agentId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [agentModel, profileModel]
      const agentResult = ectoSchemas([agentModel], 'App', allModels)

      expect(agentResult).toBe(
        'defmodule App.Agent do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          profile: App.Profile.t() | nil\n        }\n\n  schema "Agent" do\n    has_one(:profile, App.Profile, foreign_key: :agent_id)\n  end\nend',
      )
    })

    it('generates has_many association with snake_case FK', () => {
      const agentModel = makeModel({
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
            name: 'reports',
            type: 'Report',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'AgentToReport',
          }),
        ],
      })

      const reportModel = makeModel({
        name: 'Report',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'agentId', type: 'String' }),
          makeField({
            name: 'agent',
            type: 'Agent',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'AgentToReport',
            relationFromFields: ['agentId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [agentModel, reportModel]
      const agentResult = ectoSchemas([agentModel], 'App', allModels)

      expect(agentResult).toBe(
        'defmodule App.Agent do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          reports: [App.Report.t()]\n        }\n\n  schema "Agent" do\n    has_many(:reports, App.Report, foreign_key: :agent_id)\n  end\nend',
      )
    })

    it('generates join model with two belongs_to using snake_case FKs', () => {
      const agentModel = makeModel({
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
            name: 'assignments',
            type: 'MissionAssignment',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'AgentToMissionAssignment',
          }),
        ],
      })

      const missionModel = makeModel({
        name: 'Mission',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({
            name: 'assignments',
            type: 'MissionAssignment',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'MissionToMissionAssignment',
          }),
        ],
      })

      const assignmentModel = makeModel({
        name: 'MissionAssignment',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'role', type: 'String' }),
          makeField({ name: 'agentId', type: 'String' }),
          makeField({
            name: 'agent',
            type: 'Agent',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'AgentToMissionAssignment',
            relationFromFields: ['agentId'],
            relationToFields: ['id'],
          }),
          makeField({ name: 'missionId', type: 'String' }),
          makeField({
            name: 'mission',
            type: 'Mission',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'MissionToMissionAssignment',
            relationFromFields: ['missionId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [agentModel, missionModel, assignmentModel]
      const result = ectoSchemas([assignmentModel], 'App', allModels)

      expect(result).toBe(
        'defmodule App.MissionAssignment do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          role: String.t(),\n          agent: App.Agent.t() | nil,\n          mission: App.Mission.t() | nil\n        }\n\n  schema "MissionAssignment" do\n    field(:role, :string)\n    field(:agent_id, :string, source: :agentId)\n    field(:mission_id, :string, source: :missionId)\n    belongs_to(:agent, App.Agent, foreign_key: :agent_id, define_field: false)\n    belongs_to(:mission, App.Mission, foreign_key: :mission_id, define_field: false)\n  end\nend',
      )
    })
  })

  describe('multiple relations on one model', () => {
    it('generates has_one + has_many on same model with snake_case', () => {
      const agentModel = makeModel({
        name: 'Agent',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'codeName', type: 'String' }),
          makeField({
            name: 'active',
            type: 'Boolean',
            hasDefaultValue: true,
            default: true,
          }),
          makeField({
            name: 'profile',
            type: 'Profile',
            kind: 'object',
            isList: false,
            isRequired: false,
            relationName: 'AgentToProfile',
          }),
          makeField({
            name: 'reports',
            type: 'Report',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'AgentToReport',
          }),
          makeField({
            name: 'createdAt',
            type: 'DateTime',
            hasDefaultValue: true,
            default: { name: 'now', args: [] },
          }),
          makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
        ],
      })

      const profileModel = makeModel({
        name: 'Profile',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'agentId', type: 'String', isUnique: true }),
          makeField({
            name: 'agent',
            type: 'Agent',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'AgentToProfile',
            relationFromFields: ['agentId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const reportModel = makeModel({
        name: 'Report',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'agentId', type: 'String' }),
          makeField({
            name: 'agent',
            type: 'Agent',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'AgentToReport',
            relationFromFields: ['agentId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [agentModel, profileModel, reportModel]
      const result = ectoSchemas([agentModel], 'App', allModels)

      expect(result).toBe(`defmodule App.Agent do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string
  @timestamps_opts [type: App.PrismaDateTime, autogenerate: {App.PrismaDateTime, :autogenerate, []}]

  @type t :: %__MODULE__{
          id: String.t(),
          code_name: String.t(),
          active: boolean(),
          inserted_at: DateTime.t(),
          updated_at: DateTime.t(),
          profile: App.Profile.t() | nil,
          reports: [App.Report.t()]
        }

  schema "Agent" do
    field(:code_name, :string, source: :codeName)
    field(:active, :boolean, default: true)
    has_one(:profile, App.Profile, foreign_key: :agent_id)
    has_many(:reports, App.Report, foreign_key: :agent_id)
    timestamps(inserted_at_source: :createdAt, updated_at_source: :updatedAt)
  end
end`)
    })
  })

  describe('cuid primary key', () => {
    it('generates @primary_key false with field(:id, :string, primary_key: true) for cuid', () => {
      const model = makeModel({
        name: 'User',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'cuid', args: [] },
          }),
          makeField({ name: 'name', type: 'String' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key false\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          name: String.t()\n        }\n\n  schema "User" do\n    field(:id, :string, primary_key: true)\n    field(:name, :string)\n  end\nend',
      )
    })
  })

  describe('autoincrement primary key', () => {
    it('generates :id PK with autogenerate for autoincrement', () => {
      const model = makeModel({
        name: 'Post',
        fields: [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'autoincrement', args: [] },
          }),
          makeField({ name: 'title', type: 'String' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Post do\n  use Ecto.Schema\n\n  @primary_key {:id, :id, autogenerate: true}\n\n  @type t :: %__MODULE__{\n          id: integer(),\n          title: String.t()\n        }\n\n  schema "Post" do\n    field(:title, :string)\n  end\nend',
      )
    })
  })

  describe('extended type mapping', () => {
    it('maps Float, BigInt, Decimal, Json, Bytes correctly', () => {
      const model = makeModel({
        name: 'TypeTest',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'score', type: 'Float' }),
          makeField({ name: 'bigNum', type: 'BigInt' }),
          makeField({ name: 'price', type: 'Decimal' }),
          makeField({ name: 'metadata', type: 'Json' }),
          makeField({ name: 'data', type: 'Bytes' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.TypeTest do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          score: float(),\n          big_num: integer(),\n          price: Decimal.t(),\n          metadata: map() | list() | String.t() | number() | boolean(),\n          data: binary()\n        }\n\n  schema "TypeTest" do\n    field(:score, :float)\n    field(:big_num, :integer, source: :bigNum)\n    field(:price, :decimal)\n    field(:metadata, App.PrismaJson)\n    field(:data, :binary)\n  end\nend',
      )
    })

    it('generates correct typespecs for extended types', () => {
      const model = makeModel({
        name: 'TypeTest',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'score', type: 'Float' }),
          makeField({ name: 'bigNum', type: 'BigInt' }),
          makeField({ name: 'price', type: 'Decimal' }),
          makeField({ name: 'metadata', type: 'Json' }),
          makeField({ name: 'data', type: 'Bytes' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.TypeTest do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          score: float(),\n          big_num: integer(),\n          price: Decimal.t(),\n          metadata: map() | list() | String.t() | number() | boolean(),\n          data: binary()\n        }\n\n  schema "TypeTest" do\n    field(:score, :float)\n    field(:big_num, :integer, source: :bigNum)\n    field(:price, :decimal)\n    field(:metadata, App.PrismaJson)\n    field(:data, :binary)\n  end\nend',
      )
    })
  })

  describe('enum support', () => {
    it('generates Ecto.Enum field with values', () => {
      const model = makeModel({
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
          makeField({ name: 'role', type: 'Role', kind: 'enum' }),
        ],
      })

      const enums = [
        {
          name: 'Role',
          values: [
            { name: 'ADMIN', dbName: null },
            { name: 'USER', dbName: null },
          ],
        },
      ] as const

      const result = ectoSchemas([model], 'App', undefined, enums)

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          name: String.t(),\n          role: atom()\n        }\n\n  schema "User" do\n    field(:name, :string)\n    field(:role, Ecto.Enum, values: [:ADMIN, :USER])\n  end\nend',
      )
    })

    it('generates nullable enum typespec', () => {
      const model = makeModel({
        name: 'User',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'role', type: 'Role', kind: 'enum', isRequired: false }),
        ],
      })

      const enums = [
        {
          name: 'Role',
          values: [
            { name: 'ADMIN', dbName: null },
            { name: 'USER', dbName: null },
          ],
        },
      ] as const

      const result = ectoSchemas([model], 'App', undefined, enums)

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          role: atom() | nil\n        }\n\n  schema "User" do\n    field(:role, Ecto.Enum, values: [:ADMIN, :USER])\n  end\nend',
      )
    })
  })

  describe('nullable field typespecs', () => {
    it('appends | nil for non-required fields', () => {
      const model = makeModel({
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
          makeField({ name: 'bio', type: 'String', isRequired: false }),
          makeField({ name: 'age', type: 'Int', isRequired: false }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          name: String.t(),\n          bio: String.t() | nil,\n          age: integer() | nil\n        }\n\n  schema "User" do\n    field(:name, :string)\n    field(:bio, :string)\n    field(:age, :integer)\n  end\nend',
      )
    })
  })

  describe('belongs_to with autoincrement PK target', () => {
    it('does not emit FK type for integer PK target', () => {
      const userModel = makeModel({
        name: 'User',
        fields: [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'autoincrement', args: [] },
          }),
          makeField({
            name: 'posts',
            type: 'Post',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'UserToPost',
          }),
        ],
      })

      const postModel = makeModel({
        name: 'Post',
        fields: [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'autoincrement', args: [] },
          }),
          makeField({ name: 'title', type: 'String' }),
          makeField({ name: 'userId', type: 'Int' }),
          makeField({
            name: 'user',
            type: 'User',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'UserToPost',
            relationFromFields: ['userId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [userModel, postModel]
      const result = ectoSchemas([postModel], 'App', allModels)

      expect(result).toBe(
        'defmodule App.Post do\n  use Ecto.Schema\n\n  @primary_key {:id, :id, autogenerate: true}\n\n  @type t :: %__MODULE__{\n          id: integer(),\n          title: String.t(),\n          user: App.User.t() | nil\n        }\n\n  schema "Post" do\n    field(:title, :string)\n    field(:user_id, :id, source: :userId)\n    belongs_to(:user, App.User, foreign_key: :user_id, define_field: false)\n  end\nend',
      )
    })
  })

  describe('composite primary key', () => {
    it('generates schema with composite PK using @@id', () => {
      const userModel = makeModel({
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
            isRequired: false,
            relationName: 'Follower',
          }),
          makeField({
            name: 'following',
            type: 'Follow',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'Following',
          }),
        ],
      })

      const followModel = makeModel({
        name: 'Follow',
        primaryKey: { name: null, fields: ['followerId', 'followingId'] },
        fields: [
          makeField({ name: 'followerId', type: 'String' }),
          makeField({ name: 'followingId', type: 'String' }),
          makeField({
            name: 'follower',
            type: 'User',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'Following',
            relationFromFields: ['followerId'],
            relationToFields: ['id'],
          }),
          makeField({
            name: 'following',
            type: 'User',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'Follower',
            relationFromFields: ['followingId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [userModel, followModel]
      const result = ectoSchemas([followModel], 'App', allModels)

      expect(result).toBe(`defmodule App.Follow do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          follower_id: String.t(),
          following_id: String.t(),
          follower: App.User.t() | nil,
          following: App.User.t() | nil
        }

  schema "Follow" do
    field(:follower_id, :string, primary_key: true, source: :followerId)
    field(:following_id, :string, primary_key: true, source: :followingId)
    belongs_to(:follower, App.User, foreign_key: :follower_id, define_field: false, type: :string)
    belongs_to(:following, App.User, foreign_key: :following_id, define_field: false, type: :string)
  end
end`)
    })

    it('generates composite PK with timestamps', () => {
      const userModel = makeModel({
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
            isRequired: false,
            relationName: 'UserToLike',
          }),
        ],
      })

      const postModel = makeModel({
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
            name: 'likes',
            type: 'Like',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'PostToLike',
          }),
        ],
      })

      const likeModel = makeModel({
        name: 'Like',
        primaryKey: { name: null, fields: ['userId', 'postId'] },
        fields: [
          makeField({ name: 'userId', type: 'String' }),
          makeField({ name: 'postId', type: 'String' }),
          makeField({
            name: 'createdAt',
            type: 'DateTime',
            hasDefaultValue: true,
            default: { name: 'now', args: [] },
          }),
          makeField({
            name: 'user',
            type: 'User',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'UserToLike',
            relationFromFields: ['userId'],
            relationToFields: ['id'],
          }),
          makeField({
            name: 'post',
            type: 'Post',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'PostToLike',
            relationFromFields: ['postId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [userModel, postModel, likeModel]
      const result = ectoSchemas([likeModel], 'App', allModels)

      expect(result).toBe(
        'defmodule App.Like do\n  use Ecto.Schema\n\n  @primary_key false\n  @timestamps_opts [type: App.PrismaDateTime, autogenerate: {App.PrismaDateTime, :autogenerate, []}]\n\n  @type t :: %__MODULE__{\n          user_id: String.t(),\n          post_id: String.t(),\n          inserted_at: DateTime.t(),\n          user: App.User.t() | nil,\n          post: App.Post.t() | nil\n        }\n\n  schema "Like" do\n    field(:user_id, :string, primary_key: true, source: :userId)\n    field(:post_id, :string, primary_key: true, source: :postId)\n    belongs_to(:user, App.User, foreign_key: :user_id, define_field: false, type: :string)\n    belongs_to(:post, App.Post, foreign_key: :post_id, define_field: false, type: :string)\n    timestamps(inserted_at_source: :createdAt, updated_at: false)\n  end\nend',
      )
    })

    it('generates composite PK without FK relations (plain fields)', () => {
      const model = makeModel({
        name: 'PostTag',
        primaryKey: { name: null, fields: ['postSlug', 'tagSlug'] },
        fields: [
          makeField({ name: 'postSlug', type: 'String' }),
          makeField({ name: 'tagSlug', type: 'String' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(`defmodule App.PostTag do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          post_slug: String.t(),
          tag_slug: String.t()
        }

  schema "PostTag" do
    field(:post_slug, :string, primary_key: true, source: :postSlug)
    field(:tag_slug, :string, primary_key: true, source: :tagSlug)
  end
end`)
    })

    it('generates composite PK with snake_case FK fields', () => {
      const userModel = makeModel({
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

      const postModel = makeModel({
        name: 'Post',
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

      const likeModel = makeModel({
        name: 'Like',
        primaryKey: { name: null, fields: ['user_id', 'post_id'] },
        fields: [
          makeField({ name: 'user_id', type: 'String' }),
          makeField({ name: 'post_id', type: 'String' }),
          makeField({
            name: 'user',
            type: 'User',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'UserToLike',
            relationFromFields: ['user_id'],
            relationToFields: ['id'],
          }),
          makeField({
            name: 'post',
            type: 'Post',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'PostToLike',
            relationFromFields: ['post_id'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [userModel, postModel, likeModel]
      const result = ectoSchemas([likeModel], 'App', allModels)

      expect(result).toBe(
        'defmodule App.Like do\n  use Ecto.Schema\n\n  @primary_key false\n\n  @type t :: %__MODULE__{\n          user_id: String.t(),\n          post_id: String.t(),\n          user: App.User.t() | nil,\n          post: App.Post.t() | nil\n        }\n\n  schema "Like" do\n    field(:user_id, :string, primary_key: true)\n    field(:post_id, :string, primary_key: true)\n    belongs_to(:user, App.User, foreign_key: :user_id, define_field: false, type: :string)\n    belongs_to(:post, App.Post, foreign_key: :post_id, define_field: false, type: :string)\n  end\nend',
      )
    })

    it('generates has_many on parent model pointing to composite PK model', () => {
      const userModel = makeModel({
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
            isRequired: false,
            relationName: 'Follower',
          }),
          makeField({
            name: 'following',
            type: 'Follow',
            kind: 'object',
            isList: true,
            isRequired: false,
            relationName: 'Following',
          }),
        ],
      })

      const followModel = makeModel({
        name: 'Follow',
        primaryKey: { name: null, fields: ['followerId', 'followingId'] },
        fields: [
          makeField({ name: 'followerId', type: 'String' }),
          makeField({ name: 'followingId', type: 'String' }),
          makeField({
            name: 'follower',
            type: 'User',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'Following',
            relationFromFields: ['followerId'],
            relationToFields: ['id'],
          }),
          makeField({
            name: 'following',
            type: 'User',
            kind: 'object',
            isList: false,
            isRequired: true,
            relationName: 'Follower',
            relationFromFields: ['followingId'],
            relationToFields: ['id'],
          }),
        ],
      })

      const allModels = [userModel, followModel]
      const userResult = ectoSchemas([userModel], 'App', allModels)

      expect(userResult).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          followers: [App.Follow.t()],\n          following: [App.Follow.t()]\n        }\n\n  schema "User" do\n    has_many(:followers, App.Follow, foreign_key: :following_id)\n    has_many(:following, App.Follow, foreign_key: :follower_id)\n  end\nend',
      )
    })
  })

  describe('@@map table name', () => {
    it('uses dbName for schema table name when @@map is set', () => {
      const model = makeModel({
        name: 'UserProfile',
        dbName: 'user_profiles',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'bio', type: 'String' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.UserProfile do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          bio: String.t()\n        }\n\n  schema "user_profiles" do\n    field(:bio, :string)\n  end\nend',
      )
    })

    it('falls back to snake_case model name when dbName is null', () => {
      const model = makeModel({
        name: 'UserProfile',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'bio', type: 'String' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.UserProfile do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          bio: String.t()\n        }\n\n  schema "UserProfile" do\n    field(:bio, :string)\n  end\nend',
      )
    })
  })

  describe('@map field name', () => {
    it('uses dbName for field source option when @map is set', () => {
      const model = makeModel({
        name: 'User',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'firstName', type: 'String', dbName: 'first_name' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          first_name: String.t()\n        }\n\n  schema "User" do\n    field(:first_name, :string)\n  end\nend',
      )
    })

    it('adds source option when dbName differs from snake_case name', () => {
      const model = makeModel({
        name: 'User',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'firstName', type: 'String', dbName: 'fname' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          first_name: String.t()\n        }\n\n  schema "User" do\n    field(:first_name, :string, source: :fname)\n  end\nend',
      )
    })

    it('uses dbName over field name for source when both differ from snake_case', () => {
      const model = makeModel({
        name: 'User',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'displayName', type: 'String', dbName: 'display_nm' }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          display_name: String.t()\n        }\n\n  schema "User" do\n    field(:display_name, :string, source: :display_nm)\n  end\nend',
      )
    })
  })

  describe('array fields', () => {
    it('generates {:array, :type} for list scalar fields', () => {
      const model = makeModel({
        name: 'Post',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'tags', type: 'String', isList: true }),
          makeField({ name: 'scores', type: 'Int', isList: true }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Post do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          tags: [String.t()],\n          scores: [integer()]\n        }\n\n  schema "Post" do\n    field(:tags, {:array, :string})\n    field(:scores, {:array, :integer})\n  end\nend',
      )
    })

    it('generates list typespec for array fields', () => {
      const model = makeModel({
        name: 'Post',
        fields: [
          makeField({
            name: 'id',
            type: 'String',
            isId: true,
            hasDefaultValue: true,
            default: { name: 'uuid', args: [4] },
          }),
          makeField({ name: 'tags', type: 'String', isList: true }),
          makeField({ name: 'scores', type: 'Int', isList: true }),
        ],
      })

      const result = ectoSchemas([model], 'App')

      expect(result).toBe(
        'defmodule App.Post do\n  use Ecto.Schema\n\n  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}\n  @foreign_key_type :string\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          tags: [String.t()],\n          scores: [integer()]\n        }\n\n  schema "Post" do\n    field(:tags, {:array, :string})\n    field(:scores, {:array, :integer})\n  end\nend',
      )
    })
  })

  describe('doc comments', () => {
    it("writes a model's prose as @moduledoc and a field's as # lines", () => {
      const model = makeModel({
        name: 'User',
        documentation: 'A person.\n\nSays """ and #{x} and \\ here.\n@ecto',
        fields: [
          makeField({
            name: 'id',
            type: 'Int',
            isId: true,
            documentation: 'The key.\n\nIts value.',
          }),
          makeField({
            name: 'name',
            type: 'String',
            documentation: '@ecto.validate_length(max: 9)',
          }),
        ],
      })

      expect(ectoSchemas([model], 'App')).toBe(`defmodule App.User do
  @moduledoc """
  A person.

  Says \\""" and \\#{x} and \\\\ here.
  """

  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          name: String.t()
        }

  schema "User" do
    # The key.
    #
    # Its value.
    field(:id, :integer, primary_key: true)
    field(:name, :string)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(user, attrs) do
    user
    |> cast(attrs, [:id, :name])
    |> validate_required([:id, :name])
    |> validate_length(:name, max: 9)
  end
end`)
    })
  })

  describe('a model with no @id', () => {
    // Session and VerificationToken are as Auth.js writes them: User still has the sessions, so
    // the module has to be there, keyed by its first @unique or @@unique.
    it('is keyed by its first @unique or @@unique', () => {
      const result = getDMMF({
        datamodel: [
          [
            'schema.prisma',
            `datasource db {
  provider = "postgresql"
}

model User {
  id       String    @id
  sessions Session[]
}

model Session {
  sessionToken String @unique
  userId       String
  user         User   @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model VerificationToken {
  identifier String
  token      String

  @@unique([identifier, token])
}
`,
          ],
        ],
      })
      const { models, enums, indexes } = datamodelOf(result)

      expect(ectoSchemas(models, 'App', models, enums, { provider: 'postgresql', indexes })).toBe(
        'defmodule App.User do\n  use Ecto.Schema\n\n  @primary_key false\n\n  @type t :: %__MODULE__{\n          id: String.t(),\n          sessions: [App.Session.t()]\n        }\n\n  schema "User" do\n    field(:id, :string, primary_key: true)\n    has_many(:sessions, App.Session, foreign_key: :user_id, references: :id)\n  end\nend\n\ndefmodule App.Session do\n  use Ecto.Schema\n\n  @primary_key false\n\n  @type t :: %__MODULE__{\n          session_token: String.t(),\n          user: App.User.t() | nil\n        }\n\n  schema "Session" do\n    field(:session_token, :string, primary_key: true, source: :sessionToken)\n    field(:user_id, :string, source: :userId)\n    belongs_to(:user, App.User, foreign_key: :user_id, define_field: false, type: :string)\n  end\nend\n\ndefmodule App.VerificationToken do\n  use Ecto.Schema\n\n  @primary_key false\n\n  @type t :: %__MODULE__{\n          identifier: String.t(),\n          token: String.t()\n        }\n\n  schema "VerificationToken" do\n    field(:identifier, :string, primary_key: true)\n    field(:token, :string, primary_key: true)\n  end\nend',
      )
    })
  })

  describe('prismaTypeToEctoType', () => {
    it('converts Int to integer', () => {
      expect(prismaTypeToEctoType('Int')).toBe('integer')
    })
    it('converts String to string', () => {
      expect(prismaTypeToEctoType('String')).toBe('string')
    })
    it('converts Boolean to boolean', () => {
      expect(prismaTypeToEctoType('Boolean')).toBe('boolean')
    })
    it('maps Float to float', () => {
      expect(prismaTypeToEctoType('Float')).toBe('float')
    })
    it('maps BigInt to integer', () => {
      expect(prismaTypeToEctoType('BigInt')).toBe('integer')
    })
    it('maps Decimal to decimal', () => {
      expect(prismaTypeToEctoType('Decimal')).toBe('decimal')
    })
    it('maps Json to map', () => {
      expect(prismaTypeToEctoType('Json')).toBe('map')
    })
    it('maps Bytes to binary', () => {
      expect(prismaTypeToEctoType('Bytes')).toBe('binary')
    })
    it('returns string for unsupported types', () => {
      expect(prismaTypeToEctoType('Unknown')).toBe('string')
    })
  })

  describe('ectoTypeToTypespec', () => {
    it('converts string to String.t()', () => {
      expect(ectoTypeToTypespec('string')).toBe('String.t()')
    })
    it('converts integer to integer()', () => {
      expect(ectoTypeToTypespec('integer')).toBe('integer()')
    })
    it('converts binary_id to Ecto.UUID.t()', () => {
      expect(ectoTypeToTypespec('binary_id')).toBe('Ecto.UUID.t()')
    })
    it('converts utc_datetime to DateTime.t()', () => {
      expect(ectoTypeToTypespec('utc_datetime')).toBe('DateTime.t()')
    })
    it('returns term() for unknown types', () => {
      expect(ectoTypeToTypespec('unknown_type')).toBe('term()')
    })
  })
})

describe('uuid v7 primary key', () => {
  it('generates a string key that Ecto.UUID fills with version 7', () => {
    const model = makeModel({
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

    expect(ectoSchemas([model], 'App')).toBe(`defmodule App.Event do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, [[version: 7]]}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          name: String.t()
        }

  schema "Event" do
    field(:name, :string)
  end
end`)
  })
})

describe('uuid primary key by column type', () => {
  it('keeps a uuid() key of a text column as the string Prisma Client writes', () => {
    const { models } = datamodelOf(
      getDMMF({
        datamodel: `datasource db {
  provider = "postgresql"
}

model User {
  id    String  @id @default(uuid())
  email String? @unique
  posts Post[]
}

model Post {
  id       String @id @default(uuid(7)) @map("post_id")
  authorId String
  author   User   @relation(fields: [authorId], references: [id])
}`,
      }),
    )

    expect(ectoSchemas(models, 'App')).toBe(`defmodule App.User do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          email: String.t() | nil,
          posts: [App.Post.t()]
        }

  schema "User" do
    field(:email, :string)
    has_many(:posts, App.Post, foreign_key: :author_id)
  end
end

defmodule App.Post do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, [[version: 7]]}, source: :post_id}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          author: App.User.t() | nil
        }

  schema "Post" do
    field(:author_id, :string, source: :authorId)
    belongs_to(:author, App.User, foreign_key: :author_id, define_field: false)
  end
end`)
  })

  it('keeps a uuid() key of a @db.Uuid column as the binary Ecto.UUID dumps', () => {
    const { models } = datamodelOf(
      getDMMF({
        datamodel: `datasource db {
  provider = "postgresql"
}

model User {
  id    String @id @default(uuid()) @db.Uuid
  posts Post[]
}

model Post {
  id       String @id @default(uuid(7)) @db.Uuid
  authorId String @db.Uuid
  author   User   @relation(fields: [authorId], references: [id])
}`,
      }),
    )

    expect(ectoSchemas(models, 'App')).toBe(`defmodule App.User do
  use Ecto.Schema

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          posts: [App.Post.t()]
        }

  schema "User" do
    has_many(:posts, App.Post, foreign_key: :author_id)
  end
end

defmodule App.Post do
  use Ecto.Schema

  @primary_key {:id, Ecto.UUID, autogenerate: [version: 7]}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          author: App.User.t() | nil
        }

  schema "Post" do
    field(:author_id, :binary_id, source: :authorId)
    belongs_to(:author, App.User, foreign_key: :author_id, define_field: false)
  end
end`)
  })

  it('types each foreign key by the key it references, text or @db.Uuid', () => {
    const { models } = datamodelOf(
      getDMMF({
        datamodel: `datasource db {
  provider = "postgresql"
}

model Account {
  id    String @id @default(uuid()) @db.Uuid @map("account_id")
  notes Note[]
}

model Note {
  id        String  @id @default(uuid())
  accountId String  @db.Uuid
  account   Account @relation(fields: [accountId], references: [id])
  marks     Mark[]
}

model Mark {
  id     String @id @default(uuid()) @db.Uuid
  noteId String
  note   Note   @relation(fields: [noteId], references: [id])
}`,
      }),
    )

    expect(ectoSchemas(models, 'App')).toBe(`defmodule App.Account do
  use Ecto.Schema

  @primary_key {:id, :binary_id, autogenerate: true, source: :account_id}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          notes: [App.Note.t()]
        }

  schema "Account" do
    has_many(:notes, App.Note, foreign_key: :account_id)
  end
end

defmodule App.Note do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          account: App.Account.t() | nil,
          marks: [App.Mark.t()]
        }

  schema "Note" do
    field(:account_id, :binary_id, source: :accountId)
    belongs_to(:account, App.Account, foreign_key: :account_id, define_field: false, type: :binary_id)
    has_many(:marks, App.Mark, foreign_key: :note_id)
  end
end

defmodule App.Mark do
  use Ecto.Schema

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          note: App.Note.t() | nil
        }

  schema "Mark" do
    field(:note_id, :string, source: :noteId)
    belongs_to(:note, App.Note, foreign_key: :note_id, define_field: false, type: :string)
  end
end`)
  })

  it('types a String @db.Uuid field that Ecto does not generate as Ecto.UUID', () => {
    const { models } = datamodelOf(
      getDMMF({
        datamodel: `datasource db {
  provider = "postgresql"
}

model Watchlist {
  id     String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  token  String  @unique @db.Uuid
  audits Audit[]
  shares Share[]
}

model Audit {
  id          String    @id @default(uuid(7)) @db.Uuid
  watchlistId String    @db.Uuid
  actorId     String?   @db.Uuid
  traceIds    String[]  @db.Uuid
  tenantId    String    @default("8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c") @db.Uuid
  requestId   String    @default(uuid()) @db.Uuid
  label       String
  watchlist   Watchlist @relation(fields: [watchlistId], references: [id])
}

model Share {
  id        Int       @id @default(autoincrement())
  token     String    @db.Uuid
  watchlist Watchlist @relation(fields: [token], references: [token])
}`,
      }),
    )

    expect(ectoSchemas(models, 'App')).toBe(`defmodule App.Watchlist do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          token: Ecto.UUID.t(),
          audits: [App.Audit.t()],
          shares: [App.Share.t()]
        }

  schema "Watchlist" do
    field(:id, Ecto.UUID, primary_key: true, read_after_writes: true)
    field(:token, Ecto.UUID)
    has_many(:audits, App.Audit, foreign_key: :watchlist_id, references: :id)
    has_many(:shares, App.Share, foreign_key: :token, references: :token)
  end
end

defmodule App.Audit do
  use Ecto.Schema

  @primary_key {:id, Ecto.UUID, autogenerate: [version: 7]}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          actor_id: Ecto.UUID.t() | nil,
          trace_ids: [Ecto.UUID.t()],
          tenant_id: Ecto.UUID.t(),
          request_id: Ecto.UUID.t(),
          label: String.t(),
          watchlist: App.Watchlist.t() | nil
        }

  schema "Audit" do
    field(:actor_id, Ecto.UUID, source: :actorId)
    field(:trace_ids, {:array, Ecto.UUID}, source: :traceIds)
    field(:tenant_id, Ecto.UUID, default: "8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c", source: :tenantId)
    field(:request_id, Ecto.UUID, autogenerate: {Ecto.UUID, :generate, []}, source: :requestId)
    field(:label, :string)
    field(:watchlist_id, Ecto.UUID, source: :watchlistId)
    belongs_to(:watchlist, App.Watchlist, foreign_key: :watchlist_id, define_field: false, type: Ecto.UUID)
  end
end

defmodule App.Share do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          watchlist: App.Watchlist.t() | nil
        }

  schema "Share" do
    belongs_to(:watchlist, App.Watchlist, foreign_key: :token, type: Ecto.UUID, references: :token)
  end
end`)
  })

  it('writes the default of a @db.Uuid field as the 36 characters Ecto.UUID dumps, or leaves it to the database', () => {
    const { models } = datamodelOf(
      getDMMF({
        datamodel: `datasource db {
  provider = "postgresql"
}

model Tenant {
  id      Int    @id @default(autoincrement())
  compact String @default("8F1D3B4A2C6E4F7A9B0C1D2E3F4A5B6C") @db.Uuid
  braced  String @default("{8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c}") @db.Uuid
  other   String @default("not-a-uuid") @db.Uuid
}`,
      }),
    )

    expect(ectoSchemas(models, 'App')).toBe(`defmodule App.Tenant do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          compact: Ecto.UUID.t(),
          braced: Ecto.UUID.t(),
          other: Ecto.UUID.t()
        }

  schema "Tenant" do
    field(:compact, Ecto.UUID, default: "8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c")
    field(:braced, Ecto.UUID, default: "8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c")
    field(:other, Ecto.UUID)
  end
end`)
  })

  it('keeps a uuid() key of a SQL Server @db.UniqueIdentifier column as :binary_id', () => {
    const { models } = datamodelOf(
      getDMMF({
        datamodel: `datasource db {
  provider = "sqlserver"
}

model User {
  id   String @id @default(uuid()) @db.UniqueIdentifier
  name String
}`,
      }),
    )

    expect(ectoSchemas(models, 'App')).toBe(`defmodule App.User do
  use Ecto.Schema

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          name: String.t()
        }

  schema "User" do
    field(:name, :string)
  end
end`)
  })
})

describe('SQL Server uniqueidentifier columns', () => {
  const schemasOf = (body: string) =>
    ectoSchemas(
      datamodelOf(getDMMF({ datamodel: `datasource db {\n  provider = "sqlserver"\n}\n${body}` }))
        .models,
      'App',
    )

  // Tds returns a uniqueidentifier as 16 bytes in SQL Server's order, which Tds.Ecto.UUID loads
  // and dumps: a :string field would hold the raw bytes. :binary_id dumps them too, but casts any
  // binary, so a malformed GUID would pass the changeset and raise at insert.
  it('makes a field that is not a key Tds.Ecto.UUID', () => {
    expect(
      schemasOf(`
model Share {
  id     Int     @id @default(autoincrement())
  token  String  @unique @db.UniqueIdentifier
  spare  String? @db.UniqueIdentifier
  fixed  String  @default("8F1D3B4A2C6E4F7A9B0C1D2E3F4A5B6C") @db.UniqueIdentifier
  made   String  @default(dbgenerated("newid()")) @db.UniqueIdentifier
  random String  @default(uuid()) @db.UniqueIdentifier
  timed  String  @default(uuid(7)) @db.UniqueIdentifier
}`),
    ).toBe(`defmodule App.Share do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          token: Ecto.UUID.t(),
          spare: Ecto.UUID.t() | nil,
          fixed: Ecto.UUID.t(),
          made: Ecto.UUID.t(),
          random: Ecto.UUID.t(),
          timed: Ecto.UUID.t()
        }

  schema "Share" do
    field(:token, Tds.Ecto.UUID)
    field(:spare, Tds.Ecto.UUID)
    field(:fixed, Tds.Ecto.UUID, default: "8f1d3b4a-2c6e-4f7a-9b0c-1d2e3f4a5b6c")
    field(:made, Tds.Ecto.UUID, read_after_writes: true)
    field(:random, Tds.Ecto.UUID, autogenerate: {Ecto.UUID, :generate, []})
    field(:timed, Tds.Ecto.UUID, autogenerate: {Ecto.UUID, :generate, [[version: 7]]})
  end
end`)
  })

  // Ecto.UUID would dump the key in text order while its foreign keys, :binary_id, dump it in
  // SQL Server's: a child row would fail its foreign key.
  it('makes a uuid(7) key Tds.Ecto.UUID, dumped as its :binary_id foreign keys are', () => {
    const code = schemasOf(`
model Event {
  id    String  @id @default(uuid(7)) @db.UniqueIdentifier
  notes Note[]
}

model Note {
  id      Int    @id @default(autoincrement())
  eventId String @db.UniqueIdentifier
  event   Event  @relation(fields: [eventId], references: [id])
}`)
    expect(code).toBe(`defmodule App.Event do
  use Ecto.Schema

  @primary_key {:id, Tds.Ecto.UUID, autogenerate: {Ecto.UUID, :generate, [[version: 7]]}}
  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          notes: [App.Note.t()]
        }

  schema "Event" do
    has_many(:notes, App.Note, foreign_key: :event_id)
  end
end

defmodule App.Note do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          event: App.Event.t() | nil
        }

  schema "Note" do
    field(:event_id, :binary_id, source: :eventId)
    belongs_to(:event, App.Event, foreign_key: :event_id, define_field: false, type: :binary_id)
  end
end`)
  })

  it('makes a key Ecto does not make, a part of a compound key and their foreign keys :binary_id', () => {
    const code = schemasOf(`
model Device {
  id     String  @id @default(dbgenerated("newid()")) @db.UniqueIdentifier
  serial String  @unique @db.UniqueIdentifier
  ports  Port[]
  plugs  Plug[]
}

model Port {
  deviceId String @db.UniqueIdentifier
  number   Int
  device   Device @relation(fields: [deviceId], references: [id])

  @@id([deviceId, number])
}

model Plug {
  id     Int    @id @default(autoincrement())
  serial String @db.UniqueIdentifier
  device Device @relation(fields: [serial], references: [serial])
}`)
    expect(code).toBe(`defmodule App.Device do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: Ecto.UUID.t(),
          serial: Ecto.UUID.t(),
          ports: [App.Port.t()],
          plugs: [App.Plug.t()]
        }

  schema "Device" do
    field(:id, :binary_id, primary_key: true, read_after_writes: true)
    field(:serial, :binary_id)
    has_many(:ports, App.Port, foreign_key: :device_id, references: :id)
    has_many(:plugs, App.Plug, foreign_key: :serial, references: :serial)
  end
end

defmodule App.Port do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          device_id: Ecto.UUID.t(),
          number: integer(),
          device: App.Device.t() | nil
        }

  schema "Port" do
    field(:number, :integer, primary_key: true)
    field(:device_id, :binary_id, primary_key: true, source: :deviceId)
    belongs_to(:device, App.Device, foreign_key: :device_id, define_field: false, type: :binary_id)
  end
end

defmodule App.Plug do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          device: App.Device.t() | nil
        }

  schema "Plug" do
    belongs_to(:device, App.Device, foreign_key: :serial, type: :binary_id, references: :serial)
  end
end`)
  })

  it('keeps the fields of a compound foreign key and the fields it references :binary_id', () => {
    expect(
      schemasOf(`
model Rack {
  id    Int    @id @default(autoincrement())
  site  String @db.UniqueIdentifier
  slot  String @db.UniqueIdentifier
  label String @db.UniqueIdentifier
  cards Card[]

  @@unique([site, slot])
}

model Card {
  id     Int    @id @default(autoincrement())
  site   String @db.UniqueIdentifier
  slot   String @db.UniqueIdentifier
  serial String @db.UniqueIdentifier
  rack   Rack   @relation(fields: [site, slot], references: [site, slot])
}`),
    ).toBe(`defmodule App.Rack do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          site: Ecto.UUID.t(),
          slot: Ecto.UUID.t(),
          label: Ecto.UUID.t()
        }

  schema "Rack" do
    field(:site, :binary_id)
    field(:slot, :binary_id)
    field(:label, Tds.Ecto.UUID)
  end
end

defmodule App.Card do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          site: Ecto.UUID.t(),
          slot: Ecto.UUID.t(),
          serial: Ecto.UUID.t()
        }

  schema "Card" do
    field(:site, :binary_id)
    field(:slot, :binary_id)
    field(:serial, Tds.Ecto.UUID)
  end
end`)
  })
})

describe('ulid primary key', () => {
  // Prisma keeps a ulid() key in a text column as its 26 characters; Ecto.ULID would dump 16 bytes.
  it('makes a ulid() key a string generated by Ecto.ULID, with string foreign keys', () => {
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
        makeField({
          name: 'stubs',
          type: 'Stub',
          kind: 'object',
          isList: true,
          relationName: 'StubToTicket',
        }),
      ],
    })
    const stub = makeModel({
      name: 'Stub',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'ticketId', type: 'String', isReadOnly: true }),
        makeField({
          name: 'ticket',
          type: 'Ticket',
          kind: 'object',
          relationName: 'StubToTicket',
          relationFromFields: ['ticketId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(ectoSchemas([ticket], 'App', [ticket, stub])).toBe(`defmodule App.Ticket do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.ULID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          label: String.t(),
          stubs: [App.Stub.t()]
        }

  schema "Ticket" do
    field(:label, :string)
    has_many(:stubs, App.Stub, foreign_key: :ticket_id)
  end
end`)

    expect(ectoSchemas([stub], 'App', [ticket, stub])).toBe(`defmodule App.Stub do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          ticket: App.Ticket.t() | nil
        }

  schema "Stub" do
    field(:ticket_id, :string, source: :ticketId)
    belongs_to(:ticket, App.Ticket, foreign_key: :ticket_id, define_field: false)
  end
end`)
  })
  it('types the foreign key of an integer-keyed model that points at a ulid() key as :string', () => {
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
      ],
    })
    const stub = makeModel({
      name: 'Stub',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'ticketId', type: 'String', isReadOnly: true }),
        makeField({
          name: 'ticket',
          type: 'Ticket',
          kind: 'object',
          relationName: 'StubToTicket',
          relationFromFields: ['ticketId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(ectoSchemas([stub], 'App', [ticket, stub])).toBe(`defmodule App.Stub do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          ticket: App.Ticket.t() | nil
        }

  schema "Stub" do
    field(:ticket_id, :string, source: :ticketId)
    belongs_to(:ticket, App.Ticket, foreign_key: :ticket_id, define_field: false, type: :string)
  end
end`)
  })

  it('keeps the column of a @map-ped ulid() key as its :source', () => {
    const ticket = makeModel({
      name: 'Ticket',
      fields: [
        makeField({
          name: 'id',
          dbName: 'ticket_id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'ulid', args: [] },
        }),
      ],
    })

    expect(ectoSchemas([ticket], 'App', [ticket])).toBe(`defmodule App.Ticket do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.ULID, :generate, []}, source: :ticket_id}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t()
        }

  schema "Ticket" do
  end
end`)
  })
})

describe('@map-ped primary key', () => {
  it('maps the :id primary key to the actual column via :source', () => {
    const model = makeModel({
      name: 'Device',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          dbName: 'device_id',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'name', type: 'String' }),
      ],
    })

    expect(ectoSchemas([model], 'App')).toBe(`defmodule App.Device do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}, source: :device_id}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          name: String.t()
        }

  schema "Device" do
    field(:name, :string)
  end
end`)
  })
})

describe('implicit many-to-many', () => {
  it('generates join_keys for the Prisma A/B join table columns on both sides', () => {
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

    expect(ectoSchemas([post], 'App', [post, tag])).toBe(`defmodule App.Post do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          tags: [App.Tag.t()]
        }

  schema "Post" do
    many_to_many(:tags, App.Tag, join_through: "_PostTags", join_keys: [A: :id, B: :id])
  end
end`)

    expect(ectoSchemas([tag], 'App', [post, tag])).toBe(`defmodule App.Tag do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          posts: [App.Post.t()]
        }

  schema "Tag" do
    many_to_many(:posts, App.Post, join_through: "_PostTags", join_keys: [B: :id, A: :id])
  end
end`)
  })
})

describe('enum default', () => {
  it('carries @default on an enum field into the Ecto.Enum default option', () => {
    const account = makeModel({
      name: 'Account',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'status',
          type: 'Status',
          kind: 'enum',
          hasDefaultValue: true,
          default: 'ACTIVE',
        }),
      ],
    })
    const enums = [
      {
        name: 'Status',
        values: [
          { name: 'ACTIVE', dbName: null },
          { name: 'INACTIVE', dbName: null },
        ],
        dbName: null,
      },
    ] as unknown as DMMF.DatamodelEnum[]

    expect(ectoSchemas([account], 'App', undefined, enums)).toBe(`defmodule App.Account do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          status: atom()
        }

  schema "Account" do
    field(:status, Ecto.Enum, values: [:ACTIVE, :INACTIVE], default: :ACTIVE)
  end
end`)
  })
})

// The two exported maps are the whole of Ecto's type vocabulary as this generator knows it, and
// both fall back rather than emitting an Elixir type that does not exist.
describe('prismaTypeToEctoType', () => {
  it.each([
    ['Int', 'integer'],
    ['BigInt', 'integer'],
    ['Float', 'float'],
    ['Decimal', 'decimal'],
    ['String', 'string'],
    ['Boolean', 'boolean'],
    ['Json', 'map'],
    ['Bytes', 'binary'],
    ['Role', 'string'],
  ] as const)('maps %s to %s', (prisma, ecto) => {
    expect(prismaTypeToEctoType(prisma)).toBe(ecto)
  })
})

describe('ectoTypeToTypespec', () => {
  it.each([
    ['string', 'String.t()'],
    ['integer', 'integer()'],
    ['float', 'float()'],
    ['boolean', 'boolean()'],
    ['binary_id', 'Ecto.UUID.t()'],
    ['Ecto.UUID', 'Ecto.UUID.t()'],
    ['naive_datetime', 'NaiveDateTime.t()'],
    ['utc_datetime', 'DateTime.t()'],
    ['decimal', 'Decimal.t()'],
    ['map', 'map()'],
    ['binary', 'binary()'],
    ['App.PrismaJson', 'map() | list() | String.t() | number() | boolean()'],
    ['whatever', 'term()'],
  ] as const)('spells %s as %s', (ecto, typespec) => {
    expect(ectoTypeToTypespec(ecto)).toBe(typespec)
  })
})

// A Json `@default` arrives as JSON text and has to come out as an Elixir literal, escapes and
// all - `#{}` most of all, which Elixir would otherwise interpolate at compile time. PrismaJson
// takes any JSON value, so an array or a scalar is a default as an object is; JSON null is no
// default at all.
describe('Json defaults', () => {
  it.each([
    ['{"a":1}', '    field(:meta, App.PrismaJson, default: %{"a" => 1})'],
    [
      '{"nested":{"k":[1,"two",null,true,false]}}',
      '    field(:meta, App.PrismaJson, default: %{"nested" => %{"k" => [1, "two", nil, true, false]}})',
    ],
    [
      '{"k":"a\\"b\\n#{x}\\r"}',
      '    field(:meta, App.PrismaJson, default: %{"k" => "a\\"b\\n\\#{x}\\r"})',
    ],
    ['[]', '    field(:meta, App.PrismaJson, default: [])'],
    ['[1,2]', '    field(:meta, App.PrismaJson, default: [1, 2])'],
    ['42', '    field(:meta, App.PrismaJson, default: 42)'],
    ['"quoted"', '    field(:meta, App.PrismaJson, default: "quoted")'],
    ['1e21', '    field(:meta, App.PrismaJson, default: 1.0e21)'],
    ['[0.0000001,2.5e-8]', '    field(:meta, App.PrismaJson, default: [1.0e-7, 2.5e-8])'],
    ['null', '    field(:meta, App.PrismaJson)'],
  ])('renders the default %s', (json, expected) => {
    const models = [
      makeModel({
        name: 'Row',
        fields: [
          makeField({ name: 'id', type: 'Int', isId: true }),
          makeField({ name: 'meta', type: 'Json', hasDefaultValue: true, default: json }),
        ],
      }),
    ]
    const lines = ectoSchemas(models, 'App', models).split('\n')
    expect(lines.find((line) => line.includes(':meta'))).toBe(expected)
  })
})

// A Json column holds any JSON value, and Ecto's :map loads an object only: a row Prisma Client
// wrote with an array in it raised `cannot load [] as type :map`.
describe('ectoJsonType', () => {
  it('declares a Json field with PrismaJson and types it as any JSON value', () => {
    const model = makeModel({
      name: 'SsoConnection',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'domainClaims',
          type: 'Json',
          hasDefaultValue: true,
          default: '[]',
        }),
        makeField({ name: 'extra', type: 'Json', isRequired: false }),
      ],
    })

    expect(ectoSchemas([model], 'App', [model])).toBe(`defmodule App.SsoConnection do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          domain_claims: map() | list() | String.t() | number() | boolean(),
          extra: map() | list() | String.t() | number() | boolean() | nil
        }

  schema "SsoConnection" do
    field(:id, :integer, primary_key: true)
    field(:domain_claims, App.PrismaJson, default: [], source: :domainClaims)
    field(:extra, App.PrismaJson)
  end
end`)
  })

  it.each(['postgresql', 'cockroachdb'])(
    'on %s loads and sends any JSON value as it is',
    (provider) => {
      expect(ectoJsonType('App', provider)).toBe(`defmodule App.PrismaJson do
  use Ecto.Type

  defguardp is_json(value)
            when is_map(value) or is_list(value) or is_binary(value) or is_number(value) or
                   is_boolean(value)

  @impl true
  def type, do: :map

  @impl true
  def cast(value) when is_json(value), do: {:ok, value}
  def cast(_), do: :error

  @impl true
  def load(value) when is_json(value), do: {:ok, value}
  def load(_), do: :error

  @impl true
  def dump(value) when is_json(value), do: {:ok, value}
  def dump(_), do: :error
end`)
    },
  )

  // Prisma's JSONB column has NUMERIC affinity on SQLite, which keeps the text 42 as an INTEGER,
  // and ecto_sqlite3's :map loader refused it: the column is read as it is and decoded here.
  it('on SQLite reads the column as it is and decodes the JSON text itself', () => {
    expect(ectoJsonType('App', 'sqlite')).toBe(`defmodule App.PrismaJson do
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
  def load(value) when is_number(value), do: {:ok, value}

  def load(value) when is_binary(value) do
    case Application.get_env(:ecto_sqlite3, :json_library, Jason).decode(value) do
      {:ok, json} -> {:ok, json}
      _ -> :error
    end
  end

  def load(_), do: :error

  @impl true
  def dump(value) when is_json(value) do
    case Application.get_env(:ecto_sqlite3, :json_library, Jason).encode(value) do
      {:ok, text} -> {:ok, text}
      _ -> :error
    end
  end

  def dump(_), do: :error
end`)
  })

  // MyXQL decodes a JSON column itself and the :map loader decoded a string again, which raised on
  // "text"; MariaDB's JSON is text, which is decoded here.
  it('on MySQL takes what MyXQL decoded and decodes the text MariaDB gives', () => {
    expect(ectoJsonType('App', 'mysql')).toBe(`defmodule App.PrismaJson do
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
      _ -> {:ok, value}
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

  // The value alone cannot tell MySQL's decoded string from MariaDB's text: mysqlFlavor says which.
  it('on MySQL never decodes a binary, and on MariaDB decodes every one, when mysqlFlavor says which', () => {
    const load = (code: string) =>
      code.slice(code.indexOf('  def load'), code.indexOf('  @impl true\n  def dump'))
    expect(load(ectoJsonType('App', 'mysql', 'mysql')))
      .toBe(`  def load(value) when is_json(value), do: {:ok, value}
  def load(_), do: :error

`)
    expect(load(ectoJsonType('App', 'mysql', 'mariadb')))
      .toBe(`  def load(value) when is_binary(value) do
    case Application.get_env(:myxql, :json_library, Jason).decode(value) do
      {:ok, json} -> {:ok, json}
      _ -> :error
    end
  end

  def load(value) when is_json(value), do: {:ok, value}
  def load(_), do: :error

`)
    // Another provider's type is the same whatever mysqlFlavor says.
    expect(ectoJsonType('App', 'sqlite', 'mysql')).toBe(ectoJsonType('App', 'sqlite'))
    expect(ectoJsonType('App', 'postgresql', 'mariadb')).toBe(ectoJsonType('App', 'postgresql'))
  })

  it('names a model whose module is PrismaJson where the schema has a Json field', () => {
    const json = makeModel({
      name: 'PrismaJson',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'data', type: 'Json' }),
      ],
    })
    const plain = makeModel({
      name: 'PrismaJson',
      fields: [makeField({ name: 'id', type: 'Int', isId: true })],
    })

    const upper = makeModel({ ...json, name: 'PrismaJSON' })

    expect([ectoProblems([json]), ectoProblems([plain]), ectoProblems([upper])]).toStrictEqual([
      [
        'model PrismaJson: its module is the one the generator writes to keep a Json in; rename the model, or @@map it to its table under another name',
      ],
      [],
      [
        'model PrismaJSON: its module is the one the generator writes to keep a Json in; rename the model, or @@map it to its table under another name',
      ],
    ])
  })
})

// What examples/ecto found running the generated schemas against Ecto on SQLite.
describe('keys and references Ecto names differently from Prisma', () => {
  const account = makeModel({
    name: 'Account',
    fields: [
      makeField({
        name: 'id',
        type: 'Int',
        isId: true,
        hasDefaultValue: true,
        default: { name: 'autoincrement', args: [] },
      }),
      makeField({ name: 'handle', type: 'String', isUnique: true }),
      makeField({
        name: 'orders',
        type: 'Order',
        kind: 'object',
        isList: true,
        relationName: 'Orders',
      }),
      makeField({
        name: 'gifts',
        type: 'Order',
        kind: 'object',
        isList: true,
        relationName: 'Gifts',
      }),
      makeField({
        name: 'wishlist',
        type: 'Wishlist',
        kind: 'object',
        isRequired: false,
        relationName: 'AccountToWishlist',
      }),
    ],
  })
  const order = makeModel({
    name: 'Order',
    fields: [
      makeField({
        name: 'number',
        type: 'Int',
        dbName: 'order_number',
        isId: true,
        hasDefaultValue: true,
        default: { name: 'autoincrement', args: [] },
      }),
      makeField({ name: 'accountId', type: 'Int', dbName: 'account_id' }),
      makeField({
        name: 'account',
        type: 'Account',
        kind: 'object',
        relationName: 'Orders',
        relationFromFields: ['accountId'],
        relationToFields: ['id'],
      }),
      makeField({ name: 'giftFor', type: 'String', dbName: 'gift_for', isRequired: false }),
      makeField({
        name: 'giftTarget',
        type: 'Account',
        kind: 'object',
        isRequired: false,
        relationName: 'Gifts',
        relationFromFields: ['giftFor'],
        relationToFields: ['handle'],
      }),
      makeField({
        name: 'lineItems',
        type: 'LineItem',
        kind: 'object',
        isList: true,
        relationName: 'LineItemToOrder',
      }),
    ],
  })
  const lineItem = makeModel({
    name: 'LineItem',
    primaryKey: { name: null, fields: ['orderNumber', 'sku'] },
    fields: [
      makeField({ name: 'orderNumber', type: 'Int', dbName: 'order_number' }),
      makeField({
        name: 'order',
        type: 'Order',
        kind: 'object',
        relationName: 'LineItemToOrder',
        relationFromFields: ['orderNumber'],
        relationToFields: ['number'],
      }),
      makeField({ name: 'sku', type: 'String' }),
    ],
  })
  const wishlist = makeModel({
    name: 'Wishlist',
    fields: [
      makeField({
        name: 'id',
        type: 'String',
        isId: true,
        hasDefaultValue: true,
        default: { name: 'uuid', args: [4] },
      }),
      makeField({ name: 'accountId', type: 'Int', dbName: 'account_id', isUnique: true }),
      makeField({
        name: 'account',
        type: 'Account',
        kind: 'object',
        relationName: 'AccountToWishlist',
        relationFromFields: ['accountId'],
        relationToFields: ['id'],
      }),
    ],
  })
  const models = [account, order, lineItem, wishlist]

  it('references a primary key Ecto calls :id by that name', () => {
    expect(ectoSchemas([lineItem], 'App', models)).toBe(`defmodule App.LineItem do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          order_number: integer(),
          sku: String.t(),
          order: App.Order.t() | nil
        }

  schema "LineItem" do
    field(:sku, :string, primary_key: true)
    field(:order_number, :id, primary_key: true)
    belongs_to(:order, App.Order, foreign_key: :order_number, define_field: false)
  end
end`)
  })

  it('types a key after the unique field it references, and says it on both sides', () => {
    expect(ectoSchemas([order], 'App', models)).toBe(`defmodule App.Order do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true, source: :order_number}

  @type t :: %__MODULE__{
          id: integer(),
          account: App.Account.t() | nil,
          gift_target: App.Account.t() | nil,
          line_items: [App.LineItem.t()]
        }

  schema "Order" do
    belongs_to(:account, App.Account, foreign_key: :account_id)
    belongs_to(:gift_target, App.Account, foreign_key: :gift_for, type: :string, references: :handle)
    has_many(:line_items, App.LineItem, foreign_key: :order_number)
  end
end`)
    expect(ectoSchemas([account], 'App', models)).toBe(`defmodule App.Account do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          handle: String.t(),
          wishlist: App.Wishlist.t() | nil,
          orders: [App.Order.t()],
          gifts: [App.Order.t()]
        }

  schema "Account" do
    field(:handle, :string)
    has_one(:wishlist, App.Wishlist, foreign_key: :account_id)
    has_many(:orders, App.Order, foreign_key: :account_id)
    has_many(:gifts, App.Order, foreign_key: :gift_for, references: :handle)
  end
end`)
  })

  it('keeps an integer key of a uuid-keyed model out of its @foreign_key_type', () => {
    expect(ectoSchemas([wishlist], 'App', models)).toBe(`defmodule App.Wishlist do
  use Ecto.Schema

  @primary_key {:id, :string, autogenerate: {Ecto.UUID, :generate, []}}
  @foreign_key_type :string

  @type t :: %__MODULE__{
          id: String.t(),
          account: App.Account.t() | nil
        }

  schema "Wishlist" do
    belongs_to(:account, App.Account, foreign_key: :account_id, type: :id)
  end
end`)
  })
})

describe('implicit many-to-many of a model with itself', () => {
  it('reads its own key from "A" on the field whose name sorts first, and from "B" on the other', () => {
    const account = makeModel({
      name: 'Account',
      fields: [
        makeField({
          name: 'number',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'following',
          type: 'Account',
          kind: 'object',
          isList: true,
          relationName: 'Follows',
        }),
        makeField({
          name: 'followers',
          type: 'Account',
          kind: 'object',
          isList: true,
          relationName: 'Follows',
        }),
      ],
    })

    expect(ectoSchemas([account], 'App', [account])).toBe(`defmodule App.Account do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true, source: :number}

  @type t :: %__MODULE__{
          id: integer(),
          following: [App.Account.t()],
          followers: [App.Account.t()]
        }

  schema "Account" do
    many_to_many(:following, App.Account, join_through: "_Follows", join_keys: [B: :id, A: :id])
    many_to_many(:followers, App.Account, join_through: "_Follows", join_keys: [A: :id, B: :id])
  end
end`)
  })

  it('takes a self relation whose list side comes first for a has_many, not a many_to_many', () => {
    const category = makeModel({
      name: 'Category',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'children',
          type: 'Category',
          kind: 'object',
          isList: true,
          relationName: 'Tree',
        }),
        makeField({ name: 'parentId', type: 'Int', isRequired: false }),
        makeField({
          name: 'parent',
          type: 'Category',
          kind: 'object',
          isRequired: false,
          relationName: 'Tree',
          relationFromFields: ['parentId'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(ectoSchemas([category], 'App', [category])).toBe(`defmodule App.Category do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          parent: App.Category.t() | nil,
          children: [App.Category.t()]
        }

  schema "Category" do
    field(:parent_id, :id, source: :parentId)
    belongs_to(:parent, App.Category, foreign_key: :parent_id, define_field: false)
    has_many(:children, App.Category, foreign_key: :parent_id)
  end
end`)
  })
})

describe('defaults Ecto has to know about', () => {
  it('counts up a BigInt autoincrement key, gives a foreign key its default and makes a uuid() column', () => {
    const category = makeModel({
      name: 'Category',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
      ],
    })
    const event = makeModel({
      name: 'Event',
      fields: [
        makeField({
          name: 'id',
          type: 'BigInt',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'token',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'category_id',
          type: 'Int',
          hasDefaultValue: true,
          default: 1,
        }),
        makeField({
          name: 'category',
          type: 'Category',
          kind: 'object',
          relationName: 'CategoryToEvent',
          relationFromFields: ['category_id'],
          relationToFields: ['id'],
        }),
      ],
    })

    expect(ectoSchemas([event], 'App', [category, event])).toBe(`defmodule App.Event do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          token: String.t(),
          category: App.Category.t() | nil
        }

  schema "Event" do
    field(:token, :string, autogenerate: {Ecto.UUID, :generate, []})
    field(:category_id, :id, default: 1)
    belongs_to(:category, App.Category, foreign_key: :category_id, define_field: false)
  end
end`)
  })

  // A ULID that is not the key is made on insert as a ULID key is, by Ecto.ULID.
  it('autogenerates a ulid() default outside the primary key', () => {
    const ticket = makeModel({
      name: 'Ticket',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'code',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'ulid', args: [] },
        }),
      ],
    })

    expect(ectoSchemas([ticket], 'App', [ticket])).toBe(`defmodule App.Ticket do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          code: String.t()
        }

  schema "Ticket" do
    field(:code, :string, autogenerate: {Ecto.ULID, :generate, []})
  end
end`)
  })
})

describe('changeset', () => {
  const autoincrementId = makeField({
    name: 'id',
    type: 'Int',
    isId: true,
    hasDefaultValue: true,
    default: { name: 'autoincrement', args: [] },
  })

  it('writes the @ecto. lines of a field into its changeset, after what the schema requires', () => {
    const model = makeModel({
      name: 'User',
      fields: [
        autoincrementId,
        makeField({
          name: 'name',
          type: 'String',
          documentation: [
            '@ecto.validate_required(message: "名前を入力してください")',
            '@ecto.validate_length(max: 50, message: "%{count}文字以内で入力してください")',
          ].join('\n'),
        }),
        makeField({ name: 'age', type: 'Int', isRequired: false }),
        makeField({ name: 'email', type: 'String', isRequired: false }),
        makeField({ name: 'handle', type: 'String' }),
        makeField({ name: 'role', type: 'String', hasDefaultValue: true, default: 'member' }),
      ],
    })

    expect(ectoSchemas([model], 'App', undefined, undefined, { provider: 'postgresql' }))
      .toBe(`defmodule App.User do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          name: String.t(),
          age: integer() | nil,
          email: String.t() | nil,
          handle: String.t(),
          role: String.t()
        }

  schema "User" do
    field(:name, :string)
    field(:age, :integer)
    field(:email, :string)
    field(:handle, :string)
    field(:role, :string, default: "member")
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(user, attrs) do
    user
    |> cast(attrs, [:name, :age, :email, :handle, :role])
    |> validate_required([:handle])
    |> validate_required([:name], message: "名前を入力してください")
    |> validate_length(:name, max: 50, message: "%{count}文字以内で入力してください")
  end
end`)
  })

  it('writes no changeset where no @ecto line asks for one', () => {
    const model = makeModel({
      name: 'User',
      fields: [autoincrementId, makeField({ name: 'email', type: 'String', isUnique: true })],
    })

    expect(ectoSchemas([model], 'App')).toBe(`defmodule App.User do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          email: String.t()
        }

  schema "User" do
    field(:email, :string)
  end
end`)
  })

  it('takes a bare @ecto on a model for the changeset the schema implies, and a model line as a step', () => {
    const model = makeModel({
      name: 'Account',
      dbName: 'accounts',
      documentation: [
        'Someone who signs in.',
        '@ecto',
        '@ecto.validate_confirmation(:password, message: "does not match")',
      ].join('\n'),
      fields: [
        autoincrementId,
        makeField({ name: 'password', type: 'String' }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
      ],
    })

    const result = ectoSchemas([model], 'App', undefined, undefined, { provider: 'sqlite' })

    expect(result).toBe(`defmodule App.Account do
  @moduledoc """
  Someone who signs in.
  """

  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}
  @timestamps_opts [type: App.PrismaDateTime, autogenerate: {App.PrismaDateTime, :autogenerate, []}]

  @type t :: %__MODULE__{
          id: integer(),
          password: String.t(),
          inserted_at: DateTime.t(),
          updated_at: DateTime.t()
        }

  schema "accounts" do
    field(:password, :string)
    timestamps(inserted_at_source: :createdAt, updated_at_source: :updatedAt)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(account, attrs) do
    account
    |> cast(attrs, [:password])
    |> validate_required([:password])
    |> validate_confirmation(:password, message: "does not match")
  end
end`)
  })

  it('names each unique constraint as the database reports it', () => {
    const model = makeModel({
      name: 'Review',
      dbName: 'reviews',
      uniqueFields: [['productId', 'accountId']],
      documentation: '@ecto',
      fields: [
        autoincrementId,
        makeField({
          name: 'slug',
          type: 'String',
          isUnique: true,
          documentation: '@ecto.unique_constraint(message: "既に使われています")',
        }),
        makeField({ name: 'code', type: 'String', isUnique: true, dbName: 'review_code' }),
        makeField({ name: 'productId', type: 'Int', dbName: 'product_id' }),
        makeField({ name: 'accountId', type: 'Int', dbName: 'account_id' }),
      ],
    })
    const indexes: DMMF.Index[] = [
      {
        model: 'Review',
        type: 'unique',
        isDefinedOnField: true,
        dbName: 'reviews_code_uq',
        fields: [{ name: 'code' }],
      },
    ]

    expect(ectoSchemas([model], 'App', undefined, undefined, { provider: 'postgresql', indexes }))
      .toBe(`defmodule App.Review do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          slug: String.t(),
          code: String.t(),
          product_id: integer(),
          account_id: integer()
        }

  schema "reviews" do
    field(:slug, :string)
    field(:code, :string, source: :review_code)
    field(:product_id, :integer)
    field(:account_id, :integer)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(review, attrs) do
    review
    |> cast(attrs, [:slug, :code, :product_id, :account_id])
    |> validate_required([:slug, :code, :product_id, :account_id])
    |> unique_constraint(:slug, message: "既に使われています", name: "reviews_slug_key")
    |> unique_constraint(:code, name: "reviews_code_uq")
    |> unique_constraint([:product_id, :account_id], name: "reviews_product_id_account_id_key")
  end
end`)
    // ecto_sqlite3 reports `<table>_<columns>_index`, the name Ecto derives on its own.
    expect(ectoSchemas([model], 'App', undefined, undefined, { provider: 'sqlite' }))
      .toBe(`defmodule App.Review do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          slug: String.t(),
          code: String.t(),
          product_id: integer(),
          account_id: integer()
        }

  schema "reviews" do
    field(:slug, :string)
    field(:code, :string, source: :review_code)
    field(:product_id, :integer)
    field(:account_id, :integer)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(review, attrs) do
    review
    |> cast(attrs, [:slug, :code, :product_id, :account_id])
    |> validate_required([:slug, :code, :product_id, :account_id])
    |> unique_constraint(:slug, message: "既に使われています")
    |> unique_constraint(:code)
    |> unique_constraint([:product_id, :account_id])
  end
end`)
  })

  it('cuts a derived name to what the database takes, as Prisma Migrate does', () => {
    const model = makeModel({
      name: 'Pair',
      dbName: 'long_table',
      uniqueFields: [['firstExtremelyLongColumnName', 'secondExtremelyLongColumnName']],
      documentation: '@ecto',
      fields: [
        autoincrementId,
        makeField({
          name: 'anExtremelyLongColumnNameThatIsLongerThanUsualAndEvenLongerStill',
          type: 'String',
          isUnique: true,
        }),
        makeField({ name: 'firstExtremelyLongColumnName', type: 'Int' }),
        makeField({ name: 'secondExtremelyLongColumnName', type: 'Int' }),
      ],
    })
    // What `prisma migrate diff --script` writes for this model on each database.
    const names = (provider: string) =>
      [
        ...ectoSchemas([model], 'App', undefined, undefined, { provider }).matchAll(
          /name: "([^"]+)"/gu,
        ),
      ].map((m) => m[1])

    expect(names('postgresql')).toStrictEqual([
      'long_table_anExtremelyLongColumnNameThatIsLongerThanUsualAn_key',
      'long_table_firstExtremelyLongColumnName_secondExtremelyLong_key',
    ])
    expect(names('mysql')).toStrictEqual([
      'long_table_anExtremelyLongColumnNameThatIsLongerThanUsualAnd_key',
      'long_table_firstExtremelyLongColumnName_secondExtremelyLongC_key',
    ])
    expect(names('sqlserver')).toStrictEqual([
      'long_table_anExtremelyLongColumnNameThatIsLongerThanUsualAndEvenLongerStill_key',
      'long_table_firstExtremelyLongColumnName_secondExtremelyLongColumnName_key',
    ])
  })

  it('takes a model line on the fields of a @@unique as that constraint, and a name: in a message as text', () => {
    const model = makeModel({
      name: 'Review',
      dbName: 'reviews',
      uniqueFields: [['productId', 'accountId']],
      documentation:
        '@ecto.unique_constraint([:product_id, :account_id], message: "レビュー済みです")',
      fields: [
        autoincrementId,
        makeField({
          name: 'slug',
          type: 'String',
          isUnique: true,
          documentation: '@ecto.unique_constraint(message: "name: is taken")',
        }),
        makeField({ name: 'productId', type: 'Int', dbName: 'product_id' }),
        makeField({ name: 'accountId', type: 'Int', dbName: 'account_id' }),
      ],
    })

    expect(ectoSchemas([model], 'App', undefined, undefined, { provider: 'postgresql' }))
      .toBe(`defmodule App.Review do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          slug: String.t(),
          product_id: integer(),
          account_id: integer()
        }

  schema "reviews" do
    field(:slug, :string)
    field(:product_id, :integer)
    field(:account_id, :integer)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(review, attrs) do
    review
    |> cast(attrs, [:slug, :product_id, :account_id])
    |> validate_required([:slug, :product_id, :account_id])
    |> unique_constraint(:slug, message: "name: is taken", name: "reviews_slug_key")
    |> unique_constraint([:product_id, :account_id], message: "レビュー済みです", name: "reviews_product_id_account_id_key")
  end
end`)
  })

  it('does not name the struct after the attrs it is given', () => {
    const model = makeModel({
      name: 'Attrs',
      documentation: '@ecto',
      fields: [autoincrementId],
    })

    expect(ectoSchemas([model], 'App')).toBe(`defmodule App.Attrs do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer()
        }

  schema "Attrs" do
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(attrs_struct, attrs) do
    attrs_struct
    |> cast(attrs, [])
  end
end`)
  })

  describe('foreign keys', () => {
    const account = makeModel({
      name: 'Account',
      fields: [
        autoincrementId,
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'AccountToPost',
          documentation: '@ecto.no_assoc_constraint(message: "has posts")',
        }),
        makeField({
          name: 'edits',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'Edits',
        }),
      ],
    })
    const post = makeModel({
      name: 'Post',
      dbName: 'posts',
      documentation: '@ecto',
      fields: [
        autoincrementId,
        makeField({
          name: 'authorId',
          type: 'Int',
          dbName: 'author_id',
          documentation: '@ecto.foreign_key_constraint(message: "no such author")',
        }),
        makeField({
          name: 'author',
          type: 'Account',
          kind: 'object',
          relationName: 'AccountToPost',
          relationFromFields: ['authorId'],
          relationToFields: ['id'],
        }),
        makeField({ name: 'editorId', type: 'Int', isRequired: false }),
        makeField({
          name: 'editor',
          type: 'Account',
          kind: 'object',
          isRequired: false,
          relationName: 'Edits',
          relationFromFields: ['editorId'],
          relationToFields: ['id'],
          documentation: '@ecto.assoc_constraint',
        }),
      ],
    })
    // The name `map:` gives, which DMMF drops, read off the schema's text.
    const foreignKeyNames = relationMaps(
      prismaBlocks(`model Post {
  editor Account? @relation("Edits", fields: [editorId], references: [id], map: "post_editor_fk")
}`),
    )
    const changeset = (model: DMMF.Model, provider: string, relationMode = 'foreignKeys') =>
      ectoSchemas([model], 'App', [account, post], undefined, {
        provider,
        foreignKeyNames,
        relationMode,
      })

    it('names each as Prisma Migrate does, and puts a relation asking for it on the association', () => {
      // posts_author_id_fkey and post_editor_fk are what `prisma migrate diff --script` writes.
      expect(changeset(post, 'postgresql')).toBe(`defmodule App.Post do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          author: App.Account.t() | nil,
          editor: App.Account.t() | nil
        }

  schema "posts" do
    field(:editor_id, :id, source: :editorId)
    belongs_to(:author, App.Account, foreign_key: :author_id)
    belongs_to(:editor, App.Account, foreign_key: :editor_id, define_field: false)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(post, attrs) do
    post
    |> cast(attrs, [:author_id, :editor_id])
    |> validate_required([:author_id])
    |> foreign_key_constraint(:author_id, message: "no such author", name: "posts_author_id_fkey")
    |> assoc_constraint(:editor, name: "post_editor_fk")
  end
end`)
    })

    it('names the key a has_many is followed by for its no_assoc_constraint', () => {
      expect(
        ectoSchemas([{ ...account, documentation: '@ecto' }], 'App', [account, post], undefined, {
          provider: 'postgresql',
        }),
      ).toBe(`defmodule App.Account do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          posts: [App.Post.t()],
          edits: [App.Post.t()]
        }

  schema "Account" do
    has_many(:posts, App.Post, foreign_key: :author_id)
    has_many(:edits, App.Post, foreign_key: :editor_id)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(account, attrs) do
    account
    |> cast(attrs, [])
    |> no_assoc_constraint(:posts, message: "has posts", name: "posts_author_id_fkey")
  end
end`)
    })

    it('writes none SQLite could match, nor one relationMode prisma leaves out of the database', () => {
      // ecto_sqlite3 reports a violated foreign key with no name: only what a line asks is written.
      expect(changeset(post, 'sqlite')).toBe(`defmodule App.Post do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          author: App.Account.t() | nil,
          editor: App.Account.t() | nil
        }

  schema "posts" do
    field(:editor_id, :id, source: :editorId)
    belongs_to(:author, App.Account, foreign_key: :author_id)
    belongs_to(:editor, App.Account, foreign_key: :editor_id, define_field: false)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(post, attrs) do
    post
    |> cast(attrs, [:author_id, :editor_id])
    |> validate_required([:author_id])
    |> foreign_key_constraint(:author_id, message: "no such author")
    |> assoc_constraint(:editor)
  end
end`)
      const comment = makeModel({
        name: 'Comment',
        documentation: '@ecto',
        fields: [
          autoincrementId,
          makeField({ name: 'authorId', type: 'Int' }),
          makeField({
            name: 'author',
            type: 'Account',
            kind: 'object',
            relationName: 'AccountToComment',
            relationFromFields: ['authorId'],
            relationToFields: ['id'],
          }),
        ],
      })
      expect(changeset(comment, 'postgresql')).toBe(`defmodule App.Comment do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          author: App.Account.t() | nil
        }

  schema "Comment" do
    field(:author_id, :id, source: :authorId)
    belongs_to(:author, App.Account, foreign_key: :author_id, define_field: false)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(comment, attrs) do
    comment
    |> cast(attrs, [:author_id])
    |> validate_required([:author_id])
    |> foreign_key_constraint(:author_id, name: "Comment_authorId_fkey")
  end
end`)
      expect(changeset(comment, 'postgresql', 'prisma')).toBe(`defmodule App.Comment do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          author: App.Account.t() | nil
        }

  schema "Comment" do
    field(:author_id, :id, source: :authorId)
    belongs_to(:author, App.Account, foreign_key: :author_id, define_field: false)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(comment, attrs) do
    comment
    |> cast(attrs, [:author_id])
    |> validate_required([:author_id])
  end
end`)
    })

    it('cuts a name of several bytes a character to the database’s limit in bytes', () => {
      const owner = makeModel({
        name: 'O',
        fields: [autoincrementId],
      })
      const model = makeModel({
        name: 'T',
        documentation: '@ecto',
        fields: [
          autoincrementId,
          makeField({
            name: 'name',
            type: 'String',
            isUnique: true,
            dbName:
              'とても長い日本語の列名がここにありますとても長い日本語の列名がここにありますとても長い日本語の列名',
          }),
          makeField({
            name: 'ownerId',
            type: 'Int',
            dbName:
              '所有者の識別子がとても長い名前になっている場合所有者の識別子がとても長い名前になっている場合',
          }),
          makeField({
            name: 'owner',
            type: 'O',
            kind: 'object',
            relationName: 'OToT',
            relationFromFields: ['ownerId'],
            relationToFields: ['id'],
          }),
        ],
      })
      const names = (provider: string) =>
        constraintNames(ectoSchemas([model], 'App', [owner, model], undefined, { provider }))

      // What `prisma migrate diff --script` writes for this model on each database.
      expect(names('postgresql')).toStrictEqual([
        'T_とても長い日本語の列名がここにあります_key',
        'T_所有者の識別子がとても長い名前になっ_fkey',
      ])
      expect(names('mysql')).toStrictEqual([
        'T_とても長い日本語の列名がここにあります_key',
        'T_所有者の識別子がとても長い名前になって_fkey',
      ])
      expect(names('sqlserver')).toStrictEqual([
        'T_とても長い日本語の列名がここにありますとても長い日本語の列名がここにありますとて_key',
        'T_所有者の識別子がとても長い名前になっている場合所有者の識別子がとても長い名前にな_fkey',
      ])
    })

    it('refuses the delete of a row whose has_many the database keeps, and no other', () => {
      const relation = (name: string, type: string, relationName: string) =>
        makeField({ name, type, kind: 'object', isList: true, relationName })
      const holder = (
        name: string,
        relationName: string,
        { isRequired = true, ...overrides }: Partial<DMMF.Field> = {},
      ) =>
        makeModel({
          name,
          fields: [
            autoincrementId,
            makeField({ name: 'userId', type: 'Int', isRequired }),
            makeField({
              name: 'user',
              type: 'User',
              kind: 'object',
              relationName,
              relationFromFields: ['userId'],
              relationToFields: ['id'],
              isRequired,
              ...overrides,
            }),
          ],
        })
      const user = makeModel({
        name: 'User',
        documentation: '@ecto',
        fields: [
          autoincrementId,
          // Required and naming no onDelete: Prisma restricts it.
          relation('orders', 'Order', 'OrderToUser'),
          relation('invoices', 'Invoice', 'InvoiceToUser'),
          relation('sessions', 'Session', 'SessionToUser'),
          relation('visits', 'Visit', 'UserToVisit'),
        ],
      })
      const models = [
        user,
        holder('Order', 'OrderToUser'),
        holder('Invoice', 'InvoiceToUser', { relationOnDelete: 'NoAction' }),
        holder('Session', 'SessionToUser', { relationOnDelete: 'Cascade' }),
        // Optional and naming no onDelete: Prisma sets it null.
        holder('Visit', 'UserToVisit', { isRequired: false }),
      ]
      const userChangeset = (provider: string, relationMode = 'foreignKeys') =>
        ectoSchemas([user], 'App', models, undefined, { provider, relationMode })

      expect(userChangeset('postgresql')).toBe(`defmodule App.User do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          orders: [App.Order.t()],
          invoices: [App.Invoice.t()],
          sessions: [App.Session.t()],
          visits: [App.Visit.t()]
        }

  schema "User" do
    has_many(:orders, App.Order, foreign_key: :user_id)
    has_many(:invoices, App.Invoice, foreign_key: :user_id)
    has_many(:sessions, App.Session, foreign_key: :user_id)
    has_many(:visits, App.Visit, foreign_key: :user_id)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(user, attrs) do
    user
    |> cast(attrs, [])
    |> no_assoc_constraint(:orders, name: "Order_userId_fkey")
    |> no_assoc_constraint(:invoices, name: "Invoice_userId_fkey")
  end
end`)
      expect(userChangeset('sqlite')).toBe(`defmodule App.User do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          orders: [App.Order.t()],
          invoices: [App.Invoice.t()],
          sessions: [App.Session.t()],
          visits: [App.Visit.t()]
        }

  schema "User" do
    has_many(:orders, App.Order, foreign_key: :user_id)
    has_many(:invoices, App.Invoice, foreign_key: :user_id)
    has_many(:sessions, App.Session, foreign_key: :user_id)
    has_many(:visits, App.Visit, foreign_key: :user_id)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(user, attrs) do
    user
    |> cast(attrs, [])
  end
end`)
      expect(userChangeset('postgresql', 'prisma')).toBe(`defmodule App.User do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          orders: [App.Order.t()],
          invoices: [App.Invoice.t()],
          sessions: [App.Session.t()],
          visits: [App.Visit.t()]
        }

  schema "User" do
    has_many(:orders, App.Order, foreign_key: :user_id)
    has_many(:invoices, App.Invoice, foreign_key: :user_id)
    has_many(:sessions, App.Session, foreign_key: :user_id)
    has_many(:visits, App.Visit, foreign_key: :user_id)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(user, attrs) do
    user
    |> cast(attrs, [])
  end
end`)
    })

    it('puts a key of several columns, which Ecto has no association for, on the relation’s name', () => {
      const pair = makeModel({
        name: 'Pair',
        primaryKey: { name: null, fields: ['a', 'b'] },
        documentation: '@ecto',
        fields: [
          makeField({ name: 'a', type: 'Int' }),
          makeField({ name: 'b', type: 'Int' }),
          makeField({
            name: 'children',
            type: 'Child',
            kind: 'object',
            isList: true,
            relationName: 'ChildToPair',
          }),
          makeField({
            name: 'favourite',
            type: 'Child',
            kind: 'object',
            isRequired: false,
            relationName: 'Favourite',
            documentation: '@ecto.no_assoc_constraint(message: "is someone’s favourite")',
          }),
        ],
      })
      const child = makeModel({
        name: 'Child',
        documentation: '@ecto',
        fields: [
          autoincrementId,
          makeField({ name: 'pa', type: 'Int' }),
          makeField({ name: 'pb', type: 'Int' }),
          makeField({
            name: 'pair',
            type: 'Pair',
            kind: 'object',
            relationName: 'ChildToPair',
            relationFromFields: ['pa', 'pb'],
            relationToFields: ['a', 'b'],
            documentation: '@ecto.assoc_constraint(message: "no such pair")',
          }),
          makeField({ name: 'fa', type: 'Int', isRequired: false }),
          makeField({ name: 'fb', type: 'Int', isRequired: false }),
          makeField({
            name: 'favouriteOf',
            type: 'Pair',
            kind: 'object',
            isRequired: false,
            relationName: 'Favourite',
            relationFromFields: ['fa', 'fb'],
            relationToFields: ['a', 'b'],
          }),
        ],
      })
      const generate = (model: DMMF.Model) =>
        ectoSchemas([model], 'App', [pair, child], undefined, { provider: 'postgresql' })

      // Child_pa_pb_fkey is what `prisma migrate diff --script` names the key.
      expect(generate(pair)).toBe(`defmodule App.Pair do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false

  @type t :: %__MODULE__{
          a: integer(),
          b: integer()
        }

  schema "Pair" do
    field(:a, :integer, primary_key: true)
    field(:b, :integer, primary_key: true)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(pair, attrs) do
    pair
    |> cast(attrs, [:a, :b])
    |> validate_required([:a, :b])
    |> foreign_key_constraint(:children, name: "Child_pa_pb_fkey")
    |> foreign_key_constraint(:favourite, message: "is someone’s favourite", name: "Child_fa_fb_fkey")
  end
end`)
      expect(generate(child)).toBe(`defmodule App.Child do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          pa: integer(),
          pb: integer(),
          fa: integer() | nil,
          fb: integer() | nil
        }

  schema "Child" do
    field(:pa, :integer)
    field(:pb, :integer)
    field(:fa, :integer)
    field(:fb, :integer)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(child, attrs) do
    child
    |> cast(attrs, [:pa, :pb, :fa, :fb])
    |> validate_required([:pa, :pb])
    |> foreign_key_constraint(:pair, message: "no such pair", name: "Child_pa_pb_fkey")
    |> foreign_key_constraint(:fa, name: "Child_fa_fb_fkey")
  end
end`)
      expect(ectoProblems([pair, child])).toStrictEqual([])
    })

    it('names what a relation field cannot take', () => {
      const owner = makeModel({
        name: 'Account',
        fields: [
          autoincrementId,
          makeField({
            name: 'edits',
            type: 'Post',
            kind: 'object',
            isList: true,
            relationName: 'Edits',
            documentation: '@ecto.assoc_constraint',
          }),
        ],
      })
      const edited = makeModel({
        name: 'Post',
        fields: [
          autoincrementId,
          makeField({
            name: 'editorId',
            type: 'Int',
            documentation: '@ecto.cast(empty_values: [])',
          }),
          makeField({
            name: 'editor',
            type: 'Account',
            kind: 'object',
            relationName: 'Edits',
            relationFromFields: ['editorId'],
            relationToFields: ['id'],
            documentation: '@ecto.no_assoc_constraint',
          }),
          makeField({
            name: 'label',
            type: 'String',
            documentation: '@ecto.foreign_key_constraint',
          }),
        ],
      })

      expect(ectoProblems([owner, edited])).toStrictEqual([
        'field Account.edits: assoc_constraint is on a relation whose foreign key is not a column of this model; it belongs on the side with the key',
        'field Post.editorId: cast is not an Ecto.Changeset function that takes the field first; write it as an @ecto. line on the model',
        'field Post.editor: no_assoc_constraint is on a relation that is not a has_one or has_many; it belongs on the side the key points at',
        'field Post.label: foreign_key_constraint is on a field that is not the foreign key of a relation',
      ])
    })
  })

  it('hands the options of a model’s cast line to the changeset’s cast, and then requires only what is not nil', () => {
    const model = makeModel({
      name: 'Note',
      documentation: '@ecto.cast(empty_values: [])',
      fields: [
        autoincrementId,
        makeField({ name: 'body', type: 'String' }),
        makeField({
          name: 'title',
          type: 'String',
          documentation: '@ecto.validate_required(message: "blank is missing here")',
        }),
      ],
    })

    expect(ectoSchemas([model], 'App')).toBe(`defmodule App.Note do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          body: String.t(),
          title: String.t()
        }

  schema "Note" do
    field(:body, :string)
    field(:title, :string)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(note, attrs) do
    note
    |> cast(attrs, [:body, :title], empty_values: [])
    |> validate_not_null([:body])
    |> validate_required([:title], message: "blank is missing here")
  end

  defp validate_not_null(changeset, fields) do
    changeset = %{changeset | required: Enum.uniq(changeset.required ++ fields)}

    Enum.reduce(fields, changeset, fn field, acc ->
      if is_nil(get_field(acc, field)) and not Keyword.has_key?(acc.errors, field),
        do: add_error(acc, field, "can't be blank", validation: :required),
        else: acc
    end)
  end
end`)
  })

  it('does not name the struct after a word Elixir reserves', () => {
    const model = makeModel({
      name: 'End',
      documentation: '@ecto',
      fields: [autoincrementId, makeField({ name: 'at', type: 'String' })],
    })

    expect(ectoSchemas([model], 'App')).toBe(`defmodule App.End do
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key {:id, :id, autogenerate: true}

  @type t :: %__MODULE__{
          id: integer(),
          at: String.t()
        }

  schema "End" do
    field(:at, :string)
  end

  @spec changeset(t(), map()) :: Ecto.Changeset.t()
  def changeset(end_struct, attrs) do
    end_struct
    |> cast(attrs, [:at])
    |> validate_required([:at])
  end
end`)
  })
})

describe('ectoProblems', () => {
  it('names what keeps an @ecto. line from being read', () => {
    const model = makeModel({
      name: 'User',
      documentation: '@ecto\nWritten after the call.',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
          documentation: '@ecto.validate_number(greater_than: 0)',
        }),
        makeField({
          name: 'name',
          type: 'String',
          documentation: '@ecto.validate_length(max: 50\n@ecto.unique_constraint',
        }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostToUser',
          documentation: '@ecto.validate_length(min: 1)',
        }),
        makeField({ name: 'bio', type: 'String', documentation: '@ecto.validate_length 50' }),
      ],
    })

    expect(ectoProblems([model])).toStrictEqual([
      'model User: the line "Written after the call." comes after an @ecto. call; write the description above them',
      'field User.id: an @ecto. call is on a field the changeset does not cast: a primary key Ecto generates, or a timestamp',
      'field User.name: the @ecto. call "validate_length(max: 50" does not close its parentheses on its line; an @ecto. call is one /// line',
      'field User.name: unique_constraint is on a field that is not @unique; write a @@unique constraint as an @ecto. line on the model',
      'field User.posts: validate_length is on a relation field, which takes assoc_constraint or no_assoc_constraint; write it as an @ecto. line on the model',
      'field User.bio: the @ecto. call "validate_length 50" is not name or name(arguments)',
    ])
  })
})

describe('timestamps in @type t', () => {
  it('lists every field the timestamps() calls add, nil where it is optional', () => {
    const model = makeModel({
      name: 'Stamp',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
        makeField({ name: 'touchedAt', type: 'DateTime', isUpdatedAt: true }),
        makeField({ name: 'maybeAt', type: 'DateTime', isUpdatedAt: true, isRequired: false }),
      ],
    })

    expect(ectoSchemas([model], 'App')).toBe(`defmodule App.Stamp do
  use Ecto.Schema

  @primary_key {:id, :id, autogenerate: true}
  @timestamps_opts [type: App.PrismaDateTime, autogenerate: {App.PrismaDateTime, :autogenerate, []}]

  @type t :: %__MODULE__{
          id: integer(),
          inserted_at: DateTime.t(),
          updated_at: DateTime.t(),
          touched_at: DateTime.t(),
          maybe_at: DateTime.t() | nil
        }

  schema "Stamp" do
    timestamps(inserted_at_source: :createdAt, updated_at_source: :updatedAt)
    timestamps(inserted_at: false, updated_at: :touched_at, updated_at_source: :touchedAt)
    timestamps(inserted_at: false, updated_at: :maybe_at, updated_at_source: :maybeAt)
  end
end`)
  })
})

describe('ectoDateTypes', () => {
  const all = new Set(['PrismaDateTime', 'PrismaDate', 'PrismaTime'])

  // Ecto 3.13 declares autogenerate/0 as an optional callback, so without @impl it warns.
  it('marks every autogenerate/0 as the Ecto.Type callback', () => {
    const code = ectoDateTypes('App', 'postgresql', all)
    expect(code.split('  def autogenerate')).toHaveLength(4)
    expect(code.split('  @impl true\n  def autogenerate')).toHaveLength(4)
  })

  // Prisma Migrate writes a literal default on SQLite as `2024-01-15 10:30:00 +00:00`, which
  // DateTime.from_iso8601/1 rejects for the space before the offset.
  it('drops the space before an offset before reading text', () => {
    expect(ectoDateTypes('App', 'sqlite', all)).toBe(`defmodule App.PrismaDateTime do
  use Ecto.Type

  @impl true
  def type, do: :string

  @impl true
  def cast(value) do
    with {:ok, datetime} <- Ecto.Type.cast(:utc_datetime_usec, value), do: {:ok, utc(datetime)}
  end

  @impl true
  def load(%DateTime{} = value), do: {:ok, utc(value)}
  def load(%NaiveDateTime{} = value), do: {:ok, value |> DateTime.from_naive!("Etc/UTC") |> utc()}
  def load(value) when is_integer(value), do: {:ok, value |> DateTime.from_unix!(:millisecond) |> utc()}

  def load(value) when is_binary(value) do
    value = String.replace(value, ~r/\\s+(?=[+-]\\d\\d:?\\d\\d\\z)/, "")

    case DateTime.from_iso8601(value) do
      {:ok, datetime, _offset} -> load(datetime)
      {:error, :missing_offset} -> load(NaiveDateTime.from_iso8601!(value))
      {:error, _} -> load_other(value)
    end
  end

  def load(_), do: :error

  @impl true
  def dump(%DateTime{} = value) do
    {:ok, value |> utc() |> DateTime.to_iso8601() |> String.replace_suffix("Z", "+00:00")}
  end

  def dump(_), do: :error

  @impl true
  def equal?(%DateTime{} = left, %DateTime{} = right), do: DateTime.compare(left, right) == :eq
  def equal?(left, right), do: left == right

  @impl true
  def autogenerate do
    called = System.monotonic_time(:microsecond)

    case Process.get(__MODULE__) do
      {read, now} when called - read < 1_000 ->
        now

      _ ->
        now = utc(DateTime.utc_now())
        Process.put(__MODULE__, {called, now})
        now
    end
  end

  defp load_other(value) do
    cond do
      value =~ ~r/\\A-?\\d+\\z/ -> load(String.to_integer(value))
      match?({:ok, _}, Date.from_iso8601(value)) -> load(NaiveDateTime.new!(Date.from_iso8601!(value), ~T[00:00:00]))
      true -> :error
    end
  end

  defp utc(value) do
    %DateTime{microsecond: {microsecond, _}} = datetime = DateTime.shift_zone!(value, "Etc/UTC")
    %{datetime | microsecond: {div(microsecond, 1000) * 1000, 3}}
  end
end

defmodule App.PrismaDate do
  use Ecto.Type

  @impl true
  def type, do: :date

  @impl true
  def cast(%Date{} = value), do: {:ok, value}

  def cast(value) do
    case Ecto.Type.cast(:utc_datetime_usec, value) do
      {:ok, datetime} -> {:ok, DateTime.to_date(datetime)}
      _ -> Ecto.Type.cast(:date, value)
    end
  end

  @impl true
  def load(%Date{} = value), do: {:ok, value}
  def load(_), do: :error

  @impl true
  def dump(%Date{} = value), do: {:ok, value}
  def dump(_), do: :error

  @impl true
  def autogenerate, do: Date.utc_today()
end

defmodule App.PrismaTime do
  use Ecto.Type

  @impl true
  def type, do: :time_usec

  @impl true
  def cast(%Time{} = value), do: {:ok, milliseconds(value)}

  def cast(value) do
    instant = if is_binary(value) and value =~ ~r/\\A\\d{2}:/, do: "1970-01-01T" <> value, else: value

    case Ecto.Type.cast(:utc_datetime_usec, instant) do
      {:ok, datetime} -> {:ok, datetime |> DateTime.to_time() |> milliseconds()}
      _ -> with {:ok, time} <- Ecto.Type.cast(:time_usec, value), do: {:ok, milliseconds(time)}
    end
  end

  @impl true
  def load(%Time{} = value), do: {:ok, milliseconds(value)}
  def load(_), do: :error

  @impl true
  def dump(%Time{} = value), do: {:ok, milliseconds(value)}
  def dump(_), do: :error

  @impl true
  def autogenerate, do: milliseconds(Time.utc_now())

  defp milliseconds(%Time{microsecond: {microsecond, _}} = time) do
    %{time | microsecond: {div(microsecond, 1000) * 1000, 3}}
  end
end`)
  })

  it('writes no documentation of its own into the modules', () => {
    const code = `defmodule App.PrismaDateTime do
  use Ecto.Type

  @impl true
  def type, do: :utc_datetime_usec

  @impl true
  def cast(value) do
    with {:ok, datetime} <- Ecto.Type.cast(:utc_datetime_usec, value), do: {:ok, utc(datetime)}
  end

  @impl true
  def load(%DateTime{} = value), do: {:ok, utc(value)}
  def load(%NaiveDateTime{} = value), do: {:ok, value |> DateTime.from_naive!("Etc/UTC") |> utc()}
  def load(value) when is_integer(value), do: {:ok, value |> DateTime.from_unix!(:millisecond) |> utc()}

  def load(value) when is_binary(value) do
    value = String.replace(value, ~r/\\s+(?=[+-]\\d\\d:?\\d\\d\\z)/, "")

    case DateTime.from_iso8601(value) do
      {:ok, datetime, _offset} -> load(datetime)
      {:error, :missing_offset} -> load(NaiveDateTime.from_iso8601!(value))
      {:error, _} -> load_other(value)
    end
  end

  def load(_), do: :error

  @impl true
  def dump(%DateTime{} = value), do: {:ok, utc(value)}

  def dump(_), do: :error

  @impl true
  def equal?(%DateTime{} = left, %DateTime{} = right), do: DateTime.compare(left, right) == :eq
  def equal?(left, right), do: left == right

  @impl true
  def autogenerate do
    called = System.monotonic_time(:microsecond)

    case Process.get(__MODULE__) do
      {read, now} when called - read < 1_000 ->
        now

      _ ->
        now = utc(DateTime.utc_now())
        Process.put(__MODULE__, {called, now})
        now
    end
  end

  defp load_other(value) do
    cond do
      value =~ ~r/\\A-?\\d+\\z/ -> load(String.to_integer(value))
      match?({:ok, _}, Date.from_iso8601(value)) -> load(NaiveDateTime.new!(Date.from_iso8601!(value), ~T[00:00:00]))
      true -> :error
    end
  end

  defp utc(value) do
    %DateTime{microsecond: {microsecond, _}} = datetime = DateTime.shift_zone!(value, "Etc/UTC")
    %{datetime | microsecond: {div(microsecond, 1000) * 1000, 3}}
  end
end

defmodule App.PrismaDate do
  use Ecto.Type

  @impl true
  def type, do: :date

  @impl true
  def cast(%Date{} = value), do: {:ok, value}

  def cast(value) do
    case Ecto.Type.cast(:utc_datetime_usec, value) do
      {:ok, datetime} -> {:ok, DateTime.to_date(datetime)}
      _ -> Ecto.Type.cast(:date, value)
    end
  end

  @impl true
  def load(%Date{} = value), do: {:ok, value}
  def load(_), do: :error

  @impl true
  def dump(%Date{} = value), do: {:ok, value}
  def dump(_), do: :error

  @impl true
  def autogenerate, do: Date.utc_today()
end

defmodule App.PrismaTime do
  use Ecto.Type

  @impl true
  def type, do: :time_usec

  @impl true
  def cast(%Time{} = value), do: {:ok, milliseconds(value)}

  def cast(value) do
    instant = if is_binary(value) and value =~ ~r/\\A\\d{2}:/, do: "1970-01-01T" <> value, else: value

    case Ecto.Type.cast(:utc_datetime_usec, instant) do
      {:ok, datetime} -> {:ok, datetime |> DateTime.to_time() |> milliseconds()}
      _ -> with {:ok, time} <- Ecto.Type.cast(:time_usec, value), do: {:ok, milliseconds(time)}
    end
  end

  @impl true
  def load(%Time{} = value), do: {:ok, milliseconds(value)}
  def load(_), do: :error

  @impl true
  def dump(%Time{} = value), do: {:ok, milliseconds(value)}
  def dump(_), do: :error

  @impl true
  def autogenerate, do: milliseconds(Time.utc_now())

  defp milliseconds(%Time{microsecond: {microsecond, _}} = time) do
    %{time | microsecond: {div(microsecond, 1000) * 1000, 3}}
  end
end`
    expect(ectoDateTypes('App', 'postgresql', all)).toBe(code)
    expect(ectoDateTypes('App', 'mysql', all)).toBe(code)
  })
})

describe('relation doc comments', () => {
  it('writes the prose of a relation field above the association it becomes', () => {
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
    const { models: documented, enums: documentedEnums } = datamodelOf(dmmf)
    expect(ectoSchemas(documented, 'App', documented, documentedEnums)).toBe(`defmodule App.User do
  @moduledoc """
  A person.

  Second paragraph */ with \\\\\\\\ backslash.
  """

  use Ecto.Schema

  @primary_key false
  @timestamps_opts [type: App.PrismaDateTime, autogenerate: {App.PrismaDateTime, :autogenerate, []}]

  @type t :: %__MODULE__{
          id: integer(),
          name: String.t(),
          tone: atom(),
          inserted_at: DateTime.t(),
          posts: [App.Post.t()]
        }

  schema "User" do
    # The key.
    field(:id, :integer, primary_key: true)
    field(:name, :string)
    field(:tone, Ecto.Enum, values: [:CALM])
    # Their posts.
    has_many(:posts, App.Post, foreign_key: :author_id, references: :id)
    timestamps(inserted_at_source: :createdAt, updated_at: false)
  end
end

defmodule App.Post do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          author: App.User.t() | nil
        }

  schema "Post" do
    field(:id, :integer, primary_key: true)
    # Who wrote it.
    field(:author_id, :id, source: :authorId)
    # The author.
    belongs_to(:author, App.User, foreign_key: :author_id, define_field: false)
  end
end`)
  })
})

/** The datamodel of a schema, parsed by Prisma as a generator is handed it. */
function parsed(schema: string) {
  return datamodelOf(getDMMF({ datamodel: [['schema.prisma', schema]] }))
}

// Ecto.NoPrimaryKeyFieldError on every Repo.update and Repo.delete of Cal.com's CalVideoSettings.
describe('an @id that is also a foreign key', () => {
  it('is a field with primary_key: true beside its belongs_to', () => {
    const { models, enums, indexes } = parsed(`datasource db {
  provider = "postgresql"
}

model EventType {
  id       Int               @id @default(autoincrement())
  settings CalVideoSettings?
}

model CalVideoSettings {
  eventTypeId Int       @id
  eventType   EventType @relation(fields: [eventTypeId], references: [id], onDelete: Cascade)

  disableRecordingForOrganizer Boolean @default(false)
}
`)
    const settings = models.filter((model) => model.name === 'CalVideoSettings')

    expect(ectoSchemas(settings, 'App', models, enums, { provider: 'postgresql', indexes }))
      .toBe(`defmodule App.CalVideoSettings do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          event_type_id: integer(),
          disable_recording_for_organizer: boolean(),
          event_type: App.EventType.t() | nil
        }

  schema "CalVideoSettings" do
    field(:disable_recording_for_organizer, :boolean, default: false, source: :disableRecordingForOrganizer)
    field(:event_type_id, :id, primary_key: true, source: :eventTypeId)
    belongs_to(:event_type, App.EventType, foreign_key: :event_type_id, define_field: false)
  end
end`)
  })

  it('is one where its column has the name Ecto gives the field', () => {
    const { models } = parsed(`datasource db {
  provider = "postgresql"
}

model Team {
  id    Int        @id @default(autoincrement())
  email TeamEmail?
}

model TeamEmail {
  team_id Int    @id
  team    Team   @relation(fields: [team_id], references: [id])
  email   String
}
`)
    const email = models.filter((model) => model.name === 'TeamEmail')

    expect(ectoSchemas(email, 'App', models)).toBe(`defmodule App.TeamEmail do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          team_id: integer(),
          email: String.t(),
          team: App.Team.t() | nil
        }

  schema "TeamEmail" do
    field(:email, :string)
    field(:team_id, :id, primary_key: true)
    belongs_to(:team, App.Team, foreign_key: :team_id, define_field: false)
  end
end`)
  })
})

// Postgrex sends an inet column only from a %Postgrex.INET{}, where Prisma Client reads and writes
// the address as text.
describe('a String @db.Inet field', () => {
  const login = makeModel({
    name: 'Login',
    fields: [
      makeField({ name: 'id', type: 'Int', isId: true }),
      makeField({ name: 'ip', type: 'String', isRequired: false, nativeType: ['Inet', []] }),
    ],
  })

  it('is kept in PrismaInet, typed as the text of the address', () => {
    expect(ectoSchemas([login], 'App', [login])).toBe(`defmodule App.Login do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          ip: String.t() | nil
        }

  schema "Login" do
    field(:id, :integer, primary_key: true)
    field(:ip, App.PrismaInet)
  end
end`)
  })

  it('writes PrismaInet, which dumps the text as a Postgrex.INET and loads it back as text', () => {
    expect(ectoInetType('App')).toBe(`defmodule App.PrismaInet do
  use Ecto.Type

  @impl true
  def type, do: :inet

  @impl true
  def cast(value) when is_binary(value) do
    with {:ok, inet} <- parse(value), do: load(inet)
  end

  def cast(%{__struct__: Postgrex.INET} = inet) do
    with {:ok, text} <- load(inet), do: cast(text)
  end

  def cast(_), do: :error

  @impl true
  def load(%{__struct__: Postgrex.INET, address: address, netmask: netmask}) do
    case ntoa(address) do
      :error -> :error
      chars -> {:ok, text(chars, address, netmask)}
    end
  end

  def load(_), do: :error

  @impl true
  def dump(value) when is_binary(value), do: parse(value)

  def dump(%{__struct__: Postgrex.INET} = inet) do
    with {:ok, text} <- load(inet), do: parse(text)
  end

  def dump(_), do: :error

  defp parse(value) do
    case String.split(value, "/", parts: 2) do
      [address] ->
        address(address, nil)

      [address, netmask] ->
        if netmask =~ ~r/\\A(0|[1-9][0-9]*)\\z/,
          do: address(address, String.to_integer(netmask)),
          else: :error
    end
  end

  defp address(text, netmask) do
    with true <- String.valid?(text),
         false <- String.contains?(text, "%"),
         {:ok, address} <- :inet.parse_strict_address(String.to_charlist(text)),
         true <- netmask == nil or netmask in 0..host_bits(address) do
      {:ok, %{__struct__: Postgrex.INET, address: address, netmask: netmask}}
    else
      _ -> :error
    end
  end

  defp ntoa({0, 0, 0, 0, 0, 0, 0, word}) when word in 2..0xFFFF,
    do: "::" <> String.downcase(Integer.to_string(word, 16))

  defp ntoa(address) do
    case :inet.ntoa(address) do
      {:error, _} -> :error
      chars -> to_string(chars)
    end
  end

  defp text(text, address, netmask) do
    if netmask in [nil, host_bits(address)], do: text, else: "#{text}/#{netmask}"
  end

  defp host_bits(address) when tuple_size(address) == 4, do: 32
  defp host_bits(_), do: 128
end`)
  })

  it('types a foreign key to an inet column as PrismaInet', () => {
    const device = makeModel({
      name: 'Device',
      fields: [
        makeField({ name: 'ip', type: 'String', isId: true, nativeType: ['Inet', []] }),
        makeField({
          name: 'pings',
          type: 'Ping',
          kind: 'object',
          isList: true,
          relationName: 'DeviceToPing',
        }),
      ],
    })
    const ping = makeModel({
      name: 'Ping',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'deviceIp', type: 'String', nativeType: ['Inet', []], isReadOnly: true }),
        makeField({
          name: 'device',
          type: 'Device',
          kind: 'object',
          relationName: 'DeviceToPing',
          relationFromFields: ['deviceIp'],
          relationToFields: ['ip'],
        }),
      ],
    })
    expect(ectoSchemas([ping], 'App', [device, ping])).toBe(`defmodule App.Ping do
  use Ecto.Schema

  @primary_key false

  @type t :: %__MODULE__{
          id: integer(),
          device: App.Device.t() | nil
        }

  schema "Ping" do
    field(:id, :integer, primary_key: true)
    field(:device_ip, App.PrismaInet, source: :deviceIp)
    belongs_to(:device, App.Device, foreign_key: :device_ip, define_field: false, type: App.PrismaInet, references: :ip)
  end
end`)
  })

  it('names a model whose module is PrismaInet where the schema has an inet field', () => {
    const named = makeModel({ ...login, name: 'PrismaInet' })
    const plain = makeModel({
      name: 'PrismaInet',
      fields: [makeField({ name: 'id', type: 'Int', isId: true })],
    })
    expect([ectoProblems([named]), ectoProblems([plain])]).toStrictEqual([
      [
        'model PrismaInet: its module is the one the generator writes to keep an inet address in; rename the model, or @@map it to its table under another name',
      ],
      [],
    ])
  })
})
