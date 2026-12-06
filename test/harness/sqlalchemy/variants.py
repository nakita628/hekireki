"""Compiles the models test/lang/setup.ts writes for SQLite and MySQL into variants/: every table's
DDL in its own dialect, and on SQLite the tables made for real in a database in memory. A column type
the dialect cannot render, or a default or key it refuses, fails here. The MySQL tables compile
under both dialect names a URL gives (mysql:// and mariadb://), each with Prisma's charset and
collation, and a non-key autoincrement() column with its AUTO_INCREMENT.

Usage: python variants.py <sqlite|mysql>"""

import importlib.util
import sys
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.dialects import mysql, sqlite
from sqlalchemy.dialects.mysql.mariadb import MariaDBDialect
from sqlalchemy.orm import configure_mappers
from sqlalchemy.schema import CreateIndex, CreateTable

provider = sys.argv[1]
spec = importlib.util.spec_from_file_location(
    f"models_{provider}", Path(__file__).parent / "variants" / provider / "models.py"
)
assert spec is not None and spec.loader is not None
models = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = models
spec.loader.exec_module(models)
configure_mappers()

dialects = [sqlite.dialect()] if provider == "sqlite" else [mysql.dialect(), MariaDBDialect()]
tables = models.Base.metadata.sorted_tables
for dialect in dialects:
    for table in tables:
        ddl = str(CreateTable(table).compile(dialect=dialect))
        if provider == "mysql":
            assert ddl.rstrip().endswith("CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci"), (
                f"{dialect.name}: {table.name} has no charset and collation"
            )
        for index in table.indexes:
            str(CreateIndex(index).compile(dialect=dialect))
    if provider == "mysql":
        # Counter.serial, a non-key autoincrement(): AUTO_INCREMENT, as Prisma Migrate makes it, on
        # the unique key CREATE TABLE writes (MySQL refuses one whose key comes after the table).
        counter = str(CreateTable(models.Base.metadata.tables["Counter"]).compile(dialect=dialect))
        assert "\tserial INTEGER NOT NULL AUTO_INCREMENT, " in counter, f"{dialect.name}: {counter}"
        assert "CONSTRAINT `Counter_serial_key` UNIQUE (serial)" in counter, f"{dialect.name}: {counter}"

if provider == "sqlite":
    engine = create_engine("sqlite://")
    models.Base.metadata.create_all(engine)

print(f"ok: {len(tables)} tables compile for {provider}")
