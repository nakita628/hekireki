# The settings the SQLite and MySQL outputs of test/prisma/schema.prisma are type-checked with: each
# is an app of its own, so their models, which share names, load side by side. Nothing connects.
SECRET_KEY = "hekireki-django-harness"
INSTALLED_APPS = ["variants.sqlite", "variants.mysql"]
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
