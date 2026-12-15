# Schema docs

![ER diagram](er.svg)

<details>
<summary>The whole schema as SQL</summary>

```sql
CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "Role" AS ENUM ('ADMIN', 'EDITOR', 'VIEWER');

CREATE TYPE "visibility_level" AS ENUM ('public', 'private', 'link_only');

CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'VIEWER',
    "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Profile" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "bio" TEXT,
    "nickname" VARCHAR(64) NOT NULL DEFAULT 'anonymous',
    "age" SMALLINT,
    "balance" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "meta" JSONB,
    "avatar" BYTEA,
    "last_seen" TIMESTAMPTZ(6),

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "posts" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "visibility" "visibility_level" NOT NULL DEFAULT 'link_only',
    "published" BOOLEAN NOT NULL DEFAULT false,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "author_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Tag" (
    "id" SERIAL NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comments" (
    "id" SERIAL NOT NULL,
    "body" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "author_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "follows" (
    "follower_id" TEXT NOT NULL,
    "following_id" TEXT NOT NULL,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follows_pkey" PRIMARY KEY ("follower_id","following_id")
);

CREATE TABLE "Category" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "parent_id" INTEGER,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "orders" (
    "id" BIGSERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "placed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_items" (
    "id" BIGSERIAL NOT NULL,
    "order_id" BIGINT NOT NULL,
    "sku" VARCHAR(32) NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 1,
    "price" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "action" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "signature" BYTEA,
    "logged_at" TIMESTAMP(3) NOT NULL DEFAULT now(),

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Actor" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Actor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Film" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,

    CONSTRAINT "Film_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "_PostToTag" (
    "A" TEXT NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_PostToTag_AB_pkey" PRIMARY KEY ("A","B")
);

CREATE TABLE "_cast" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_cast_AB_pkey" PRIMARY KEY ("A","B")
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

CREATE UNIQUE INDEX "Profile_user_id_key" ON "Profile"("user_id");

CREATE INDEX "posts_author_id_idx" ON "posts"("author_id");

CREATE UNIQUE INDEX "Tag_label_key" ON "Tag"("label");

CREATE INDEX "comments_post_id_created_at_idx" ON "comments"("post_id", "created_at");

CREATE UNIQUE INDEX "Category_parent_id_name_key" ON "Category"("parent_id", "name");

CREATE UNIQUE INDEX "order_items_order_id_sku_key" ON "order_items"("order_id", "sku");

CREATE INDEX "_PostToTag_B_index" ON "_PostToTag"("B");

CREATE INDEX "_cast_B_index" ON "_cast"("B");

ALTER TABLE "Profile" ADD CONSTRAINT "Profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "posts" ADD CONSTRAINT "posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "comments" ADD CONSTRAINT "comments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "follows" ADD CONSTRAINT "follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "follows" ADD CONSTRAINT "follows_following_id_fkey" FOREIGN KEY ("following_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Category" ADD CONSTRAINT "Category_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_PostToTag" ADD CONSTRAINT "_PostToTag_A_fkey" FOREIGN KEY ("A") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_PostToTag" ADD CONSTRAINT "_PostToTag_B_fkey" FOREIGN KEY ("B") REFERENCES "Tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_cast" ADD CONSTRAINT "_cast_A_fkey" FOREIGN KEY ("A") REFERENCES "Actor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "_cast" ADD CONSTRAINT "_cast_B_fkey" FOREIGN KEY ("B") REFERENCES "Film"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

</details>

## Contents

| Model                         | Table         | Description                                                                                                                                                                             |
| ----------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [User](#model-User)           | `users`       | Application user. Fully annotated for every validator generator, with a UUIDv7 primary key, enum default, scalar list, @map columns, @updatedAt, and relations of every cardinality.    |
| [Profile](#model-Profile)     | `Profile`     | One-to-one relation with native @db.* types, literal defaults, and optional scalars of every flavour. ConfigDict passthrough: the Pydantic model rejects unknown keys (extra='forbid'). |
| [Post](#model-Post)           | `posts`       | @@map + @map column names, FK with a referential action, mapped-enum default, and an implicit many-to-many to Tag.                                                                      |
| [Tag](#model-Tag)             | `Tag`         | Implicit many-to-many partner of Post (join table `_PostToTag`).                                                                                                                        |
| [Comment](#model-Comment)     | `comments`    | Two foreign keys with different referential actions (Cascade vs SetNull) and a composite index.                                                                                         |
| [Follow](#model-Follow)       | `follows`     | Composite primary key + two named relations to the same model.                                                                                                                          |
| [Category](#model-Category)   | `Category`    | Self-relation (adjacency-list tree) with a composite unique.                                                                                                                            |
| [Order](#model-Order)         | `orders`      | BigInt autoincrement primary key (bigserial) and money as Decimal.                                                                                                                      |
| [OrderItem](#model-OrderItem) | `order_items` | Child of Order with a composite unique constraint.                                                                                                                                      |
| [AuditLog](#model-AuditLog)   | `audit_logs`  | DB-side generated defaults (dbgenerated) plus Json / Bytes payloads.                                                                                                                    |
| [Actor](#model-Actor)         | `Actor`       | Named implicit many-to-many: the join table is `_cast`, not `_ActorToFilm`.                                                                                                             |
| [Film](#model-Film)           | `Film`        |                                                                                                                                                                                         |

| Enum                           | Name in the database | Description                                                                                                                                                                     |
| ------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Role](#enum-Role)             | `Role`               | User role. No @map: the value names are stored verbatim.                                                                                                                        |
| [Visibility](#enum-Visibility) | `visibility_level`   | Enum with @map on every value and @@map on the enum itself: the database stores the mapped values ("link_only"), while generators receive the Prisma-level names ("LINK_ONLY"). |

## Models

<a id="model-User"></a>

### User

Table `users`. Application user. Fully annotated for every validator generator,
with a UUIDv7 primary key, enum default, scalar list, @map columns,
@updatedAt, and relations of every cardinality.

![User and the models it relates to](tables/User.svg)

| Field                      | Type                 | Constraints     | Default      | Description          |
| -------------------------- | -------------------- | --------------- | ------------ | -------------------- |
| `id`                       | `String`             | PK NOT NULL     | `uuid(7)`    | Primary key (UUIDv7) |
| `email`                    | `String`             | UNIQUE NOT NULL |              | Unique login email   |
| `name`                     | `String`             | NOT NULL        |              | Display name         |
| `role`                     | [`Role`](#enum-Role) | NOT NULL        | `VIEWER`     |                      |
| `interests`                | `String[]`           | NOT NULL        | `[]`         |                      |
| `createdAt` (`created_at`) | `DateTime`           | NOT NULL        | `now()`      |                      |
| `updatedAt` (`updated_at`) | `DateTime`           | NOT NULL        | `@updatedAt` |                      |

#### Referenced by

- `id` ← [Profile.userId](#model-Profile) (one-to-one, on delete Cascade)
- `id` ← [Post.authorId](#model-Post) (one-to-many, on delete Cascade)
- `id` ← [Comment.authorId](#model-Comment) (one-to-many, on delete SetNull)
- `id` ← [Follow.followerId](#model-Follow) (one-to-many, on delete Cascade)
- `id` ← [Follow.followingId](#model-Follow) (one-to-many, on delete Cascade)
- `id` ← [Order.userId](#model-Order) (one-to-many)

#### Definition

```sql
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'VIEWER',
    "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(users);
```

```sql
select
  "id",
  "email",
  "name",
  "role",
  "interests",
  "created_at",
  "updated_at"
from
  "users"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(users);
```

```sql
select
  count(*)
from
  "users"
```

**findMany**: Every row with its relations

```ts
await db.query.users.findMany({
  with: {
    profile: true,
    posts: true,
    comments: true,
    orders: true,
    followers: true,
    following: true,
  },
});
```

```sql
select
  "d0"."id" as "id",
  "d0"."email" as "email",
  "d0"."name" as "name",
  "d0"."role" as "role",
  "d0"."interests" as "interests",
  "d0"."created_at" as "createdAt",
  "d0"."updated_at" as "updatedAt",
  "profile"."r" as "profile",
  "posts"."r" as "posts",
  "comments"."r" as "comments",
  "orders"."r" as "orders",
  "followers"."r" as "followers",
  "following"."r" as "following"
from
  "users" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."user_id" as "userId",
          "d1"."bio" as "bio",
          "d1"."nickname" as "nickname",
          "d1"."age" as "age",
          "d1"."balance" as "balance",
          "d1"."verified" as "verified",
          "d1"."meta" as "meta",
          "d1"."avatar" as "avatar",
          "d1"."last_seen" as "lastSeen"
        from
          "Profile" as "d1"
        where
          "d0"."id" = "d1"."user_id"
        limit
          $1
      ) as "t"
  ) as "profile" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."title" as "title",
          "d1"."content" as "content",
          "d1"."visibility" as "visibility",
          "d1"."published" as "published",
          "d1"."view_count" as "viewCount",
          "d1"."author_id" as "authorId",
          "d1"."created_at" as "createdAt"
        from
          "posts" as "d1"
        where
          "d0"."id" = "d1"."author_id"
      ) as "t"
  ) as "posts" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."body" as "body",
          "d1"."post_id" as "postId",
          "d1"."author_id" as "authorId",
          "d1"."created_at" as "createdAt"
        from
          "comments" as "d1"
        where
          "d0"."id" = "d1"."author_id"
      ) as "t"
  ) as "comments" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."user_id" as "userId",
          "d1"."total" as "total",
          "d1"."placed_at" as "placedAt"
        from
          "orders" as "d1"
        where
          "d0"."id" = "d1"."user_id"
      ) as "t"
  ) as "orders" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."follower_id" as "followerId",
          "d1"."following_id" as "followingId",
          "d1"."since" as "since"
        from
          "follows" as "d1"
        where
          "d0"."id" = "d1"."following_id"
      ) as "t"
  ) as "followers" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."follower_id" as "followerId",
          "d1"."following_id" as "followingId",
          "d1"."since" as "since"
        from
          "follows" as "d1"
        where
          "d0"."id" = "d1"."follower_id"
      ) as "t"
  ) as "following" on true
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.users.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."email" as "email",
  "d0"."name" as "name",
  "d0"."role" as "role",
  "d0"."interests" as "interests",
  "d0"."created_at" as "createdAt",
  "d0"."updated_at" as "updatedAt"
from
  "users" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(users).values({ email: "example", name: "example" });
```

```sql
insert into
  "users" (
    "id",
    "email",
    "name",
    "role",
    "interests",
    "created_at",
    "updated_at"
  )
values
  ($1, $2, $3, default, default, $4, $5)
-- params: ["<uuid(7)>","example","example","2026-01-01T00:00:00.000Z","2026-01-01T00:00:00.000Z"]
```

**update**: Update a row

```ts
await db.update(users).set({ email: "example" }).where(eq(users.id, "example"));
```

```sql
update "users"
set
  "email" = $1,
  "updated_at" = $2
where
  "users"."id" = $3
-- params: ["example","2026-01-01T00:00:00.000Z","example"]
```

**delete**: Delete a row

```ts
await db.delete(users).where(eq(users.id, "example"));
```

```sql
delete from "users"
where
  "users"."id" = $1
-- params: ["example"]
```

</details>

<a id="model-Profile"></a>

### Profile

One-to-one relation with native @db.* types, literal defaults,
and optional scalars of every flavour. ConfigDict passthrough: the
Pydantic model rejects unknown keys (extra='forbid').

![Profile and the models it relates to](tables/Profile.svg)

| Field                    | Type                            | Constraints                              | Default       | Description |
| ------------------------ | ------------------------------- | ---------------------------------------- | ------------- | ----------- |
| `id`                     | `String`                        | PK NOT NULL                              | `cuid(2)`     |             |
| `userId` (`user_id`)     | `String`                        | UNIQUE NOT NULL → [User.id](#model-User) |               |             |
| `bio`                    | `String` `@db.Text`             | NULL                                     |               |             |
| `nickname`               | `String` `@db.VarChar(64)`      | NOT NULL                                 | `"anonymous"` |             |
| `age`                    | `Int` `@db.SmallInt`            | NULL                                     |               |             |
| `balance`                | `Decimal` `@db.Decimal(10, 2)`  | NOT NULL                                 | `0`           |             |
| `verified`               | `Boolean`                       | NOT NULL                                 | `false`       |             |
| `meta`                   | `Json`                          | NULL                                     |               |             |
| `avatar`                 | `Bytes`                         | NULL                                     |               |             |
| `lastSeen` (`last_seen`) | `DateTime` `@db.Timestamptz(6)` | NULL                                     |               |             |

#### References

- `userId` → [User.id](#model-User) (one-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "Profile" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "bio" TEXT,
    "nickname" VARCHAR(64) NOT NULL DEFAULT 'anonymous',
    "age" SMALLINT,
    "balance" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "meta" JSONB,
    "avatar" BYTEA,
    "last_seen" TIMESTAMPTZ(6),

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Profile_user_id_key" ON "Profile"("user_id");

ALTER TABLE "Profile" ADD CONSTRAINT "Profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(profile);
```

```sql
select
  "id",
  "user_id",
  "bio",
  "nickname",
  "age",
  "balance",
  "verified",
  "meta",
  "avatar",
  "last_seen"
from
  "Profile"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(profile);
```

```sql
select
  count(*)
from
  "Profile"
```

**findMany**: Every row with its relations

```ts
await db.query.profile.findMany({ with: { user: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."user_id" as "userId",
  "d0"."bio" as "bio",
  "d0"."nickname" as "nickname",
  "d0"."age" as "age",
  "d0"."balance" as "balance",
  "d0"."verified" as "verified",
  "d0"."meta" as "meta",
  "d0"."avatar" as "avatar",
  "d0"."last_seen" as "lastSeen",
  "user"."r" as "user"
from
  "Profile" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."email" as "email",
          "d1"."name" as "name",
          "d1"."role" as "role",
          "d1"."interests" as "interests",
          "d1"."created_at" as "createdAt",
          "d1"."updated_at" as "updatedAt"
        from
          "users" as "d1"
        where
          "d0"."user_id" = "d1"."id"
        limit
          $1
      ) as "t"
  ) as "user" on true
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.profile.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."user_id" as "userId",
  "d0"."bio" as "bio",
  "d0"."nickname" as "nickname",
  "d0"."age" as "age",
  "d0"."balance" as "balance",
  "d0"."verified" as "verified",
  "d0"."meta" as "meta",
  "d0"."avatar" as "avatar",
  "d0"."last_seen" as "lastSeen"
from
  "Profile" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(profile).values({ userId: "example" });
```

```sql
insert into
  "Profile" (
    "id",
    "user_id",
    "bio",
    "nickname",
    "age",
    "balance",
    "verified",
    "meta",
    "avatar",
    "last_seen"
  )
values
  (
    $1,
    $2,
    default,
    default,
    default,
    default,
    default,
    default,
    default,
    default
  )
-- params: ["<cuid(2)>","example"]
```

**update**: Update a row

```ts
await db.update(profile).set({ bio: "example" }).where(eq(profile.id, "example"));
```

```sql
update "Profile"
set
  "bio" = $1
where
  "Profile"."id" = $2
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(profile).where(eq(profile.id, "example"));
```

```sql
delete from "Profile"
where
  "Profile"."id" = $1
-- params: ["example"]
```

</details>

<a id="model-Post"></a>

### Post

Table `posts`. @@map + @map column names, FK with a referential action,
mapped-enum default, and an implicit many-to-many to Tag.

![Post and the models it relates to](tables/Post.svg)

| Field                      | Type                             | Constraints                       | Default     | Description   |
| -------------------------- | -------------------------------- | --------------------------------- | ----------- | ------------- |
| `id`                       | `String`                         | PK NOT NULL                       | `uuid(4)`   | Primary key   |
| `title`                    | `String`                         | NOT NULL                          |             | Article title |
| `content`                  | `String`                         | NULL                              |             |               |
| `visibility`               | [`Visibility`](#enum-Visibility) | NOT NULL                          | `LINK_ONLY` |               |
| `published`                | `Boolean`                        | NOT NULL                          | `false`     |               |
| `viewCount` (`view_count`) | `Int`                            | NOT NULL                          | `0`         |               |
| `authorId` (`author_id`)   | `String`                         | NOT NULL → [User.id](#model-User) |             |               |
| `createdAt` (`created_at`) | `DateTime`                       | NOT NULL                          | `now()`     |               |

#### Indexes

- `@@index([authorId])`

#### References

- `authorId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Referenced by

- `id` ← [Comment.postId](#model-Comment) (one-to-many, on delete Cascade)

#### Many to many

- `tags` ↔ [Tag.posts](#model-Tag) through `_PostToTag`

#### Definition

```sql
CREATE TABLE "posts" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "visibility" "visibility_level" NOT NULL DEFAULT 'link_only',
    "published" BOOLEAN NOT NULL DEFAULT false,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "author_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "posts_author_id_idx" ON "posts"("author_id");

ALTER TABLE "posts" ADD CONSTRAINT "posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(posts);
```

```sql
select
  "id",
  "title",
  "content",
  "visibility",
  "published",
  "view_count",
  "author_id",
  "created_at"
from
  "posts"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(posts);
```

```sql
select
  count(*)
from
  "posts"
```

**findMany**: Every row with its relations

```ts
await db.query.posts.findMany({ with: { author: true, tags: true, comments: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."title" as "title",
  "d0"."content" as "content",
  "d0"."visibility" as "visibility",
  "d0"."published" as "published",
  "d0"."view_count" as "viewCount",
  "d0"."author_id" as "authorId",
  "d0"."created_at" as "createdAt",
  "author"."r" as "author",
  "tags"."r" as "tags",
  "comments"."r" as "comments"
from
  "posts" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."email" as "email",
          "d1"."name" as "name",
          "d1"."role" as "role",
          "d1"."interests" as "interests",
          "d1"."created_at" as "createdAt",
          "d1"."updated_at" as "updatedAt"
        from
          "users" as "d1"
        where
          "d0"."author_id" = "d1"."id"
        limit
          $1
      ) as "t"
  ) as "author" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."label" as "label"
        from
          "Tag" as "d1"
          inner join "_PostToTag" as "tr0" on "tr0"."B" = "d1"."id"
        where
          "d0"."id" = "tr0"."A"
      ) as "t"
  ) as "tags" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."body" as "body",
          "d1"."post_id" as "postId",
          "d1"."author_id" as "authorId",
          "d1"."created_at" as "createdAt"
        from
          "comments" as "d1"
        where
          "d0"."id" = "d1"."post_id"
      ) as "t"
  ) as "comments" on true
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.posts.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."title" as "title",
  "d0"."content" as "content",
  "d0"."visibility" as "visibility",
  "d0"."published" as "published",
  "d0"."view_count" as "viewCount",
  "d0"."author_id" as "authorId",
  "d0"."created_at" as "createdAt"
from
  "posts" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(posts).values({ title: "example", authorId: "example" });
```

```sql
insert into
  "posts" (
    "id",
    "title",
    "content",
    "visibility",
    "published",
    "view_count",
    "author_id",
    "created_at"
  )
values
  (
    $1,
    $2,
    default,
    default,
    default,
    default,
    $3,
    $4
  )
-- params: ["<uuid(4)>","example","example","2026-01-01T00:00:00.000Z"]
```

**update**: Update a row

```ts
await db.update(posts).set({ title: "example" }).where(eq(posts.id, "example"));
```

```sql
update "posts"
set
  "title" = $1
where
  "posts"."id" = $2
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(posts).where(eq(posts.id, "example"));
```

```sql
delete from "posts"
where
  "posts"."id" = $1
-- params: ["example"]
```

</details>

<a id="model-Tag"></a>

### Tag

Implicit many-to-many partner of Post (join table `_PostToTag`).

![Tag and the models it relates to](tables/Tag.svg)

| Field   | Type     | Constraints     | Default           | Description |
| ------- | -------- | --------------- | ----------------- | ----------- |
| `id`    | `Int`    | PK NOT NULL     | `autoincrement()` |             |
| `label` | `String` | UNIQUE NOT NULL |                   |             |

#### Many to many

- `posts` ↔ [Post.tags](#model-Post) through `_PostToTag`

#### Definition

```sql
CREATE TABLE "Tag" (
    "id" SERIAL NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Tag_label_key" ON "Tag"("label");
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(tag);
```

```sql
select
  "id",
  "label"
from
  "Tag"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(tag);
```

```sql
select
  count(*)
from
  "Tag"
```

**findMany**: Every row with its relations

```ts
await db.query.tag.findMany({ with: { posts: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."label" as "label",
  "posts"."r" as "posts"
from
  "Tag" as "d0"
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."title" as "title",
          "d1"."content" as "content",
          "d1"."visibility" as "visibility",
          "d1"."published" as "published",
          "d1"."view_count" as "viewCount",
          "d1"."author_id" as "authorId",
          "d1"."created_at" as "createdAt"
        from
          "posts" as "d1"
          inner join "_PostToTag" as "tr0" on "tr0"."A" = "d1"."id"
        where
          "d0"."id" = "tr0"."B"
      ) as "t"
  ) as "posts" on true
```

**findFirst**: One row by what is unique to it

```ts
await db.query.tag.findFirst({ where: { id: 1 } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."label" as "label"
from
  "Tag" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: [1,1]
```

**insert**: Create a row

```ts
await db.insert(tag).values({ label: "example" });
```

```sql
insert into
  "Tag" ("id", "label")
values
  (default, $1)
-- params: ["example"]
```

**update**: Update a row

```ts
await db.update(tag).set({ label: "example" }).where(eq(tag.id, 1));
```

```sql
update "Tag"
set
  "label" = $1
where
  "Tag"."id" = $2
-- params: ["example",1]
```

**delete**: Delete a row

```ts
await db.delete(tag).where(eq(tag.id, 1));
```

```sql
delete from "Tag"
where
  "Tag"."id" = $1
-- params: [1]
```

</details>

<a id="model-Comment"></a>

### Comment

Table `comments`. Two foreign keys with different referential actions
(Cascade vs SetNull) and a composite index.

![Comment and the models it relates to](tables/Comment.svg)

| Field                      | Type       | Constraints                       | Default           | Description |
| -------------------------- | ---------- | --------------------------------- | ----------------- | ----------- |
| `id`                       | `Int`      | PK NOT NULL                       | `autoincrement()` |             |
| `body`                     | `String`   | NOT NULL                          |                   |             |
| `postId` (`post_id`)       | `String`   | NOT NULL → [Post.id](#model-Post) |                   |             |
| `authorId` (`author_id`)   | `String`   | NULL → [User.id](#model-User)     |                   |             |
| `createdAt` (`created_at`) | `DateTime` | NOT NULL                          | `now()`           |             |

#### Indexes

- `@@index([postId, createdAt])`

#### References

- `postId` → [Post.id](#model-Post) (many-to-one, on delete Cascade)
- `authorId` → [User.id](#model-User) (many-to-one, on delete SetNull)

#### Definition

```sql
CREATE TABLE "comments" (
    "id" SERIAL NOT NULL,
    "body" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "author_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "comments_post_id_created_at_idx" ON "comments"("post_id", "created_at");

ALTER TABLE "comments" ADD CONSTRAINT "comments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(comments);
```

```sql
select
  "id",
  "body",
  "post_id",
  "author_id",
  "created_at"
from
  "comments"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(comments);
```

```sql
select
  count(*)
from
  "comments"
```

**findMany**: Every row with its relations

```ts
await db.query.comments.findMany({ with: { post: true, author: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."body" as "body",
  "d0"."post_id" as "postId",
  "d0"."author_id" as "authorId",
  "d0"."created_at" as "createdAt",
  "post"."r" as "post",
  "author"."r" as "author"
from
  "comments" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."title" as "title",
          "d1"."content" as "content",
          "d1"."visibility" as "visibility",
          "d1"."published" as "published",
          "d1"."view_count" as "viewCount",
          "d1"."author_id" as "authorId",
          "d1"."created_at" as "createdAt"
        from
          "posts" as "d1"
        where
          "d0"."post_id" = "d1"."id"
        limit
          $1
      ) as "t"
  ) as "post" on true
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."email" as "email",
          "d1"."name" as "name",
          "d1"."role" as "role",
          "d1"."interests" as "interests",
          "d1"."created_at" as "createdAt",
          "d1"."updated_at" as "updatedAt"
        from
          "users" as "d1"
        where
          "d0"."author_id" = "d1"."id"
        limit
          $2
      ) as "t"
  ) as "author" on true
-- params: [1,1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.comments.findFirst({ where: { id: 1 } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."body" as "body",
  "d0"."post_id" as "postId",
  "d0"."author_id" as "authorId",
  "d0"."created_at" as "createdAt"
from
  "comments" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: [1,1]
```

**insert**: Create a row

```ts
await db.insert(comments).values({ body: "example", postId: "example" });
```

```sql
insert into
  "comments" (
    "id",
    "body",
    "post_id",
    "author_id",
    "created_at"
  )
values
  (default, $1, $2, default, $3)
-- params: ["example","example","2026-01-01T00:00:00.000Z"]
```

**update**: Update a row

```ts
await db.update(comments).set({ body: "example" }).where(eq(comments.id, 1));
```

```sql
update "comments"
set
  "body" = $1
where
  "comments"."id" = $2
-- params: ["example",1]
```

**delete**: Delete a row

```ts
await db.delete(comments).where(eq(comments.id, 1));
```

```sql
delete from "comments"
where
  "comments"."id" = $1
-- params: [1]
```

</details>

<a id="model-Follow"></a>

### Follow

Table `follows`. Composite primary key + two named relations to the same model.

![Follow and the models it relates to](tables/Follow.svg)

| Field                          | Type       | Constraints                          | Default | Description |
| ------------------------------ | ---------- | ------------------------------------ | ------- | ----------- |
| `followerId` (`follower_id`)   | `String`   | PK NOT NULL → [User.id](#model-User) |         |             |
| `followingId` (`following_id`) | `String`   | PK NOT NULL → [User.id](#model-User) |         |             |
| `since`                        | `DateTime` | NOT NULL                             | `now()` |             |

#### Indexes

- `@@id([followerId, followingId])`

#### References

- `followerId` → [User.id](#model-User) (many-to-one, on delete Cascade)
- `followingId` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "follows" (
    "follower_id" TEXT NOT NULL,
    "following_id" TEXT NOT NULL,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follows_pkey" PRIMARY KEY ("follower_id","following_id")
);

ALTER TABLE "follows" ADD CONSTRAINT "follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "follows" ADD CONSTRAINT "follows_following_id_fkey" FOREIGN KEY ("following_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(follows);
```

```sql
select
  "follower_id",
  "following_id",
  "since"
from
  "follows"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(follows);
```

```sql
select
  count(*)
from
  "follows"
```

**findMany**: Every row with its relations

```ts
await db.query.follows.findMany({ with: { follower: true, following: true } });
```

```sql
select
  "d0"."follower_id" as "followerId",
  "d0"."following_id" as "followingId",
  "d0"."since" as "since",
  "follower"."r" as "follower",
  "following"."r" as "following"
from
  "follows" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."email" as "email",
          "d1"."name" as "name",
          "d1"."role" as "role",
          "d1"."interests" as "interests",
          "d1"."created_at" as "createdAt",
          "d1"."updated_at" as "updatedAt"
        from
          "users" as "d1"
        where
          "d0"."follower_id" = "d1"."id"
        limit
          $1
      ) as "t"
  ) as "follower" on true
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."email" as "email",
          "d1"."name" as "name",
          "d1"."role" as "role",
          "d1"."interests" as "interests",
          "d1"."created_at" as "createdAt",
          "d1"."updated_at" as "updatedAt"
        from
          "users" as "d1"
        where
          "d0"."following_id" = "d1"."id"
        limit
          $2
      ) as "t"
  ) as "following" on true
-- params: [1,1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.follows.findFirst({ where: { followerId: "example", followingId: "example" } });
```

```sql
select
  "d0"."follower_id" as "followerId",
  "d0"."following_id" as "followingId",
  "d0"."since" as "since"
from
  "follows" as "d0"
where
  (
    ("d0"."follower_id" = $1)
    and ("d0"."following_id" = $2)
  )
limit
  $3
-- params: ["example","example",1]
```

**insert**: Create a row

```ts
await db.insert(follows).values({ followerId: "example", followingId: "example" });
```

```sql
insert into
  "follows" ("follower_id", "following_id", "since")
values
  ($1, $2, $3)
-- params: ["example","example","2026-01-01T00:00:00.000Z"]
```

**update**: Update a row

```ts
await db
  .update(follows)
  .set({ since: new Date("2026-01-01T00:00:00.000Z") })
  .where(and(eq(follows.followerId, "example"), eq(follows.followingId, "example")));
```

```sql
update "follows"
set
  "since" = $1
where
  (
    ("follows"."follower_id" = $2)
    and ("follows"."following_id" = $3)
  )
-- params: ["2026-01-01T00:00:00.000Z","example","example"]
```

**delete**: Delete a row

```ts
await db
  .delete(follows)
  .where(and(eq(follows.followerId, "example"), eq(follows.followingId, "example")));
```

```sql
delete from "follows"
where
  (
    ("follows"."follower_id" = $1)
    and ("follows"."following_id" = $2)
  )
-- params: ["example","example"]
```

</details>

<a id="model-Category"></a>

### Category

Self-relation (adjacency-list tree) with a composite unique.

![Category and the models it relates to](tables/Category.svg)

| Field                    | Type     | Constraints                           | Default           | Description |
| ------------------------ | -------- | ------------------------------------- | ----------------- | ----------- |
| `id`                     | `Int`    | PK NOT NULL                           | `autoincrement()` |             |
| `name`                   | `String` | NOT NULL                              |                   |             |
| `parentId` (`parent_id`) | `Int`    | NULL → [Category.id](#model-Category) |                   |             |

#### Indexes

- `@@unique([parentId, name])`

#### References

- `parentId` → [Category.id](#model-Category) (many-to-one)

#### Referenced by

- `id` ← [Category.parentId](#model-Category) (one-to-many)

#### Definition

```sql
CREATE TABLE "Category" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "parent_id" INTEGER,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Category_parent_id_name_key" ON "Category"("parent_id", "name");

ALTER TABLE "Category" ADD CONSTRAINT "Category_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(category);
```

```sql
select
  "id",
  "name",
  "parent_id"
from
  "Category"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(category);
```

```sql
select
  count(*)
from
  "Category"
```

**findMany**: Every row with its relations

```ts
await db.query.category.findMany({ with: { parent: true, children: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."name" as "name",
  "d0"."parent_id" as "parentId",
  "parent"."r" as "parent",
  "children"."r" as "children"
from
  "Category" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."name" as "name",
          "d1"."parent_id" as "parentId"
        from
          "Category" as "d1"
        where
          "d0"."parent_id" = "d1"."id"
        limit
          $1
      ) as "t"
  ) as "parent" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."name" as "name",
          "d1"."parent_id" as "parentId"
        from
          "Category" as "d1"
        where
          "d0"."id" = "d1"."parent_id"
      ) as "t"
  ) as "children" on true
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.category.findFirst({ where: { id: 1 } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."name" as "name",
  "d0"."parent_id" as "parentId"
from
  "Category" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: [1,1]
```

**insert**: Create a row

```ts
await db.insert(category).values({ name: "example" });
```

```sql
insert into
  "Category" ("id", "name", "parent_id")
values
  (default, $1, default)
-- params: ["example"]
```

**update**: Update a row

```ts
await db.update(category).set({ name: "example" }).where(eq(category.id, 1));
```

```sql
update "Category"
set
  "name" = $1
where
  "Category"."id" = $2
-- params: ["example",1]
```

**delete**: Delete a row

```ts
await db.delete(category).where(eq(category.id, 1));
```

```sql
delete from "Category"
where
  "Category"."id" = $1
-- params: [1]
```

</details>

<a id="model-Order"></a>

### Order

Table `orders`. BigInt autoincrement primary key (bigserial) and money as Decimal.

![Order and the models it relates to](tables/Order.svg)

| Field                    | Type                           | Constraints                       | Default           | Description |
| ------------------------ | ------------------------------ | --------------------------------- | ----------------- | ----------- |
| `id`                     | `BigInt`                       | PK NOT NULL                       | `autoincrement()` |             |
| `userId` (`user_id`)     | `String`                       | NOT NULL → [User.id](#model-User) |                   |             |
| `total`                  | `Decimal` `@db.Decimal(12, 2)` | NOT NULL                          |                   |             |
| `placedAt` (`placed_at`) | `DateTime`                     | NOT NULL                          | `now()`           |             |

#### References

- `userId` → [User.id](#model-User) (many-to-one)

#### Referenced by

- `id` ← [OrderItem.orderId](#model-OrderItem) (one-to-many, on delete Cascade)

#### Definition

```sql
CREATE TABLE "orders" (
    "id" BIGSERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "placed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(orders);
```

```sql
select
  "id",
  "user_id",
  "total",
  "placed_at"
from
  "orders"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(orders);
```

```sql
select
  count(*)
from
  "orders"
```

**findMany**: Every row with its relations

```ts
await db.query.orders.findMany({ with: { user: true, items: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."user_id" as "userId",
  "d0"."total" as "total",
  "d0"."placed_at" as "placedAt",
  "user"."r" as "user",
  "items"."r" as "items"
from
  "orders" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."email" as "email",
          "d1"."name" as "name",
          "d1"."role" as "role",
          "d1"."interests" as "interests",
          "d1"."created_at" as "createdAt",
          "d1"."updated_at" as "updatedAt"
        from
          "users" as "d1"
        where
          "d0"."user_id" = "d1"."id"
        limit
          $1
      ) as "t"
  ) as "user" on true
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."order_id" as "orderId",
          "d1"."sku" as "sku",
          "d1"."qty" as "qty",
          "d1"."price" as "price"
        from
          "order_items" as "d1"
        where
          "d0"."id" = "d1"."order_id"
      ) as "t"
  ) as "items" on true
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.orders.findFirst({ where: { id: 1n } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."user_id" as "userId",
  "d0"."total" as "total",
  "d0"."placed_at" as "placedAt"
from
  "orders" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: ["1",1]
```

**insert**: Create a row

```ts
await db.insert(orders).values({ userId: "example", total: "9.99" });
```

```sql
insert into
  "orders" ("id", "user_id", "total", "placed_at")
values
  (default, $1, $2, $3)
-- params: ["example","9.99","2026-01-01T00:00:00.000Z"]
```

**update**: Update a row

```ts
await db.update(orders).set({ total: "9.99" }).where(eq(orders.id, 1n));
```

```sql
update "orders"
set
  "total" = $1
where
  "orders"."id" = $2
-- params: ["9.99","1"]
```

**delete**: Delete a row

```ts
await db.delete(orders).where(eq(orders.id, 1n));
```

```sql
delete from "orders"
where
  "orders"."id" = $1
-- params: ["1"]
```

</details>

<a id="model-OrderItem"></a>

### OrderItem

Table `order_items`. Child of Order with a composite unique constraint.

![OrderItem and the models it relates to](tables/OrderItem.svg)

| Field                  | Type                           | Constraints                         | Default           | Description |
| ---------------------- | ------------------------------ | ----------------------------------- | ----------------- | ----------- |
| `id`                   | `BigInt`                       | PK NOT NULL                         | `autoincrement()` |             |
| `orderId` (`order_id`) | `BigInt`                       | NOT NULL → [Order.id](#model-Order) |                   |             |
| `sku`                  | `String` `@db.VarChar(32)`     | NOT NULL                            |                   |             |
| `qty`                  | `Int`                          | NOT NULL                            | `1`               |             |
| `price`                | `Decimal` `@db.Decimal(12, 2)` | NOT NULL                            |                   |             |

#### Indexes

- `@@unique([orderId, sku])`

#### References

- `orderId` → [Order.id](#model-Order) (many-to-one, on delete Cascade)

#### Definition

```sql
CREATE TABLE "order_items" (
    "id" BIGSERIAL NOT NULL,
    "order_id" BIGINT NOT NULL,
    "sku" VARCHAR(32) NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 1,
    "price" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "order_items_order_id_sku_key" ON "order_items"("order_id", "sku");

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(orderItems);
```

```sql
select
  "id",
  "order_id",
  "sku",
  "qty",
  "price"
from
  "order_items"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(orderItems);
```

```sql
select
  count(*)
from
  "order_items"
```

**findMany**: Every row with its relations

```ts
await db.query.orderItems.findMany({ with: { order: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."order_id" as "orderId",
  "d0"."sku" as "sku",
  "d0"."qty" as "qty",
  "d0"."price" as "price",
  "order"."r" as "order"
from
  "order_items" as "d0"
  left join lateral (
    select
      row_to_json("t".*) "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."user_id" as "userId",
          "d1"."total" as "total",
          "d1"."placed_at" as "placedAt"
        from
          "orders" as "d1"
        where
          "d0"."order_id" = "d1"."id"
        limit
          $1
      ) as "t"
  ) as "order" on true
-- params: [1]
```

**findFirst**: One row by what is unique to it

```ts
await db.query.orderItems.findFirst({ where: { id: 1n } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."order_id" as "orderId",
  "d0"."sku" as "sku",
  "d0"."qty" as "qty",
  "d0"."price" as "price"
from
  "order_items" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: ["1",1]
```

**insert**: Create a row

```ts
await db.insert(orderItems).values({ orderId: 1n, sku: "example", price: "9.99" });
```

```sql
insert into
  "order_items" ("id", "order_id", "sku", "qty", "price")
values
  (default, $1, $2, default, $3)
-- params: ["1","example","9.99"]
```

**update**: Update a row

```ts
await db.update(orderItems).set({ sku: "example" }).where(eq(orderItems.id, 1n));
```

```sql
update "order_items"
set
  "sku" = $1
where
  "order_items"."id" = $2
-- params: ["example","1"]
```

**delete**: Delete a row

```ts
await db.delete(orderItems).where(eq(orderItems.id, 1n));
```

```sql
delete from "order_items"
where
  "order_items"."id" = $1
-- params: ["1"]
```

</details>

<a id="model-AuditLog"></a>

### AuditLog

Table `audit_logs`. DB-side generated defaults (dbgenerated) plus Json / Bytes payloads.

| Field                    | Type                | Constraints | Default                            | Description |
| ------------------------ | ------------------- | ----------- | ---------------------------------- | ----------- |
| `id`                     | `String` `@db.Uuid` | PK NOT NULL | `dbgenerated("gen_random_uuid()")` |             |
| `action`                 | `String`            | NOT NULL    |                                    |             |
| `payload`                | `Json`              | NOT NULL    | `"{}"`                             |             |
| `signature`              | `Bytes`             | NULL        |                                    |             |
| `loggedAt` (`logged_at`) | `DateTime`          | NOT NULL    | `dbgenerated("now()")`             |             |

#### Definition

```sql
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "action" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "signature" BYTEA,
    "logged_at" TIMESTAMP(3) NOT NULL DEFAULT now(),

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(auditLogs);
```

```sql
select
  "id",
  "action",
  "payload",
  "signature",
  "logged_at"
from
  "audit_logs"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(auditLogs);
```

```sql
select
  count(*)
from
  "audit_logs"
```

**findFirst**: One row by what is unique to it

```ts
await db.query.auditLogs.findFirst({ where: { id: "example" } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."action" as "action",
  "d0"."payload" as "payload",
  "d0"."signature" as "signature",
  "d0"."logged_at" as "loggedAt"
from
  "audit_logs" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: ["example",1]
```

**insert**: Create a row

```ts
await db.insert(auditLogs).values({ action: "example" });
```

```sql
insert into
  "audit_logs" (
    "id",
    "action",
    "payload",
    "signature",
    "logged_at"
  )
values
  (default, $1, default, default, default)
-- params: ["example"]
```

**update**: Update a row

```ts
await db.update(auditLogs).set({ action: "example" }).where(eq(auditLogs.id, "example"));
```

```sql
update "audit_logs"
set
  "action" = $1
where
  "audit_logs"."id" = $2
-- params: ["example","example"]
```

**delete**: Delete a row

```ts
await db.delete(auditLogs).where(eq(auditLogs.id, "example"));
```

```sql
delete from "audit_logs"
where
  "audit_logs"."id" = $1
-- params: ["example"]
```

</details>

<a id="model-Actor"></a>

### Actor

Named implicit many-to-many: the join table is `_cast`,
not `_ActorToFilm`.

![Actor and the models it relates to](tables/Actor.svg)

| Field  | Type     | Constraints | Default           | Description |
| ------ | -------- | ----------- | ----------------- | ----------- |
| `id`   | `Int`    | PK NOT NULL | `autoincrement()` |             |
| `name` | `String` | NOT NULL    |                   |             |

#### Many to many

- `films` ↔ [Film.actors](#model-Film) through `_cast`

#### Definition

```sql
CREATE TABLE "Actor" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Actor_pkey" PRIMARY KEY ("id")
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(actor);
```

```sql
select
  "id",
  "name"
from
  "Actor"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(actor);
```

```sql
select
  count(*)
from
  "Actor"
```

**findMany**: Every row with its relations

```ts
await db.query.actor.findMany({ with: { films: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."name" as "name",
  "films"."r" as "films"
from
  "Actor" as "d0"
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."title" as "title"
        from
          "Film" as "d1"
          inner join "_cast" as "tr0" on "tr0"."B" = "d1"."id"
        where
          "d0"."id" = "tr0"."A"
      ) as "t"
  ) as "films" on true
```

**findFirst**: One row by what is unique to it

```ts
await db.query.actor.findFirst({ where: { id: 1 } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."name" as "name"
from
  "Actor" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: [1,1]
```

**insert**: Create a row

```ts
await db.insert(actor).values({ name: "example" });
```

```sql
insert into
  "Actor" ("id", "name")
values
  (default, $1)
-- params: ["example"]
```

**update**: Update a row

```ts
await db.update(actor).set({ name: "example" }).where(eq(actor.id, 1));
```

```sql
update "Actor"
set
  "name" = $1
where
  "Actor"."id" = $2
-- params: ["example",1]
```

**delete**: Delete a row

```ts
await db.delete(actor).where(eq(actor.id, 1));
```

```sql
delete from "Actor"
where
  "Actor"."id" = $1
-- params: [1]
```

</details>

<a id="model-Film"></a>

### Film

![Film and the models it relates to](tables/Film.svg)

| Field   | Type     | Constraints | Default           | Description |
| ------- | -------- | ----------- | ----------------- | ----------- |
| `id`    | `Int`    | PK NOT NULL | `autoincrement()` |             |
| `title` | `String` | NOT NULL    |                   |             |

#### Many to many

- `actors` ↔ [Actor.films](#model-Actor) through `_cast`

#### Definition

```sql
CREATE TABLE "Film" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,

    CONSTRAINT "Film_pkey" PRIMARY KEY ("id")
);
```

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

```ts
await db.select().from(film);
```

```sql
select
  "id",
  "title"
from
  "Film"
```

**count**: How many rows there are

```ts
await db.select({ count: count() }).from(film);
```

```sql
select
  count(*)
from
  "Film"
```

**findMany**: Every row with its relations

```ts
await db.query.film.findMany({ with: { actors: true } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."title" as "title",
  "actors"."r" as "actors"
from
  "Film" as "d0"
  left join lateral (
    select
      coalesce(json_agg(row_to_json("t".*)), '[]') as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."name" as "name"
        from
          "Actor" as "d1"
          inner join "_cast" as "tr0" on "tr0"."A" = "d1"."id"
        where
          "d0"."id" = "tr0"."B"
      ) as "t"
  ) as "actors" on true
```

**findFirst**: One row by what is unique to it

```ts
await db.query.film.findFirst({ where: { id: 1 } });
```

```sql
select
  "d0"."id" as "id",
  "d0"."title" as "title"
from
  "Film" as "d0"
where
  "d0"."id" = $1
limit
  $2
-- params: [1,1]
```

**insert**: Create a row

```ts
await db.insert(film).values({ title: "example" });
```

```sql
insert into
  "Film" ("id", "title")
values
  (default, $1)
-- params: ["example"]
```

**update**: Update a row

```ts
await db.update(film).set({ title: "example" }).where(eq(film.id, 1));
```

```sql
update "Film"
set
  "title" = $1
where
  "Film"."id" = $2
-- params: ["example",1]
```

**delete**: Delete a row

```ts
await db.delete(film).where(eq(film.id, 1));
```

```sql
delete from "Film"
where
  "Film"."id" = $1
-- params: [1]
```

</details>

## Enums

<a id="enum-Role"></a>

### Role

User role. No @map: the value names are stored verbatim.

- `ADMIN`
- `EDITOR`
- `VIEWER`

#### Definition

```sql
CREATE TYPE "Role" AS ENUM ('ADMIN', 'EDITOR', 'VIEWER');
```

<a id="enum-Visibility"></a>

### Visibility

Type `visibility_level`. Enum with @map on every value and @@map on the enum itself:
the database stores the mapped values ("link_only"), while
generators receive the Prisma-level names ("LINK_ONLY").

- `PUBLIC` (`public`)
- `PRIVATE` (`private`)
- `LINK_ONLY` (`link_only`)

#### Definition

```sql
CREATE TYPE "visibility_level" AS ENUM ('public', 'private', 'link_only');
```
