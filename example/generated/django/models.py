import uuid
from datetime import datetime
from datetime import timezone as dt_timezone
from decimal import Decimal
from typing import Any, TypeVar

import cuid2
import uuid6
from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


class _UtcInstant(models.Func):
    template = "%(expressions)s"
    output_field = models.DateTimeField()

    def as_postgresql(self, compiler: Any, connection: BaseDatabaseWrapper, **extra_context: Any) -> Any:
        return self.as_sql(compiler, connection, template="(%(expressions)s AT TIME ZONE 'UTC')", **extra_context)


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
    def __init__(self, *args: Any, db_column_type: str | None = None, **kwargs: Any) -> None:
        self.db_column_type = db_column_type
        super().__init__(*args, **kwargs)

    def deconstruct(self) -> Any:
        name, path, args, kwargs = super().deconstruct()
        if self.db_column_type is not None:
            kwargs["db_column_type"] = self.db_column_type
        return name, path, args, kwargs

    def db_type(self, connection: BaseDatabaseWrapper) -> str | None:
        if self.db_column_type is not None and connection.vendor == "postgresql":
            return self.db_column_type
        return super().db_type(connection)

    def get_db_prep_value(self, value: Any, connection: BaseDatabaseWrapper, prepared: bool = False) -> Any:
        if not prepared:
            value = self.get_prep_value(value)
        if not isinstance(value, datetime):
            return super().get_db_prep_value(value, connection, prepared=True)
        if timezone.is_naive(value):
            value = timezone.make_aware(value, timezone.get_default_timezone())
        value = value.astimezone(dt_timezone.utc)
        if connection.vendor == "sqlite":
            return value.isoformat(timespec="milliseconds")
        return connection.ops.adapt_datetimefield_value(value.replace(tzinfo=None))

    def from_db_value(self, value: datetime | None, expression: Any, connection: BaseDatabaseWrapper) -> datetime | None:
        if value is None:
            return None
        if timezone.is_naive(value):
            value = value.replace(tzinfo=dt_timezone.utc)
        return value if settings.USE_TZ else timezone.make_naive(value, timezone.get_default_timezone())

    def get_transform(self, lookup_name: str) -> Any:
        transform = super().get_transform(lookup_name)
        return None if transform is None else lambda lhs: transform(_UtcInstant(lhs))


class UtcAutoNowDateTimeField(UtcDateTimeField):
    def stamp(self) -> datetime:
        return now_milliseconds()

    def pre_save(self, model_instance: models.Model, add: bool) -> Any:
        if not self.auto_now:
            return super().pre_save(model_instance, add)
        value = self.stamp()
        setattr(model_instance, self.attname, value)
        return value


_M = TypeVar("_M", bound=models.Model)


class AutoNowQuerySet(models.QuerySet[_M]):
    def update(self, **kwargs: Any) -> int:
        for field in self.model._meta.concrete_fields:
            if getattr(field, "auto_now", False):
                kwargs.setdefault(field.name, getattr(field, "stamp", timezone.now)())
        return super().update(**kwargs)


def uuid4_str() -> str:
    return str(uuid.uuid4())


def uuid7_str() -> str:
    return str(uuid6.uuid7())


def cuid2_str() -> str:
    return cuid2.create_id()


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Role(models.TextChoices):
    """User role. No @map: the value names are stored verbatim."""

    ADMIN = "ADMIN"
    EDITOR = "EDITOR"
    VIEWER = "VIEWER"


class Visibility(models.TextChoices):
    """Enum with @map on every value and @@map on the enum itself:
    the database stores the mapped values ("link_only"), while
    generators receive the Prisma-level names ("LINK_ONLY").
    """

    PUBLIC = "public"
    PRIVATE = "private"
    LINK_ONLY = "link_only"


class User(models.Model):
    """Application user. Fully annotated for every validator generator,
    with a UUIDv7 primary key, enum default, scalar list, @map columns,
    @updatedAt, and relations of every cardinality.
    """

    id = models.TextField(primary_key=True, default=uuid7_str)
    """Primary key (UUIDv7)"""
    email = models.TextField(unique=True)
    """Unique login email"""
    name = models.TextField()
    """Display name"""
    role = models.TextField(choices=Role.choices, default=Role.VIEWER, db_default=Role.VIEWER)
    interests = ArrayField(models.TextField(), default=list, db_default=[])
    created_at = UtcDateTimeField(db_column_type="timestamp(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    updated_at = UtcAutoNowDateTimeField(db_column_type="timestamp(3)", auto_now=True)
    objects = AutoNowQuerySet.as_manager()

    class Meta:
        db_table = "users"


class Profile(models.Model):
    """One-to-one relation with native @db.* types, literal defaults,
    and optional scalars of every flavour. ConfigDict passthrough: the
    Pydantic model rejects unknown keys (extra='forbid').
    """

    id = models.TextField(primary_key=True, default=cuid2_str)
    user = models.OneToOneField("User", on_delete=models.CASCADE, related_name="profile")
    bio = models.TextField(null=True)
    nickname = models.CharField(max_length=64, default="anonymous", db_default="anonymous")
    age = models.SmallIntegerField(null=True)
    balance = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0"), db_default=Decimal("0"))
    verified = models.BooleanField(default=False, db_default=False)
    meta = models.JSONField(null=True)
    avatar = models.BinaryField(null=True)
    last_seen = models.DateTimeField(null=True)

    class Meta:
        db_table = "Profile"


class Post(models.Model):
    """@@map + @map column names, FK with a referential action,
    mapped-enum default, and an implicit many-to-many to Tag.
    """

    id = models.TextField(primary_key=True, default=uuid4_str)
    """Primary key"""
    title = models.TextField()
    """Article title"""
    content = models.TextField(null=True)
    visibility = models.TextField(choices=Visibility.choices, default=Visibility.LINK_ONLY, db_default=Visibility.LINK_ONLY)
    published = models.BooleanField(default=False, db_default=False)
    view_count = models.IntegerField(default=0, db_default=0)
    author = models.ForeignKey("User", on_delete=models.CASCADE, related_name="posts", db_index=False)
    tags: "models.ManyToManyField[Tag, PostToTag]" = models.ManyToManyField("Tag", through="PostToTag", related_name="posts")
    created_at = UtcDateTimeField(db_column_type="timestamp(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))

    class Meta:
        db_table = "posts"
        indexes = [
            models.Index(fields=["author"]),
        ]


class Tag(models.Model):
    """Implicit many-to-many partner of Post (join table `_PostToTag`)."""

    id = models.AutoField(primary_key=True)
    label = models.TextField(unique=True)

    class Meta:
        db_table = "Tag"


class Comment(models.Model):
    """Two foreign keys with different referential actions
    (Cascade vs SetNull) and a composite index.
    """

    id = models.AutoField(primary_key=True)
    body = models.TextField()
    post = models.ForeignKey("Post", on_delete=models.CASCADE, related_name="comments", db_index=False)
    author = models.ForeignKey("User", on_delete=models.SET_NULL, related_name="comments", null=True, db_index=False)
    created_at = UtcDateTimeField(db_column_type="timestamp(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))

    class Meta:
        db_table = "comments"
        indexes = [
            models.Index(fields=["post", "created_at"]),
        ]


class Follow(models.Model):
    """Composite primary key + two named relations to the same model."""

    pk = models.CompositePrimaryKey("follower_id", "following_id")
    follower = models.ForeignKey("User", on_delete=models.CASCADE, related_name="following", db_index=False)
    following = models.ForeignKey("User", on_delete=models.CASCADE, related_name="followers", db_index=False)
    since = UtcDateTimeField(db_column_type="timestamp(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))

    class Meta:
        db_table = "follows"


class Category(models.Model):
    """Self-relation (adjacency-list tree) with a composite unique."""

    id = models.AutoField(primary_key=True)
    name = models.TextField()
    parent = models.ForeignKey("self", on_delete=models.SET_NULL, related_name="children", null=True, db_index=False)

    class Meta:
        db_table = "Category"
        constraints = [
            models.UniqueConstraint(fields=["parent", "name"], name="Category_parent_id_name_key"),
        ]


class Order(models.Model):
    """BigInt autoincrement primary key (bigserial) and money as Decimal."""

    id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey("User", on_delete=models.RESTRICT, related_name="orders", db_index=False)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    placed_at = UtcDateTimeField(db_column_type="timestamp(3)", default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))

    class Meta:
        db_table = "orders"


class OrderItem(models.Model):
    """Child of Order with a composite unique constraint."""

    id = models.BigAutoField(primary_key=True)
    order = models.ForeignKey("Order", on_delete=models.CASCADE, related_name="items", db_index=False)
    sku = models.CharField(max_length=32)
    qty = models.IntegerField(default=1, db_default=1)
    price = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        db_table = "order_items"
        constraints = [
            models.UniqueConstraint(fields=["order", "sku"], name="order_items_order_id_sku_key"),
        ]


class AuditLog(models.Model):
    """DB-side generated defaults (dbgenerated) plus Json / Bytes payloads."""

    id = models.UUIDField(primary_key=True, db_default=RawSQL("gen_random_uuid()", []))
    action = models.TextField()
    payload = models.JSONField(default=dict)
    signature = models.BinaryField(null=True)
    logged_at = UtcDateTimeField(db_column_type="timestamp(3)", db_default=RawSQL("now()", []))

    class Meta:
        db_table = "audit_logs"


class Actor(models.Model):
    """Named implicit many-to-many: the join table is `_cast`,
    not `_ActorToFilm`.
    """

    id = models.AutoField(primary_key=True)
    name = models.TextField()
    films: "models.ManyToManyField[Film, Cast]" = models.ManyToManyField("Film", through="Cast", related_name="actors")

    class Meta:
        db_table = "Actor"


class Film(models.Model):
    id = models.AutoField(primary_key=True)
    title = models.TextField()

    class Meta:
        db_table = "Film"


class PostToTag(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Post", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Tag", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_PostToTag"
        indexes = [
            models.Index(fields=["b"]),
        ]


class Cast(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Actor", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Film", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_cast"
        indexes = [
            models.Index(fields=["b"]),
        ]
