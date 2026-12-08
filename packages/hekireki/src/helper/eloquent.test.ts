import type { DMMF } from '@prisma/generator-helper'
import { describe, expect, it } from 'vite-plus/test'

import {
  eloquentBytesCast,
  eloquentCompositeKeyBuilder,
  eloquentCompositeKeyCollection,
  eloquentDateCast,
  eloquentDateListCast,
  eloquentDatesTrait,
  eloquentDecimalCast,
  eloquentKeyBuilder,
  eloquentQueryBuilder,
  eloquentTimeCast,
  eloquentEnum,
  eloquentModels,
  eloquentProblems,
  eloquentSupportFiles,
  prismaTypeToEloquentCast,
} from './eloquent.js'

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

describe('prismaTypeToEloquentCast', () => {
  it.each([
    ['Int', 'integer'],
    ['BigInt', 'integer'],
    ['Float', 'float'],
    ['Boolean', 'boolean'],
    ['DateTime', 'datetime'],
    ['Json', 'array'],
    ['String', null],
    ['Decimal', null],
    ['Bytes', null],
  ])('maps %s to %s', (prismaType, expected) => {
    expect(prismaTypeToEloquentCast(prismaType)).toBe(expected)
  })
})

describe('eloquentEnum', () => {
  it('generates a string-backed PHP enum', () => {
    const enumDef: DMMF.DatamodelEnum = {
      name: 'Role',
      values: [
        { name: 'ADMIN', dbName: null },
        { name: 'USER', dbName: null },
      ],
      dbName: null,
    }

    expect(eloquentEnum(enumDef, 'App\\Models')).toBe(`<?php

namespace App\\Models;

enum Role: string
{
    case ADMIN = 'ADMIN';
    case USER = 'USER';
}`)
  })

  it('uses @map database names as enum case values', () => {
    const enumDef: DMMF.DatamodelEnum = {
      name: 'Status',
      values: [
        { name: 'ACTIVE', dbName: 'active' },
        { name: 'INACTIVE', dbName: 'inactive' },
      ],
      dbName: null,
    }

    expect(eloquentEnum(enumDef, 'App\\Models')).toBe(`<?php

namespace App\\Models;

enum Status: string
{
    case ACTIVE = 'active';
    case INACTIVE = 'inactive';
}`)
  })
})

describe('eloquentModels', () => {
  it('generates hasMany and belongsTo for a one-to-many relation with uuid primary key', () => {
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

    expect(eloquentModels([user], 'App\\Models', [user, post])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class User extends Model
{
    use HasVersion4Uuids;

    protected $table = 'User';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'name',
    ];

    public function posts(): HasMany
    {
        return $this->hasMany(Post::class, 'userId');
    }
}`)

    expect(eloquentModels([post], 'App\\Models', [user, post])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class Post extends Model
{
    use HasVersion4Uuids;

    protected $table = 'Post';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'title',
        'userId',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'userId');
    }
}`)
  })

  it('keeps default incrementing behavior for autoincrement Int primary key', () => {
    const user = makeModel({
      name: 'User',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'autoincrement', args: [] },
        }),
        makeField({ name: 'name', type: 'String' }),
      ],
    })

    expect(eloquentModels([user], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class User extends Model
{
    protected $table = 'User';

    public $timestamps = false;

    protected $fillable = [
        'name',
    ];
}`)
  })

  it('generates timestamp constants for createdAt/updatedAt column names', () => {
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

    expect(eloquentModels([agent], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;

class Agent extends Model
{
    use HasVersion4Uuids;
    use PrismaDates;

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = 'updatedAt';

    protected $table = 'Agent';

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'name',
    ];
}`)
  })

  it('emits no timestamp configuration for default created_at/updated_at column names', () => {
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
          name: 'created_at',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'updated_at', type: 'DateTime', isUpdatedAt: true }),
      ],
    })

    expect(eloquentModels([agent], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;

class Agent extends Model
{
    use HasVersion4Uuids;
    use PrismaDates;

    protected $table = 'Agent';

    protected $keyType = 'string';

    public $incrementing = false;
}`)
  })

  it('sets UPDATED_AT to null when only a created timestamp exists', () => {
    const log = makeModel({
      name: 'Log',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
      ],
    })

    expect(eloquentModels([log], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;

class Log extends Model
{
    use HasVersion4Uuids;
    use PrismaDates;

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = null;

    protected $table = 'Log';

    protected $keyType = 'string';

    public $incrementing = false;
}`)
  })

  it('generates casts for boolean, integer, float, datetime, json, and list fields', () => {
    const mission = makeModel({
      name: 'Mission',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'name', type: 'String' }),
        makeField({ name: 'priority', type: 'Int' }),
        makeField({ name: 'score', type: 'Float' }),
        makeField({ name: 'completed', type: 'Boolean' }),
        makeField({ name: 'startedAt', type: 'DateTime' }),
        makeField({ name: 'metadata', type: 'Json' }),
        makeField({ name: 'tags', type: 'String', isList: true }),
      ],
    })

    expect(eloquentModels([mission], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;

class Mission extends Model
{
    use HasVersion4Uuids;
    use PrismaDates;

    protected $table = 'Mission';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'name',
        'priority',
        'score',
        'completed',
        'startedAt',
        'metadata',
        'tags',
    ];

    protected $casts = [
        'priority' => 'integer',
        'score' => 'float',
        'completed' => 'boolean',
        'startedAt' => 'datetime',
        'metadata' => 'array',
    ];
}`)
  })

  it('casts enum fields to the generated enum class', () => {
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

    expect(eloquentModels([user], 'App\\Models', [user], enums)).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;

class User extends Model
{
    use HasVersion4Uuids;

    protected $table = 'User';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'role',
    ];

    protected $casts = [
        'role' => Role::class,
    ];
}`)
  })

  it('keeps a composite key out of $primaryKey, and takes it as an array of its columns to find, destroy, save, select or delete', () => {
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

    expect(eloquentModels([like], 'App\\Models', [like, user])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class Like extends Model
{
    const KEY_COLUMNS = ['userId', 'postId'];

    protected $table = 'Like';

    protected $primaryKey = null;

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'userId',
        'postId',
    ];

    public function getKey()
    {
        $key = [];
        foreach (static::KEY_COLUMNS as $column) {
            $key[$column] = $this->getAttribute($column);
        }

        return $key;
    }

    public function newEloquentBuilder($query)
    {
        return new CompositeKeyBuilder($query);
    }

    public function newCollection(array $models = [])
    {
        return new CompositeKeyCollection($models);
    }

    public static function destroy($ids)
    {
        $count = 0;
        foreach ((new static())->newQuery()->whereKey(func_num_args() > 1 ? func_get_args() : $ids)->get() as $model) {
            if ($model->delete()) {
                $count++;
            }
        }

        return $count;
    }

    protected function setKeysForSaveQuery($query)
    {
        foreach (static::KEY_COLUMNS as $column) {
            $query->where($column, '=', $this->original[$column] ?? $this->getAttribute($column));
        }

        return $query;
    }

    protected function setKeysForSelectQuery($query)
    {
        foreach (static::KEY_COLUMNS as $column) {
            $query->where($column, '=', $this->original[$column] ?? $this->getAttribute($column));
        }

        return $query;
    }

    public function delete()
    {
        $this->mergeAttributesFromCachedCasts();

        if (! $this->exists) {
            return null;
        }

        if ($this->fireModelEvent('deleting') === false) {
            return false;
        }

        $this->touchOwners();
        $this->performDeleteOnModel();
        $this->fireModelEvent('deleted', false);

        return true;
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'userId');
    }
}`)
  })

  it('generates belongsToMany for an implicit many-to-many relation', () => {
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

    expect(eloquentModels([post], 'App\\Models', [post, tag])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsToMany;

class Post extends Model
{
    use HasVersion4Uuids;

    protected $table = 'Post';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    public function tags(): BelongsToMany
    {
        return $this->belongsToMany(Tag::class, '_PostToTag', 'A', 'B');
    }
}`)

    expect(eloquentModels([tag], 'App\\Models', [post, tag])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsToMany;

class Tag extends Model
{
    use HasVersion4Uuids;

    protected $table = 'Tag';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    public function posts(): BelongsToMany
    {
        return $this->belongsToMany(Post::class, '_PostToTag', 'B', 'A');
    }
}`)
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

    expect(eloquentModels([tag], 'App\\Models', [post, tag])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsToMany;

class Tag extends Model
{
    use HasVersion4Uuids;

    protected $table = 'Tag';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    public function posts(): BelongsToMany
    {
        return $this->belongsToMany(Post::class, '_PostTags', 'B', 'A');
    }
}`)
  })

  it('uses @map and @@map database names for table, primary key, and foreign key', () => {
    const user = makeModel({
      name: 'User',
      dbName: 'users',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          dbName: 'user_id',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({ name: 'displayName', type: 'String', dbName: 'display_name' }),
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
        makeField({ name: 'userId', type: 'String', dbName: 'author_id', isReadOnly: true }),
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

    expect(eloquentModels([user], 'App\\Models', [user, post])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class User extends Model
{
    use HasVersion4Uuids;

    protected $table = 'users';

    protected $primaryKey = 'user_id';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'display_name',
    ];

    public function posts(): HasMany
    {
        return $this->hasMany(Post::class, 'author_id');
    }
}`)

    expect(eloquentModels([post], 'App\\Models', [user, post])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class Post extends Model
{
    use HasVersion4Uuids;

    protected $table = 'posts';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'author_id',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'author_id');
    }
}`)
  })

  it('generates two belongsTo for a self-referencing relation', () => {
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

    expect(eloquentModels([follow], 'App\\Models', [user, follow])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class Follow extends Model
{
    use HasVersion4Uuids;

    protected $table = 'Follow';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'followerId',
        'followingId',
    ];

    public function follower(): BelongsTo
    {
        return $this->belongsTo(User::class, 'followerId');
    }

    public function following(): BelongsTo
    {
        return $this->belongsTo(User::class, 'followingId');
    }
}`)

    expect(eloquentModels([user], 'App\\Models', [user, follow])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class User extends Model
{
    use HasVersion4Uuids;

    protected $table = 'User';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    public function followers(): HasMany
    {
        return $this->hasMany(Follow::class, 'followingId');
    }

    public function following(): HasMany
    {
        return $this->hasMany(Follow::class, 'followerId');
    }
}`)
  })

  it('sets CREATED_AT to null when only an updated timestamp exists', () => {
    const revision = makeModel({
      name: 'Revision',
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

    expect(eloquentModels([revision], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;

class Revision extends Model
{
    use HasVersion4Uuids;
    use PrismaDates;

    const CREATED_AT = null;
    const UPDATED_AT = 'updatedAt';

    protected $table = 'Revision';

    protected $keyType = 'string';

    public $incrementing = false;
}`)
  })

  it('detects updatedAt via isUpdatedAt on a non-conventional column name', () => {
    const document = makeModel({
      name: 'Document',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'uuid', args: [4] },
        }),
        makeField({
          name: 'createdAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
        makeField({ name: 'revisedAt', type: 'DateTime', isUpdatedAt: true }),
      ],
    })

    expect(eloquentModels([document], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;

class Document extends Model
{
    use HasVersion4Uuids;
    use PrismaDates;

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = 'revisedAt';

    protected $table = 'Document';

    protected $keyType = 'string';

    public $incrementing = false;
}`)
  })

  it('reads back a key the database makes where the insert returns it', () => {
    const blob = makeModel({
      name: 'Blob',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'dbgenerated', args: ['gen_random_uuid()'] },
          nativeType: ['Uuid', []],
        }),
        makeField({ name: 'filename', type: 'String' }),
      ],
    })

    expect(eloquentModels([blob], 'App\\Models', undefined, undefined, { provider: 'postgresql' }))
      .toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Blob extends Model
{
    protected $table = 'Blob';

    protected $keyType = 'string';

    public $timestamps = false;

    protected $fillable = [
        'id',
        'filename',
    ];
}`)
    expect(eloquentModels([blob], 'App\\Models', undefined, undefined, { provider: 'cockroachdb' }))
      .toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Blob extends Model
{
    protected $table = 'Blob';

    protected $keyType = 'string';

    public $timestamps = false;

    protected $fillable = [
        'id',
        'filename',
    ];
}`)
    expect(eloquentModels([blob], 'App\\Models', undefined, undefined, { provider: 'mysql' }))
      .toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Blob extends Model
{
    protected $table = 'Blob';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
        'filename',
    ];
}`)
  })

  it('reads back an Int key the database makes where the insert returns it', () => {
    const counter = makeModel({
      name: 'Counter',
      fields: [
        makeField({
          name: 'id',
          type: 'Int',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'dbgenerated', args: ["nextval('counter_seq'::regclass)"] },
        }),
      ],
    })

    expect(
      eloquentModels([counter], 'App\\Models', undefined, undefined, { provider: 'postgresql' }),
    ).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Counter extends Model
{
    protected $table = 'Counter';

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];
}`)
    expect(eloquentModels([counter], 'App\\Models', undefined, undefined, { provider: 'mysql' }))
      .toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Counter extends Model
{
    protected $table = 'Counter';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];
}`)
  })

  it('reads back a sequence() key on CockroachDB, which the insert returns', () => {
    const counter = makeModel({
      name: 'Counter',
      fields: [
        makeField({
          name: 'id',
          type: 'BigInt',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'sequence', args: [] },
        }),
      ],
    })

    expect(
      eloquentModels([counter], 'App\\Models', undefined, undefined, { provider: 'cockroachdb' }),
    ).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Counter extends Model
{
    protected $table = 'Counter';

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];
}`)
    expect(
      eloquentModels([counter], 'App\\Models', undefined, undefined, { provider: 'postgresql' }),
    ).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Counter extends Model
{
    protected $table = 'Counter';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];
}`)
  })

  // PostgresProcessor::processInsertGetId() makes a returned key that reads as a number an
  // integer ('00000042' → 42): a text key is read back by the model's own insertAndSetId().
  it.each([
    ["lpad(nextval('ticket_seq')::text, 8, '0')"],
    ['gen_random_uuid()'],
    ["'w-' || gen_random_uuid()::text"],
  ])('reads back a text key the database makes (%s) without the integer cast', (expression) => {
    const ticket = makeModel({
      name: 'Ticket',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'dbgenerated', args: [expression] },
        }),
      ],
    })

    const expected = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Builder;
use Illuminate\\Database\\Eloquent\\Model;

class Ticket extends Model
{
    protected $table = 'Ticket';

    protected $keyType = 'string';

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];

    protected function insertAndSetId(Builder $query, $attributes)
    {
        $base = $query->getQuery();
        $base->applyBeforeQueryCallbacks();
        $connection = $base->getConnection();
        $connection->recordsHaveBeenModified();
        $keyName = $this->getKeyName();
        $row = $connection->selectFromWriteConnection(
            $base->getGrammar()->compileInsertGetId($base, $attributes, $keyName),
            $base->cleanBindings($attributes),
        )[0];
        $this->setAttribute($keyName, is_object($row) ? $row->{$keyName} : $row[$keyName]);
    }
}`
    expect(
      eloquentModels([ticket], 'App\\Models', undefined, undefined, { provider: 'postgresql' }),
    ).toBe(expected)
    expect(
      eloquentModels([ticket], 'App\\Models', undefined, undefined, { provider: 'cockroachdb' }),
    ).toBe(expected)
    // MySQL, SQLite and SQL Server have no `returning`: the key stays the caller's.
    expect(eloquentModels([ticket], 'App\\Models', undefined, undefined, { provider: 'mysql' }))
      .toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Ticket extends Model
{
    protected $table = 'Ticket';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];
}`)
  })

  it('keeps incrementing false for a non-autoincrement Int primary key', () => {
    const counter = makeModel({
      name: 'Counter',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'value', type: 'Int' }),
      ],
    })

    expect(eloquentModels([counter], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Counter extends Model
{
    protected $table = 'Counter';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
        'value',
    ];

    protected $casts = [
        'value' => 'integer',
    ];
}`)
  })

  // Eloquent eager loads with whereIntegerInRaw, casting each key with (int), unless the key type
  // is 'string': `(int) 'ADMIN'` is 0, so no users of a role keyed by an enum would load. With
  // 'string', whereKey() casts the key with (string), which a backed enum refuses, so the model
  // queries through PrismaKeyBuilder.
  it('declares an enum key a string and queries it through PrismaKeyBuilder', () => {
    const role = makeModel({
      name: 'Role',
      fields: [makeField({ name: 'code', type: 'RoleCode', kind: 'enum', isId: true })],
    })
    const enums = [{ name: 'RoleCode', values: [{ name: 'ADMIN', dbName: null }], dbName: null }]
    expect(eloquentModels([role], 'App\\Models', [role], enums)).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Role extends Model
{
    protected $table = 'Role';

    protected $primaryKey = 'code';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'code',
    ];

    public function newEloquentBuilder($query)
    {
        return new PrismaKeyBuilder($query);
    }
}`)
    expect(eloquentSupportFiles([role], 'App\\Models')).toStrictEqual([
      { fileName: 'PrismaKeyBuilder.php', code: eloquentKeyBuilder('App\\Models') },
    ])
    expect(eloquentKeyBuilder('App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Support\\Arrayable;
use Illuminate\\Database\\Eloquent\\Builder;
use Illuminate\\Database\\Eloquent\\Model;

class PrismaKeyBuilder extends Builder
{
    public function findOrFail($id, $columns = ['*'])
    {
        return parent::findOrFail($this->keyValue($id), $columns);
    }

    public function whereKey($id)
    {
        return parent::whereKey($this->keyValue($id));
    }

    public function whereKeyNot($id)
    {
        return parent::whereKeyNot($this->keyValue($id));
    }

    protected function keyValue(mixed $id): mixed
    {
        $id = $id instanceof Model ? $id->getKey() : $id;
        $id = $id instanceof Arrayable ? $id->toArray() : $id;

        return is_array($id) ? array_map($this->query->castBinding(...), $id) : $this->query->castBinding($id);
    }
}`)
  })

  // A DateTime key is 'string', so that eager loading binds it as it is rather than through (int),
  // and cast as the foreign key that names it is, so that the two match: with no cast, the key is
  // the text the driver hands over, and the foreign key a Carbon. getKey() is the date as the model
  // writes it, and whereKey() binds a date as PrismaQueryBuilder does, through PrismaKeyBuilder,
  // where Eloquent's would cast it with (string) to `Y-m-d H:i:s` in its own time zone.
  // A DateTime key of a model with a many-to-many is left to Eloquent, as is a @db.Date or @db.Time
  // one: a join table hands the key over in each driver's own form, and a date or a time of day is
  // no instant to write in Prisma's form.
  const belongsToMany = {
    use: '\nuse Illuminate\\Database\\Eloquent\\Relations\\BelongsToMany;',
    slot: `

    public function tags(): BelongsToMany
    {
        return $this->belongsToMany(Tag::class, '_SlotToTag', 'A', 'B');
    }`,
    tag: `

    public function slots(): BelongsToMany
    {
        return $this->belongsToMany(Slot::class, '_SlotToTag', 'B', 'A');
    }`,
  }
  const none = { use: '', slot: '', tag: '' }
  it.each([
    [
      'of a model with a many-to-many',
      makeField({ name: 'at', type: 'DateTime', isId: true }),
      [
        makeField({
          name: 'tags',
          type: 'Tag',
          kind: 'object',
          isList: true,
          relationName: 'SlotToTag',
        }),
      ],
      belongsToMany,
    ],
    [
      'on a @db.Date',
      makeField({ name: 'at', type: 'DateTime', isId: true, nativeType: ['Date', []] }),
      [],
      none,
    ],
    [
      'on a @db.Time',
      makeField({ name: 'at', type: 'DateTime', isId: true, nativeType: ['Time', ['3']] }),
      [],
      none,
    ],
  ])('leaves a DateTime key %s to Eloquent', (_, key, relations, many) => {
    const slot = makeModel({ name: 'Slot', fields: [key, ...relations] })
    const tag = makeModel({
      name: 'Tag',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'slots',
          type: 'Slot',
          kind: 'object',
          isList: true,
          relationName: 'SlotToTag',
        }),
      ],
    })
    expect(eloquentModels([slot, tag], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;${many.use}

class Slot extends Model
{
    use PrismaDates;

    protected $table = 'Slot';

    protected $primaryKey = 'at';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'at',
    ];${many.slot}
}

<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;${many.use}

class Tag extends Model
{
    protected $table = 'Tag';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];${many.tag}
}`)
  })

  it('declares a DateTime key a string, casts it, and queries it through PrismaKeyBuilder', () => {
    const event = makeModel({
      name: 'Event',
      fields: [
        makeField({ name: 'at', type: 'DateTime', isId: true }),
        makeField({
          name: 'tickets',
          type: 'Ticket',
          kind: 'object',
          isList: true,
          relationName: 'EventToTicket',
        }),
      ],
    })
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
        makeField({ name: 'eventAt', type: 'DateTime' }),
        makeField({
          name: 'event',
          type: 'Event',
          kind: 'object',
          relationName: 'EventToTicket',
          relationFromFields: ['eventAt'],
          relationToFields: ['at'],
        }),
      ],
    })
    expect(eloquentModels([event, ticket], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class Event extends Model
{
    use PrismaDates;

    protected $table = 'Event';

    protected $primaryKey = 'at';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'at',
    ];

    protected $casts = [
        'at' => 'datetime',
    ];

    public function getKey()
    {
        return $this->fromDateTime(parent::getKey());
    }

    public function getRouteKey()
    {
        return $this->getRouteKeyName() === $this->getKeyName() ? $this->getKey() : parent::getRouteKey();
    }

    public function newEloquentBuilder($query)
    {
        return new PrismaKeyBuilder($query);
    }

    public function tickets(): HasMany
    {
        return $this->hasMany(Ticket::class, 'eventAt');
    }
}

<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class Ticket extends Model
{
    use PrismaDates;

    protected $table = 'Ticket';

    public $timestamps = false;

    protected $fillable = [
        'eventAt',
    ];

    protected $casts = [
        'eventAt' => 'datetime',
    ];

    public function event(): BelongsTo
    {
        return $this->belongsTo(Event::class, 'eventAt');
    }
}`)
    expect(
      eloquentSupportFiles([event, ticket], 'App\\Models').map((file) => file.fileName),
    ).toStrictEqual(['PrismaDates.php', 'PrismaQueryBuilder.php', 'PrismaKeyBuilder.php'])
  })

  // A Decimal key is 'string' and cast as the foreign key that names it is, as a DateTime key is:
  // with no cast, SQLite hands a decimal over as a float, PostgreSQL and MySQL as text padded to its
  // scale, and none of them is the string AsDecimal reads. Eloquent's whereKey() casts a decimal
  // with (string), the text PDO binds it as, so the model needs no builder of its own.
  it.each([['Decimal', 'AsDecimal::class', ['AsDecimal.php']]])(
    'declares a %s key a string and casts it',
    (type, cast, support) => {
      const model = makeModel({ name: 'K', fields: [makeField({ name: 'id', type, isId: true })] })
      expect(eloquentModels([model], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class K extends Model
{
    protected $table = 'K';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];

    protected $casts = [
        'id' => ${cast},
    ];
}`)
      expect(
        eloquentSupportFiles([model], 'App\\Models').map((file) => file.fileName),
      ).toStrictEqual(support)
    },
  )

  // An Int or BigInt key keeps Eloquent's 'int'. A Bytes key does too: eager loading binds it in
  // the related model's query, as text, which SQLite never finds equal to a BLOB. So does a Float
  // key: Eloquent's collections key their models by getKey(), and PHP makes a float an int as an
  // array key, so a collection would hold one of the models keyed 1.25 and 1.5.
  it.each([
    ['Int', []],
    ['BigInt', []],
    ['Bytes', ['AsBytes.php']],
    ['Float', []],
  ])('leaves the key type of a %s key to Eloquent', (type, support) => {
    const model = makeModel({ name: 'K', fields: [makeField({ name: 'id', type, isId: true })] })
    expect(eloquentModels([model], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class K extends Model
{
    protected $table = 'K';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
    ];
}`)
    expect(eloquentSupportFiles([model], 'App\\Models').map((file) => file.fileName)).toStrictEqual(
      support,
    )
  })

  it('generates hasOne for a one-to-one relation', () => {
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

    expect(eloquentModels([user], 'App\\Models', [user, profile])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasVersion4Uuids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasOne;

class User extends Model
{
    use HasVersion4Uuids;

    protected $table = 'User';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    public function profile(): HasOne
    {
        return $this->hasOne(Profile::class, 'userId');
    }
}`)
  })
})

describe('uuid v7 primary key', () => {
  it('uses the HasUuids trait for uuid(7) primary keys', () => {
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

    expect(eloquentModels([event], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasUuids;
use Illuminate\\Database\\Eloquent\\Model;

class Event extends Model
{
    use HasUuids;

    protected $table = 'Event';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'name',
    ];
}`)
  })
})

describe('ulid primary key', () => {
  it('uses the HasUlids trait for ulid() primary keys, making them upper case as Prisma Client does', () => {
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

    expect(eloquentModels([ticket], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasUlids;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Support\\Str;

class Ticket extends Model
{
    use HasUlids;

    protected $table = 'Ticket';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'label',
    ];

    public function newUniqueId()
    {
        return (string) Str::ulid();
    }
}`)
  })
})

describe('what examples/eloquent found', () => {
  const autoincrementId = makeField({
    name: 'id',
    type: 'Int',
    isId: true,
    hasDefaultValue: true,
    default: { name: 'autoincrement', args: [] },
  })

  it('quotes an enum value PHP would read as the end of the string', () => {
    const mood: DMMF.DatamodelEnum = {
      name: 'Mood',
      dbName: null,
      values: [
        { name: 'FINE', dbName: "it's fine" },
        { name: 'ESCAPED', dbName: 'back\\slash\\' },
      ],
    }

    expect(eloquentEnum(mood, 'App\\Models')).toBe(`<?php

namespace App\\Models;

enum Mood: string
{
    case FINE = 'it\\'s fine';
    case ESCAPED = 'back\\\\slash\\\\';
}`)
  })

  it('reads a self relation whose list side comes first as a hasMany, and a self many-to-many by field name', () => {
    const category = makeModel({
      name: 'Category',
      fields: [
        autoincrementId,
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
        makeField({
          name: 'following',
          type: 'Category',
          kind: 'object',
          isList: true,
          relationName: 'Follows',
        }),
        makeField({
          name: 'followers',
          type: 'Category',
          kind: 'object',
          isList: true,
          relationName: 'Follows',
        }),
      ],
    })

    const result = eloquentModels([category], 'App\\Models')
    // Of the two fields, `followers` sorts first: its own key is in A.
    expect(result).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsToMany;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class Category extends Model
{
    protected $table = 'Category';

    public $timestamps = false;

    protected $fillable = [
        'parentId',
    ];

    protected $casts = [
        'parentId' => 'integer',
    ];

    public function parent(): BelongsTo
    {
        return $this->belongsTo(Category::class, 'parentId');
    }

    public function children(): HasMany
    {
        return $this->hasMany(Category::class, 'parentId');
    }

    public function following(): BelongsToMany
    {
        return $this->belongsToMany(Category::class, '_Follows', 'B', 'A');
    }

    public function followers(): BelongsToMany
    {
        return $this->belongsToMany(Category::class, '_Follows', 'A', 'B');
    }
}`)
  })

  it('puts the literal defaults on a new model, as the database holds them', () => {
    const role: DMMF.DatamodelEnum = {
      name: 'Role',
      dbName: null,
      values: [{ name: 'CUSTOMER', dbName: 'customer' }],
    }
    const model = makeModel({
      name: 'Product',
      fields: [
        autoincrementId,
        makeField({ name: 'weight', type: 'Float', hasDefaultValue: true, default: 0 }),
        makeField({ name: 'stock', type: 'Int', hasDefaultValue: true, default: -1 }),
        makeField({ name: 'price', type: 'Decimal', hasDefaultValue: true, default: 1.5 }),
        makeField({
          name: 'big',
          type: 'BigInt',
          hasDefaultValue: true,
          default: '9007199254740993',
        }),
        makeField({ name: 'active', type: 'Boolean', hasDefaultValue: true, default: true }),
        makeField({
          name: 'label',
          type: 'String',
          hasDefaultValue: true,
          default: 'it\'s "quoted" \\ back',
        }),
        makeField({
          name: 'releasedAt',
          type: 'DateTime',
          dbName: 'released_at',
          hasDefaultValue: true,
          default: '2020-01-01T00:00:00.000Z',
        }),
        makeField({
          name: 'role',
          type: 'Role',
          kind: 'enum',
          hasDefaultValue: true,
          default: 'CUSTOMER',
        }),
        makeField({
          name: 'seenAt',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
      ],
    })

    expect(eloquentModels([model], 'App\\Models', undefined, [role])).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Product extends Model
{
    use PrismaDates;

    protected $table = 'Product';

    public $timestamps = false;

    protected $fillable = [
        'weight',
        'stock',
        'price',
        'big',
        'active',
        'label',
        'released_at',
        'role',
        'seenAt',
    ];

    protected $attributes = [
        'weight' => 0.0,
        'stock' => -1,
        'price' => '1.5',
        'big' => 9007199254740993,
        'active' => true,
        'label' => 'it\\'s "quoted" \\\\ back',
        'released_at' => '2020-01-01 00:00:00.000',
        'role' => 'customer',
    ];

    protected $casts = [
        'weight' => 'float',
        'stock' => 'integer',
        'price' => AsDecimal::class,
        'big' => 'integer',
        'active' => 'boolean',
        'released_at' => 'datetime',
        'role' => Role::class,
        'seenAt' => 'datetime',
    ];

    public function save(array $options = [])
    {
        if (! $this->exists) {
            if (! array_key_exists('seenAt', $this->attributes)) {
                $this->setAttribute('seenAt', $this->freshTimestamp());
            }
        }

        return parent::save($options);
    }
}`)
  })

  it('lets a key nothing generates be given through create()', () => {
    const model = makeModel({
      name: 'Coupon',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'cuid', args: [1] },
        }),
        makeField({ name: 'code', type: 'String' }),
      ],
    })

    expect(eloquentModels([model], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Coupon extends Model
{
    protected $table = 'Coupon';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'id',
        'code',
    ];
}`)
  })

  it('renames the one case name PHP keeps for itself, and keeps its value', () => {
    const kind: DMMF.DatamodelEnum = {
      name: 'Kind',
      dbName: null,
      values: [
        { name: 'CLASS', dbName: null },
        { name: 'STATIC', dbName: null },
      ],
    }

    expect(eloquentEnum(kind, 'App\\Models')).toBe(`<?php

namespace App\\Models;

enum Kind: string
{
    case CLASS_ = 'CLASS';
    case STATIC = 'STATIC';
}`)
  })

  it('casts Bytes through AsBytes, which binds a stream so the column holds a BLOB', () => {
    const model = makeModel({
      name: 'Profile',
      fields: [autoincrementId, makeField({ name: 'avatar', type: 'Bytes', isRequired: false })],
    })

    expect(eloquentModels([model], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Profile extends Model
{
    protected $table = 'Profile';

    public $timestamps = false;

    protected $fillable = [
        'avatar',
    ];

    protected $casts = [
        'avatar' => AsBytes::class,
    ];
}`)
    expect(eloquentBytesCast('App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Database\\Eloquent\\CastsAttributes;
use Illuminate\\Contracts\\Database\\Eloquent\\SerializesCastableAttributes;
use Illuminate\\Database\\Eloquent\\Model;

class AsBytes implements CastsAttributes, SerializesCastableAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if (is_resource($value)) {
            rewind($value);

            return stream_get_contents($value);
        }

        return $value;
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): mixed
    {
        if ($value === null || is_resource($value)) {
            return $value;
        }
        $stream = fopen('php://memory', 'r+b');
        fwrite($stream, (string) $value);
        rewind($stream);

        return $stream;
    }

    public function serialize(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        return $value === null ? null : base64_encode($value);
    }
}`)
  })

  it('writes no documentation of its own beside the tags that carry a type', () => {
    const prose = [
      eloquentBytesCast('App\\Models'),
      eloquentDecimalCast('App\\Models'),
      eloquentCompositeKeyBuilder('App\\Models'),
      eloquentCompositeKeyCollection('App\\Models'),
      eloquentKeyBuilder('App\\Models'),
      eloquentDatesTrait('App\\Models', 'postgresql'),
      eloquentQueryBuilder('App\\Models', 'postgresql'),
      eloquentDateCast('App\\Models'),
      eloquentTimeCast('App\\Models', 'postgresql'),
      eloquentDateListCast('App\\Models'),
    ]
      .flatMap((code) => code.split('\n'))
      .filter((line) => /^\s*(?:\/\/|\*(?! @|\/))/u.test(line))
    expect(prose).toStrictEqual([])
  })

  it('writes a DateTime as Prisma Client does, in UTC with milliseconds, a default included', () => {
    const model = makeModel({
      name: 'Event',
      fields: [
        autoincrementId,
        makeField({
          name: 'at',
          type: 'DateTime',
          hasDefaultValue: true,
          default: '2020-01-01T00:00:00Z',
        }),
      ],
    })

    const sqlite = eloquentModels([model], 'App\\Models', undefined, undefined, {
      provider: 'sqlite',
    })
    expect(sqlite).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Event extends Model
{
    use PrismaDates;

    protected $table = 'Event';

    public $timestamps = false;

    protected $fillable = [
        'at',
    ];

    protected $attributes = [
        'at' => '2020-01-01T00:00:00.000+00:00',
    ];

    protected $casts = [
        'at' => 'datetime',
    ];
}`)
    const postgres = eloquentModels([model], 'App\\Models', undefined, undefined, {
      provider: 'postgresql',
    })
    expect(postgres).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Event extends Model
{
    use PrismaDates;

    protected $table = 'Event';

    public $timestamps = false;

    protected $fillable = [
        'at',
    ];

    protected $attributes = [
        'at' => '2020-01-01 00:00:00.000+00:00',
    ];

    protected $casts = [
        'at' => 'datetime',
    ];
}`)
    const mysql = eloquentModels([model], 'App\\Models', undefined, undefined, {
      provider: 'mysql',
    })
    expect(mysql).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Event extends Model
{
    use PrismaDates;

    protected $table = 'Event';

    public $timestamps = false;

    protected $fillable = [
        'at',
    ];

    protected $attributes = [
        'at' => '2020-01-01 00:00:00.000',
    ];

    protected $casts = [
        'at' => 'datetime',
    ];
}`)

    const [trait, builder] = eloquentSupportFiles([model], 'App\\Models', 'sqlite')
    expect(trait?.fileName).toBe('PrismaDates.php')
    expect(trait?.code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Support\\Facades\\Date;

trait PrismaDates
{
    public function fromDateTime($value)
    {
        return empty($value) ? $value : parent::asDateTime($value)->setTimezone('UTC')->format(PrismaQueryBuilder::DATE_FORMAT);
    }

    protected function asDateTime($value)
    {
        return is_string($value) ? Date::parse($value, 'UTC') : parent::asDateTime($value);
    }

    protected function newBaseQueryBuilder()
    {
        $connection = $this->getConnection();

        return new PrismaQueryBuilder($connection, $connection->getQueryGrammar(), $connection->getPostProcessor());
    }
}`)
    expect(builder?.fileName).toBe('PrismaQueryBuilder.php')
    expect(builder?.code).toBe(`<?php

namespace App\\Models;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\\Database\\Query\\Builder;

class PrismaQueryBuilder extends Builder
{
    const DATE_FORMAT = 'Y-m-d\\TH:i:s.vP';

    public function castBinding($value)
    {
        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))->format(self::DATE_FORMAT)
            : parent::castBinding($value);
    }

    protected function flattenValue($value)
    {
        $value = parent::flattenValue($value);

        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))
            : $value;
    }
}`)
    expect(eloquentSupportFiles([model], 'App\\Models', 'postgresql')[1]?.code).toBe(`<?php

namespace App\\Models;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\\Database\\Query\\Builder;
use Illuminate\\Database\\Query\\Expression;

class PrismaQueryBuilder extends Builder
{
    const DATE_FORMAT = 'Y-m-d H:i:s.vP';

    /** @var list<string> */
    public array $zonedDates = [];

    protected function addDateBasedWhere($type, $column, $operator, $value, $boolean = 'and')
    {
        if (is_string($column) && in_array(last(explode('.', $column)), $this->zonedDates, true)) {
            $column = new Expression('(' . $this->grammar->wrap($column) . " at time zone 'UTC')");
        }

        return parent::addDateBasedWhere($type, $column, $operator, $value, $boolean);
    }

    public function castBinding($value)
    {
        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))->format(self::DATE_FORMAT)
            : parent::castBinding($value);
    }

    protected function flattenValue($value)
    {
        $value = parent::flattenValue($value);

        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))
            : $value;
    }
}`)
    expect(eloquentSupportFiles([model], 'App\\Models', 'mysql')[1]?.code).toBe(`<?php

namespace App\\Models;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\\Database\\Query\\Builder;

class PrismaQueryBuilder extends Builder
{
    const DATE_FORMAT = 'Y-m-d H:i:s.v';

    public function castBinding($value)
    {
        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))->format(self::DATE_FORMAT)
            : parent::castBinding($value);
    }

    protected function flattenValue($value)
    {
        $value = parent::flattenValue($value);

        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))
            : $value;
    }
}`)
  })

  it('takes the date and time of a timestamptz in UTC on PostgreSQL, whatever the session zone', () => {
    const model = makeModel({
      name: 'Shift',
      fields: [
        autoincrementId,
        makeField({
          name: 'startsAt',
          type: 'DateTime',
          dbName: 'starts_at',
          nativeType: ['Timestamptz', ['3']],
        }),
        makeField({ name: 'at', type: 'DateTime', nativeType: ['Timestamp', ['3']] }),
        makeField({
          name: 'updatedAt',
          type: 'DateTime',
          isUpdatedAt: true,
          nativeType: ['Timestamptz', []],
        }),
      ],
    })

    const postgres = eloquentModels([model], 'App\\Models', undefined, undefined, {
      provider: 'postgresql',
    })
    expect(postgres).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Shift extends Model
{
    use PrismaDates;

    const CREATED_AT = null;
    const UPDATED_AT = 'updatedAt';
    const ZONED_DATES = ['starts_at', 'updatedAt'];

    protected $table = 'Shift';

    protected $fillable = [
        'starts_at',
        'at',
    ];

    protected $casts = [
        'starts_at' => 'datetime',
        'at' => 'datetime',
    ];
}`)
    expect(eloquentModels([model], 'App\\Models', undefined, undefined, { provider: 'mysql' }))
      .toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Shift extends Model
{
    use PrismaDates;

    const CREATED_AT = null;
    const UPDATED_AT = 'updatedAt';

    protected $table = 'Shift';

    protected $fillable = [
        'starts_at',
        'at',
    ];

    protected $casts = [
        'starts_at' => 'datetime',
        'at' => 'datetime',
    ];
}`)

    const [trait, builder] = eloquentSupportFiles([model], 'App\\Models', 'postgresql')
    expect(trait?.code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Support\\Facades\\Date;

trait PrismaDates
{
    public function fromDateTime($value)
    {
        return empty($value) ? $value : parent::asDateTime($value)->setTimezone('UTC')->format(PrismaQueryBuilder::DATE_FORMAT);
    }

    protected function asDateTime($value)
    {
        return is_string($value) ? Date::parse($value, 'UTC') : parent::asDateTime($value);
    }

    protected function newBaseQueryBuilder()
    {
        $connection = $this->getConnection();
        $query = new PrismaQueryBuilder($connection, $connection->getQueryGrammar(), $connection->getPostProcessor());
        $query->zonedDates = defined(static::class . '::ZONED_DATES') ? static::ZONED_DATES : [];

        return $query;
    }
}`)
    expect(builder?.code).toBe(`<?php

namespace App\\Models;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\\Database\\Query\\Builder;
use Illuminate\\Database\\Query\\Expression;

class PrismaQueryBuilder extends Builder
{
    const DATE_FORMAT = 'Y-m-d H:i:s.vP';

    /** @var list<string> */
    public array $zonedDates = [];

    protected function addDateBasedWhere($type, $column, $operator, $value, $boolean = 'and')
    {
        if (is_string($column) && in_array(last(explode('.', $column)), $this->zonedDates, true)) {
            $column = new Expression('(' . $this->grammar->wrap($column) . " at time zone 'UTC')");
        }

        return parent::addDateBasedWhere($type, $column, $operator, $value, $boolean);
    }

    public function castBinding($value)
    {
        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))->format(self::DATE_FORMAT)
            : parent::castBinding($value);
    }

    protected function flattenValue($value)
    {
        $value = parent::flattenValue($value);

        return $value instanceof DateTimeInterface
            ? DateTimeImmutable::createFromInterface($value)->setTimezone(new DateTimeZone('UTC'))
            : $value;
    }
}`)
  })

  it('fills a dbgenerated CURRENT_TIMESTAMP as it fills now(), and no other dbgenerated', () => {
    const model = makeModel({
      name: 'Ping',
      fields: [
        autoincrementId,
        makeField({
          name: 'at',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'dbgenerated', args: ['CURRENT_TIMESTAMP'] },
        }),
        makeField({
          name: 'later',
          type: 'DateTime',
          hasDefaultValue: true,
          default: { name: 'dbgenerated', args: ["now() + interval '1 day'"] },
        }),
      ],
    })

    const code = eloquentModels([model], 'App\\Models', undefined, undefined, {
      provider: 'postgresql',
    })
    expect(code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Ping extends Model
{
    use PrismaDates;

    protected $table = 'Ping';

    public $timestamps = false;

    protected $fillable = [
        'at',
        'later',
    ];

    protected $casts = [
        'at' => 'datetime',
        'later' => 'datetime',
    ];

    public function save(array $options = [])
    {
        if (! $this->exists) {
            if (! array_key_exists('at', $this->attributes)) {
                $this->setAttribute('at', $this->freshTimestamp());
            }
        }

        return parent::save($options);
    }
}`)
  })

  it('casts a DateTime[] to a list of Carbon, by the native type of its items', () => {
    const model = makeModel({
      name: 'Calendar',
      fields: [
        autoincrementId,
        makeField({ name: 'moments', type: 'DateTime', isList: true }),
        makeField({ name: 'days', type: 'DateTime', isList: true, nativeType: ['Date', []] }),
        makeField({ name: 'bells', type: 'DateTime', isList: true, nativeType: ['Timetz', ['3']] }),
      ],
    })

    const code = eloquentModels([model], 'App\\Models', undefined, undefined, {
      provider: 'postgresql',
    })
    expect(code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Calendar extends Model
{
    protected $table = 'Calendar';

    public $timestamps = false;

    protected $fillable = [
        'moments',
        'days',
        'bells',
    ];

    protected $casts = [
        'moments' => AsPrismaDateList::class,
        'days' => AsPrismaDateList::class . ':date',
        'bells' => AsPrismaDateList::class . ':time',
    ];
}`)
    const files = eloquentSupportFiles([model], 'App\\Models', 'postgresql')
    expect(files.map((file) => file.fileName)).toStrictEqual(['AsPrismaDateList.php'])
    expect(files[0]?.code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Database\\Eloquent\\CastsAttributes;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Support\\Facades\\Date;

class AsPrismaDateList implements CastsAttributes
{
    public function __construct(private string $kind = 'timestamp')
    {
    }

    public function get(Model $model, string $key, mixed $value, array $attributes): ?array
    {
        if ($value === null) {
            return null;
        }
        $items = str_getcsv(substr((string) $value, 1, -1), ',', '"', '\\\\');

        return $items === [null] || $items === [''] ? [] : array_map(fn (string $item) => match ($this->kind) {
            'date' => Date::parse(substr($item, 0, 10), 'UTC'),
            'time' => Date::parse('1970-01-01 ' . preg_replace('/[+-]\\d\\d(:?\\d\\d)?$/', '', $item), 'UTC'),
            default => Date::parse($item, 'UTC'),
        }, $items);
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if ($value === null || is_string($value)) {
            return $value;
        }
        $format = match ($this->kind) {
            'date' => 'Y-m-d',
            'time' => 'H:i:s.vP',
            default => 'Y-m-d H:i:s.vP',
        };

        return '{' . implode(',', array_map(fn ($item) => '"' . Date::parse($item)->setTimezone('UTC')->format($format) . '"', $value)) . '}';
    }
}`)
  })

  it('names a relation Eloquent would read as something else', () => {
    const model = makeModel({
      name: 'Post',
      fields: [
        autoincrementId,
        makeField({ name: 'authorId', type: 'Int', dbName: 'author' }),
        makeField({
          name: 'author',
          type: 'User',
          kind: 'object',
          relationName: 'PostToUser',
          relationFromFields: ['authorId'],
          relationToFields: ['id'],
        }),
        makeField({
          name: 'Push',
          type: 'User',
          kind: 'object',
          isList: true,
          relationName: 'Pushes',
        }),
      ],
    })

    expect(eloquentProblems([model])).toStrictEqual([
      "field Post.Push: Push() is a method of Eloquent's Model; rename the relation field",
      'field Post.author: a column of Post has the name too, and $model->author would read the column; rename the relation field or @map the column',
    ])
  })
})

describe('corners of a schema, each run in examples/eloquent', () => {
  const autoincrementId = makeField({
    name: 'id',
    type: 'Int',
    isId: true,
    hasDefaultValue: true,
    default: { name: 'autoincrement', args: [] },
  })

  it('keys a model with no @id by its @unique, or by its @@unique column by column', () => {
    const setting = makeModel({
      name: 'Setting',
      fields: [
        makeField({ name: 'key', type: 'String', isUnique: true }),
        makeField({ name: 'value', type: 'String' }),
      ],
    })
    const rate = makeModel({
      name: 'Rate',
      fields: [
        makeField({ name: 'base', type: 'String' }),
        makeField({ name: 'quote', type: 'String' }),
        makeField({ name: 'note', type: 'String', isRequired: false, isUnique: true }),
      ],
      uniqueFields: [['base', 'quote']],
    })

    const single = eloquentModels([setting], 'App\\Models')
    expect(single).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Setting extends Model
{
    protected $table = 'Setting';

    protected $primaryKey = 'key';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'key',
        'value',
    ];
}`)
    // An optional @unique cannot name a row: the required pair does.
    const pair = eloquentModels([rate], 'App\\Models')
    expect(pair).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Rate extends Model
{
    const KEY_COLUMNS = ['base', 'quote'];

    protected $table = 'Rate';

    protected $primaryKey = null;

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'base',
        'quote',
        'note',
    ];

    public function getKey()
    {
        $key = [];
        foreach (static::KEY_COLUMNS as $column) {
            $key[$column] = $this->getAttribute($column);
        }

        return $key;
    }

    public function newEloquentBuilder($query)
    {
        return new CompositeKeyBuilder($query);
    }

    public function newCollection(array $models = [])
    {
        return new CompositeKeyCollection($models);
    }

    public static function destroy($ids)
    {
        $count = 0;
        foreach ((new static())->newQuery()->whereKey(func_num_args() > 1 ? func_get_args() : $ids)->get() as $model) {
            if ($model->delete()) {
                $count++;
            }
        }

        return $count;
    }

    protected function setKeysForSaveQuery($query)
    {
        foreach (static::KEY_COLUMNS as $column) {
            $query->where($column, '=', $this->original[$column] ?? $this->getAttribute($column));
        }

        return $query;
    }

    protected function setKeysForSelectQuery($query)
    {
        foreach (static::KEY_COLUMNS as $column) {
            $query->where($column, '=', $this->original[$column] ?? $this->getAttribute($column));
        }

        return $query;
    }

    public function delete()
    {
        $this->mergeAttributesFromCachedCasts();

        if (! $this->exists) {
            return null;
        }

        if ($this->fireModelEvent('deleting') === false) {
            return false;
        }

        $this->touchOwners();
        $this->performDeleteOnModel();
        $this->fireModelEvent('deleted', false);

        return true;
    }
}`)
  })

  it('fills a uuid() or ulid() that is not the key, and a now(), as the model saves', () => {
    const order = makeModel({
      name: 'Order',
      fields: [
        autoincrementId,
        makeField({
          name: 'publicId',
          type: 'String',
          dbName: 'public_id',
          hasDefaultValue: true,
          default: { name: 'ulid', args: [] },
        }),
        makeField({
          name: 'token',
          type: 'String',
          hasDefaultValue: true,
          default: { name: 'uuid', args: [7] },
        }),
        makeField({
          name: 'placedAt',
          type: 'DateTime',
          dbName: 'placed_at',
          hasDefaultValue: true,
          default: { name: 'now', args: [] },
        }),
      ],
    })

    const sqlite = eloquentModels([order], 'App\\Models', undefined, undefined, {
      provider: 'sqlite',
    })
    expect(sqlite).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Support\\Str;

class Order extends Model
{
    use PrismaDates;

    protected $table = 'Order';

    public $timestamps = false;

    protected $fillable = [
        'public_id',
        'token',
        'placed_at',
    ];

    protected $casts = [
        'placed_at' => 'datetime',
    ];

    public function save(array $options = [])
    {
        if (! $this->exists) {
            if (! array_key_exists('public_id', $this->attributes)) {
                $this->setAttribute('public_id', (string) Str::ulid());
            }
            if (! array_key_exists('token', $this->attributes)) {
                $this->setAttribute('token', (string) Str::uuid7());
            }
            if (! array_key_exists('placed_at', $this->attributes)) {
                $this->setAttribute('placed_at', $this->freshTimestamp());
            }
        }

        return parent::save($options);
    }
}`)
    // Prisma Client fills now() itself on every database, from its own clock in UTC.
    const postgres = eloquentModels([order], 'App\\Models', undefined, undefined, {
      provider: 'postgresql',
    })
    expect(postgres).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Support\\Str;

class Order extends Model
{
    use PrismaDates;

    protected $table = 'Order';

    public $timestamps = false;

    protected $fillable = [
        'public_id',
        'token',
        'placed_at',
    ];

    protected $casts = [
        'placed_at' => 'datetime',
    ];

    public function save(array $options = [])
    {
        if (! $this->exists) {
            if (! array_key_exists('public_id', $this->attributes)) {
                $this->setAttribute('public_id', (string) Str::ulid());
            }
            if (! array_key_exists('token', $this->attributes)) {
                $this->setAttribute('token', (string) Str::uuid7());
            }
            if (! array_key_exists('placed_at', $this->attributes)) {
                $this->setAttribute('placed_at', $this->freshTimestamp());
            }
        }

        return parent::save($options);
    }
}`)
  })

  it('stamps a second @updatedAt with the time Eloquent gives UPDATED_AT', () => {
    const model = makeModel({
      name: 'Setting',
      fields: [
        autoincrementId,
        makeField({ name: 'updatedAt', type: 'DateTime', isUpdatedAt: true }),
        makeField({
          name: 'syncedAt',
          type: 'DateTime',
          dbName: 'synced_at',
          isUpdatedAt: true,
        }),
      ],
    })

    expect(eloquentModels([model], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Setting extends Model
{
    use PrismaDates;

    const CREATED_AT = null;
    const UPDATED_AT = 'updatedAt';

    protected $table = 'Setting';

    protected $fillable = [
        'synced_at',
    ];

    protected $casts = [
        'synced_at' => 'datetime',
    ];

    public function updateTimestamps()
    {
        $givenSyncedAt = $this->isDirty('synced_at');
        parent::updateTimestamps();
        if (! $givenSyncedAt) {
            $this->setAttribute('synced_at', $this->getAttribute($this->getUpdatedAtColumn()));
        }

        return $this;
    }
}`)
  })

  it('casts a Decimal through AsDecimal, and a date without a time to a date', () => {
    const model = makeModel({
      name: 'Price',
      fields: [
        autoincrementId,
        makeField({ name: 'amount', type: 'Decimal' }),
        makeField({ name: 'exact', type: 'Decimal', nativeType: ['Decimal', ['10', '2']] }),
        makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []] }),
      ],
    })

    expect(eloquentModels([model], 'App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Price extends Model
{
    use PrismaDates;

    protected $table = 'Price';

    public $timestamps = false;

    protected $fillable = [
        'amount',
        'exact',
        'day',
    ];

    protected $casts = [
        'amount' => AsDecimal::class,
        'exact' => AsDecimal::class,
        'day' => AsPrismaDate::class,
    ];
}`)
  })

  it('keeps a date or a time given as the text the column holds, a time on PostgreSQL in UTC', () => {
    const model = makeModel({
      name: 'Slot',
      fields: [
        autoincrementId,
        makeField({ name: 'day', type: 'DateTime', nativeType: ['Date', []] }),
        makeField({ name: 'opens', type: 'DateTime', nativeType: ['Time', ['3']] }),
      ],
    })

    const files = (provider: string) =>
      Object.fromEntries(
        eloquentSupportFiles([model], 'App\\Models', provider).map((file) => [
          file.fileName,
          file.code,
        ]),
      )
    expect(files('postgresql')['AsPrismaDate.php']).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Database\\Eloquent\\CastsAttributes;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Support\\Facades\\Date;

class AsPrismaDate implements CastsAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): mixed
    {
        return $value === null ? null : Date::parse(substr((string) $value, 0, 10), 'UTC');
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if (is_string($value) && preg_match('/^\\d{4}-\\d{2}-\\d{2}$/', $value)) {
            return $value;
        }

        return $value === null ? null : Date::parse($value)->setTimezone('UTC')->format('Y-m-d');
    }
}`)
    expect(files('postgresql')['AsPrismaTime.php']).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Database\\Eloquent\\CastsAttributes;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Support\\Facades\\Date;

class AsPrismaTime implements CastsAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): mixed
    {
        return $value === null ? null : Date::parse('1970-01-01 ' . preg_replace('/[+-]\\d\\d(:?\\d\\d)?$/', '', (string) $value), 'UTC');
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if (is_string($value) && preg_match('/^\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$/', $value)) {
            return $value . '+00:00';
        }

        return $value === null ? null : Date::parse($value)->setTimezone('UTC')->format('H:i:s.vP');
    }
}`)
    expect(files('mysql')['AsPrismaTime.php']).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Database\\Eloquent\\CastsAttributes;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Support\\Facades\\Date;

class AsPrismaTime implements CastsAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): mixed
    {
        return $value === null ? null : Date::parse('1970-01-01 ' . preg_replace('/[+-]\\d\\d(:?\\d\\d)?$/', '', (string) $value), 'UTC');
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if (is_string($value) && preg_match('/^\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$/', $value)) {
            return $value;
        }

        return $value === null ? null : Date::parse($value)->setTimezone('UTC')->format('H:i:s.v');
    }
}`)
  })

  it('names the key of a relation wherever it is not the key Eloquent takes', () => {
    const legacy = makeModel({
      name: 'Legacy',
      fields: [
        makeField({ name: 'code', type: 'String', isId: true }),
        makeField({ name: 'id', type: 'Int', isUnique: true }),
        makeField({
          name: 'notes',
          type: 'Note',
          kind: 'object',
          isList: true,
          relationName: 'LegacyToNote',
        }),
      ],
    })
    const note = makeModel({
      name: 'Note',
      fields: [
        autoincrementId,
        makeField({ name: 'legacyId', type: 'Int' }),
        makeField({
          name: 'legacy',
          type: 'Legacy',
          kind: 'object',
          relationName: 'LegacyToNote',
          relationFromFields: ['legacyId'],
          relationToFields: ['id'],
        }),
      ],
    })

    const models = [legacy, note]
    // `id` is a column of Legacy, but its key is `code`: Eloquent would take that.
    expect(eloquentModels([note], 'App\\Models', models)).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class Note extends Model
{
    protected $table = 'Note';

    public $timestamps = false;

    protected $fillable = [
        'legacyId',
    ];

    protected $casts = [
        'legacyId' => 'integer',
    ];

    public function legacy(): BelongsTo
    {
        return $this->belongsTo(Legacy::class, 'legacyId', 'id');
    }
}`)
    expect(eloquentModels([legacy], 'App\\Models', models)).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class Legacy extends Model
{
    protected $table = 'Legacy';

    protected $primaryKey = 'code';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'code',
        'id',
    ];

    protected $casts = [
        'id' => 'integer',
    ];

    public function notes(): HasMany
    {
        return $this->hasMany(Note::class, 'legacyId', 'id');
    }
}`)
  })

  it("writes Laravel's classes in full where a model or enum of the namespace has the name", () => {
    const model = makeModel({
      name: 'Model',
      fields: [
        makeField({
          name: 'id',
          type: 'String',
          isId: true,
          hasDefaultValue: true,
          default: { name: 'ulid', args: [] },
        }),
        makeField({ name: 'kind', type: 'Str', kind: 'enum' }),
        makeField({
          name: 'items',
          type: 'HasMany',
          kind: 'object',
          isList: true,
          relationName: 'Items',
        }),
      ],
    })
    const hasMany = makeModel({
      name: 'HasMany',
      fields: [
        autoincrementId,
        makeField({ name: 'modelId', type: 'String' }),
        makeField({
          name: 'model',
          type: 'Model',
          kind: 'object',
          relationName: 'Items',
          relationFromFields: ['modelId'],
          relationToFields: ['id'],
        }),
      ],
    })
    const str: DMMF.DatamodelEnum = {
      name: 'Str',
      dbName: null,
      values: [{ name: 'A', dbName: null }],
    }

    const result = eloquentModels([model], 'App\\Models', [model, hasMany], [str])
    expect(result).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Concerns\\HasUlids;

class Model extends \\Illuminate\\Database\\Eloquent\\Model
{
    use HasUlids;

    protected $table = 'Model';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'kind',
    ];

    protected $casts = [
        'kind' => Str::class,
    ];

    public function newUniqueId()
    {
        return (string) \\Illuminate\\Support\\Str::ulid();
    }

    public function items(): \\Illuminate\\Database\\Eloquent\\Relations\\HasMany
    {
        return $this->hasMany(HasMany::class, 'modelId');
    }
}`)
  })

  it('serializes Bytes as base64, which json_encode takes', () => {
    expect(eloquentBytesCast('App\\Models')).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Database\\Eloquent\\CastsAttributes;
use Illuminate\\Contracts\\Database\\Eloquent\\SerializesCastableAttributes;
use Illuminate\\Database\\Eloquent\\Model;

class AsBytes implements CastsAttributes, SerializesCastableAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if (is_resource($value)) {
            rewind($value);

            return stream_get_contents($value);
        }

        return $value;
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): mixed
    {
        if ($value === null || is_resource($value)) {
            return $value;
        }
        $stream = fopen('php://memory', 'r+b');
        fwrite($stream, (string) $value);
        rewind($stream);

        return $stream;
    }

    public function serialize(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        return $value === null ? null : base64_encode($value);
    }
}`)
  })

  it('writes beside the models only the casts and the query builder they name', () => {
    const plain = makeModel({ name: 'Plain', fields: [autoincrementId] })
    const priced = makeModel({
      name: 'Priced',
      fields: [autoincrementId, makeField({ name: 'price', type: 'Decimal' })],
    })
    const pair = makeModel({
      name: 'Pair',
      fields: [makeField({ name: 'a', type: 'Int' }), makeField({ name: 'b', type: 'Int' })],
      primaryKey: { name: null, fields: ['a', 'b'] },
    })

    expect(eloquentSupportFiles([plain], 'App')).toStrictEqual([])
    expect(
      eloquentSupportFiles([plain, priced, pair], 'App').map((file) => file.fileName),
    ).toStrictEqual(['AsDecimal.php', 'CompositeKeyBuilder.php', 'CompositeKeyCollection.php'])
  })

  it('reads a Decimal as the string Prisma prints, without the zeros of a scale', () => {
    const [cast] = eloquentSupportFiles(
      [makeModel({ name: 'P', fields: [makeField({ name: 'price', type: 'Decimal' })] })],
      'App\\Models',
    )
    expect(cast?.code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Database\\Eloquent\\CastsAttributes;
use Illuminate\\Database\\Eloquent\\Model;

class AsDecimal implements CastsAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if ($value === null) {
            return null;
        }
        $number = (string) $value;
        if (is_float($value) && str_contains($number, 'E')) {
            $number = number_format($value, 20, '.', '');
        }
        if (str_contains($number, '.')) {
            $number = rtrim(rtrim($number, '0'), '.');
        }

        return $number === '-0' ? '0' : $number;
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): mixed
    {
        return is_float($value) ? (string) $value : $value;
    }
}`)
  })

  it('takes a composite key as an array of every column of it, and refuses a part of one', () => {
    const [builder] = eloquentSupportFiles(
      [
        makeModel({
          name: 'Pair',
          fields: [makeField({ name: 'a', type: 'Int' }), makeField({ name: 'b', type: 'Int' })],
          primaryKey: { name: null, fields: ['a', 'b'] },
        }),
      ],
      'App\\Models',
    )
    expect(builder?.code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Builder;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\ModelNotFoundException;
use Illuminate\\Support\\Collection;
use InvalidArgumentException;

class CompositeKeyBuilder extends Builder
{
    public function find($id, $columns = ['*'])
    {
        return $this->isKey($id) ? $this->whereKey($id)->first($columns) : $this->findMany($id, $columns);
    }

    public function findMany($ids, $columns = ['*'])
    {
        $keys = $this->keys($ids);

        return $keys === [] ? $this->model->newCollection() : $this->whereKey($keys)->get($columns);
    }

    public function findOrFail($id, $columns = ['*'])
    {
        $result = $this->find($id, $columns);
        $keys = array_values(array_unique(array_map('json_encode', $this->keys($id))));
        $found = $result instanceof Model ? 1 : ($result === null ? 0 : count($result));
        if ($found !== count($keys)) {
            throw (new ModelNotFoundException())->setModel($this->model::class, $keys);
        }

        return $result;
    }

    public function whereKey($id)
    {
        $keys = $this->keys($id);
        if ($keys === []) {
            return $this->whereRaw('0 = 1');
        }

        return $this->where(function (Builder $query) use ($keys) {
            foreach ($keys as $key) {
                $query->orWhere(function (Builder $query) use ($key) {
                    foreach ($key as $column => $value) {
                        $query->where($this->model->qualifyColumn($column), '=', $value);
                    }
                });
            }
        });
    }

    public function whereKeyNot($id)
    {
        $keys = $this->keys($id);

        return $keys === [] ? $this : $this->whereNot(fn (Builder $query) => $query->whereKey($keys));
    }

    protected function isKey(mixed $id): bool
    {
        return $id instanceof Model || (is_array($id) && $id !== [] && ! array_is_list($id));
    }

    /** @return list<array<string, mixed>> */
    protected function keys(mixed $id): array
    {
        if ($this->isKey($id)) {
            return [$this->key($id)];
        }
        if ($id instanceof Collection) {
            $id = $id->all();
        }
        if (! is_array($id) || ! array_is_list($id)) {
            throw new InvalidArgumentException($this->refusal($id));
        }

        return array_map(fn ($key) => $this->key($key), $id);
    }

    /** @return array<string, mixed> */
    protected function key(mixed $id): array
    {
        $key = $id instanceof Model ? $id->getKey() : $id;
        $columns = $this->model::KEY_COLUMNS;
        if (! is_array($key) || count($key) !== count($columns) || array_diff($columns, array_keys($key)) !== []) {
            throw new InvalidArgumentException($this->refusal($key));
        }

        return $key;
    }

    protected function refusal(mixed $id): string
    {
        return sprintf(
            'A key of %s names every one of its columns (%s), not %s.',
            $this->model::class,
            implode(', ', $this->model::KEY_COLUMNS),
            json_encode($id),
        );
    }
}`)
  })

  it('keys a collection of models with a composite key by the JSON of the key', () => {
    const [, collection] = eloquentSupportFiles(
      [
        makeModel({
          name: 'Pair',
          fields: [makeField({ name: 'a', type: 'Int' }), makeField({ name: 'b', type: 'Int' })],
          primaryKey: { name: null, fields: ['a', 'b'] },
        }),
      ],
      'App\\Models',
    )
    expect(collection?.code).toBe(`<?php

namespace App\\Models;

use Illuminate\\Contracts\\Support\\Arrayable;
use Illuminate\\Database\\Eloquent\\Collection;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\ModelNotFoundException;
use Illuminate\\Support\\Arr;
use Illuminate\\Support\\Collection as BaseCollection;

class CompositeKeyCollection extends Collection
{
    public function find($key, $default = null)
    {
        if (! $this->isKeyList($key)) {
            $wanted = $this->getDictionaryKey($key);

            return Arr::first($this->items, fn (Model $model) => $this->getDictionaryKey($model) === $wanted, $default);
        }
        $wanted = $this->dictionaryKeys($key);

        return $this->filter(fn (Model $model) => in_array($this->getDictionaryKey($model), $wanted, true))->values();
    }

    public function findOrFail($key)
    {
        $result = $this->find($key);
        $wanted = $this->isKeyList($key) ? array_values(array_unique($this->dictionaryKeys($key))) : [$this->getDictionaryKey($key)];
        $found = $result instanceof Model ? 1 : ($result instanceof self ? $result->count() : 0);
        if ($found === count($wanted)) {
            return $result;
        }
        $exception = new ModelNotFoundException();
        if ($model = head($this->items)) {
            $exception->setModel($model::class, $wanted);
        }

        throw $exception;
    }

    public function fresh($with = [])
    {
        if ($this->isEmpty()) {
            return new static();
        }
        $fresh = $this->first()->newQueryWithoutScopes()
            ->with(is_string($with) ? func_get_args() : $with)
            ->whereKey($this->modelKeys())
            ->get()
            ->getDictionary();

        return $this->filter(fn (Model $model) => $model->exists && isset($fresh[$this->getDictionaryKey($model)]))
            ->map(fn (Model $model) => $fresh[$this->getDictionaryKey($model)]);
    }

    public function only($keys)
    {
        return $keys === null ? new static($this->items) : new static(array_values(Arr::only($this->getDictionary(), $this->dictionaryKeys($keys))));
    }

    public function except($keys)
    {
        return $keys === null ? new static($this->items) : new static(array_values(Arr::except($this->getDictionary(), $this->dictionaryKeys($keys))));
    }

    protected function getDictionaryKey($attribute)
    {
        if ($attribute instanceof Model) {
            $attribute = $attribute->getKey();
        }
        if (! is_array($attribute)) {
            return parent::getDictionaryKey($attribute);
        }
        ksort($attribute);

        return json_encode(array_map(fn ($value) => is_scalar($value) ? (string) $value : $value, $attribute));
    }

    protected function isKeyList(mixed $key): bool
    {
        return ! $key instanceof Model && ($key instanceof Arrayable || (is_array($key) && array_is_list($key)));
    }

    /** @return list<string> */
    protected function dictionaryKeys(mixed $keys): array
    {
        if ($keys instanceof BaseCollection) {
            $keys = $keys->all();
        } elseif ($keys instanceof Arrayable && ! $keys instanceof Model) {
            $keys = $keys->toArray();
        }

        return array_map(fn ($key) => $this->getDictionaryKey($key), $this->isKeyList($keys) ? $keys : [$keys]);
    }
}`)
  })

  it('names a model or enum that has the name of a class written beside the models', () => {
    const pair = makeModel({
      name: 'CompositeKeyBuilder',
      fields: [makeField({ name: 'a', type: 'Int' }), makeField({ name: 'b', type: 'Int' })],
      primaryKey: { name: null, fields: ['a', 'b'] },
    })
    const asDecimal: DMMF.DatamodelEnum = { name: 'AsDecimal', dbName: null, values: [] }

    // No Decimal: AsDecimal is not written, and the enum may have the name.
    expect(eloquentProblems([pair], [asDecimal])).toStrictEqual([
      'model CompositeKeyBuilder: CompositeKeyBuilder is the query of a model keyed by several columns, written beside the models; rename the model',
    ])
  })

  it('names the class, column and relation names Eloquent or PHP would take for something else', () => {
    const list = makeModel({
      name: 'list',
      fields: [
        autoincrementId,
        makeField({ name: 'exists', type: 'Boolean' }),
        makeField({ name: 'avatar', type: 'Bytes' }),
        makeField({ name: 'hidden', type: 'Boolean', dbName: 'timestamps' }),
        makeField({ name: 'posts', type: 'Post', kind: 'object', isList: true, relationName: 'A' }),
        makeField({ name: 'Posts', type: 'Post', kind: 'object', isList: true, relationName: 'B' }),
      ],
    })
    const snake = makeModel({ name: 'user_role', fields: [autoincrementId] })
    const pascal = makeModel({ name: 'UserRole', fields: [autoincrementId] })
    const asBytes: DMMF.DatamodelEnum = { name: 'AsBytes', dbName: null, values: [] }

    expect(eloquentProblems([list, snake, pascal], [asBytes])).toStrictEqual([
      'model list: PHP keeps List for itself and cannot name a class after it; rename the model and @@map the table',
      'enum AsBytes: AsBytes is the cast of Bytes columns, written beside the models; rename the enum',
      'model UserRole: its class UserRole is the class of model user_role too, as PHP compares class names without regard to case; rename one of them',
      "field list.exists: $model->exists is a property of Eloquent's Model, not the column; @map the column to another name",
      "field list.hidden: $model->timestamps is a property of Eloquent's Model, not the column; @map the column to another name",
      'field list.Posts: another relation of list has the name but for case, and PHP would take the two methods for one; rename one of them',
    ])
  })
})
