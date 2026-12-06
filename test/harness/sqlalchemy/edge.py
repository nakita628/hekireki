"""Compiles the models test/prisma/sqlalchemy.prisma gives into edge/: a key on a prefix of a column
is written as Prisma Migrate writes it, for MySQL and for MariaDB, and a plain key elsewhere; and
a model on itself whose column two foreign keys share, one of them composite, loads the row each
of them points at.

Usage: python edge.py"""

import importlib.util
import sys
from pathlib import Path

from sqlalchemy.dialects import mysql, sqlite
from sqlalchemy.dialects.mysql import mariadb
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, configure_mappers
from sqlalchemy.schema import CreateTable

spec = importlib.util.spec_from_file_location("models_edge", Path(__file__).parent / "edge" / "models.py")
assert spec is not None and spec.loader is not None
models = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = models
spec.loader.exec_module(models)
configure_mappers()

tables = models.Base.metadata.tables
for dialect in (mysql.dialect(), mariadb.MariaDBDialect()):
    doc = str(CreateTable(tables["Doc"]).compile(dialect=dialect))
    assert "PRIMARY KEY (`key`(100))" in doc, doc
    pair = str(CreateTable(tables["Pair"]).compile(dialect=dialect))
    assert "PRIMARY KEY (a(50), b)" in pair, pair
    whole = str(CreateTable(tables["Whole"]).compile(dialect=dialect))
    assert "PRIMARY KEY (code)" in whole, whole
plain = str(CreateTable(tables["Pair"]).compile(dialect=sqlite.dialect()))
assert "PRIMARY KEY (a, b)" in plain, plain

Groups = models.Groups
engine = create_engine("sqlite://")
models.Base.metadata.create_all(engine, tables=[tables["groups"]])
with Session(engine) as session:
    session.add_all(
        [
            Groups(id=1, is_root=True),
            Groups(id=2, is_root=False, parent_id=1, parent_is_root=True),
        ]
    )
    session.commit()
    child = session.get(Groups, 2)
    assert child is not None
    assert child.single_level is not None and child.single_level.id == 1, child.single_level
    assert child.parent is not None and child.parent.id == 1, child.parent
    root = session.get(Groups, 1)
    assert root is not None
    assert [group.id for group in root.subgroups] == [2], root.subgroups
    assert [group.id for group in root.children] == [2], root.children
    session.add(Groups(id=3, is_root=False, single_level=root))
    session.commit()
    third = session.get(Groups, 3)
    assert third is not None
    assert (third.parent_id, third.parent_is_root) == (1, True), third

print("ok: a key on a column prefix compiles as Prisma Migrate writes it, and groups loads its parent")
