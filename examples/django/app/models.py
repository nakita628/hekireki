from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Any, TypeVar

from django.conf import settings
from django.db import models
from django.db.backends.base.base import BaseDatabaseWrapper
from django.db.models.expressions import RawSQL
from django.utils import timezone


class UtcDateTimeField(models.DateTimeField):  # type: ignore[type-arg]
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


def now_milliseconds() -> datetime:
    now = timezone.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Status(models.TextChoices):
    """Stored under names of its own."""

    DRAFT = "draft"
    PUBLISHED = "published"


class Author(models.Model):
    """`now()` and `@updatedAt` under `@map`: Prisma Client fills both itself, in UTC with
    milliseconds, whatever default the table has.
    """

    id = models.AutoField(primary_key=True)
    email = models.TextField(unique=True)
    created_at = UtcDateTimeField(default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    updated_at = UtcAutoNowDateTimeField(auto_now=True)
    objects = AutoNowQuerySet.as_manager()

    class Meta:
        db_table = "authors"


class Post(models.Model):
    """An optional DateTime that is filtered and sorted on, a literal DateTime default, and two
    `@updatedAt`: Prisma sets both on every write.
    """

    id = models.AutoField(primary_key=True)
    title = models.TextField()
    status = models.TextField(choices=Status.choices, default=Status.DRAFT, db_default=Status.DRAFT)
    author = models.ForeignKey("Author", on_delete=models.CASCADE, related_name="posts", db_index=False)
    published_at = UtcDateTimeField(null=True)
    embargo = UtcDateTimeField(default=datetime.fromisoformat("2020-01-01T00:00:00+00:00"))
    created_at = UtcDateTimeField(default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))
    updated_at = UtcAutoNowDateTimeField(auto_now=True)
    indexed_at = UtcAutoNowDateTimeField(auto_now=True)
    tags: "models.ManyToManyField[Tag, PostToTag]" = models.ManyToManyField("Tag", through="PostToTag", related_name="posts")
    objects = AutoNowQuerySet.as_manager()

    class Meta:
        db_table = "posts"
        indexes = [
            models.Index(fields=["published_at"]),
        ]


class Tag(models.Model):
    """The other side of an implicit many-to-many, through Prisma's `_PostToTag`."""

    id = models.AutoField(primary_key=True)
    name = models.TextField(unique=True)

    class Meta:
        db_table = "tags"


class Visit(models.Model):
    """A DateTime in a composite key: a row is found by the exact instant."""

    pk = models.CompositePrimaryKey("path", "at")
    path = models.TextField()
    at = UtcDateTimeField()
    note = models.TextField(null=True)

    class Meta:
        db_table = "visits"


class Clock(models.Model):
    """Every native type a DateTime can have. On SQLite each is the plain DateTime."""

    id = models.AutoField(primary_key=True)
    label = models.TextField(unique=True)
    at = UtcDateTimeField(null=True)
    precise = UtcDateTimeField(null=True)
    seconds = UtcDateTimeField(null=True)
    zoned = UtcDateTimeField(null=True)
    day = UtcDateTimeField(null=True)
    time = UtcDateTimeField(null=True)
    zoned_time = UtcDateTimeField(null=True)
    created_at = UtcDateTimeField(default=now_milliseconds, db_default=RawSQL("CURRENT_TIMESTAMP", []))

    class Meta:
        db_table = "clocks"


class PostToTag(models.Model):
    pk = models.CompositePrimaryKey("a_id", "b_id")
    a = models.ForeignKey("Post", on_delete=models.CASCADE, related_name="+", db_column="A", db_index=False)
    b = models.ForeignKey("Tag", on_delete=models.CASCADE, related_name="+", db_column="B", db_index=False)

    class Meta:
        db_table = "_PostToTag"
        indexes = [
            models.Index(fields=["b"]),
        ]
