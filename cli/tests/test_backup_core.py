from __future__ import annotations

from pathlib import Path
import shutil

import pytest

from fortytwogo_cli.backup import core


def table(oid: str, schema: str, name: str) -> core.Table:
    return core.Table(oid=oid, schema=schema, name=name, kind="r", columns=("id",), primary_keys=("id",))


def test_select_tables_light_excludes_heavy_tables_and_dependents() -> None:
    users = table("1", "auth", "users")
    books = table("2", "lingocafe", "books")
    pages = table("3", "lingocafe", "books_pages")
    progress = table("4", "lingocafe", "books_progress")
    quicklist = table("5", "quicklist", "projects")
    catalog = core.Catalog(
        tables=(users, books, pages, progress, quicklist),
        foreign_keys=(
            core.ForeignKey(child_oid=pages.oid, parent_oid=books.oid),
            core.ForeignKey(child_oid=progress.oid, parent_oid=pages.oid),
        ),
    )

    selected, excluded = core.select_tables(catalog, "light")

    assert [core.table_key(item) for item in selected] == ["auth.users", "quicklist.projects"]
    assert {item.name for item in excluded} == {
        "lingocafe.books",
        "lingocafe.books_pages",
        "lingocafe.books_progress",
    }


def test_sort_tables_by_dependency_orders_parents_before_children() -> None:
    parent = table("1", "auth", "users")
    child = table("2", "auth", "accounts")

    ordered = core.sort_tables_by_dependency(
        [child, parent],
        [core.ForeignKey(child_oid=child.oid, parent_oid=parent.oid)],
    )

    assert ordered == [parent, child]


def test_load_catalog_preserves_foreign_key_deferrability() -> None:
    class Connection:
        def execute(self, query):
            self.query = query
            return self

        def fetchall(self):
            if "FROM pg_constraint" in self.query:
                assert "condeferrable AS deferrable" in self.query
                return [
                    {"child_oid": "1", "parent_oid": "2", "deferrable": True},
                    {"child_oid": "2", "parent_oid": "1", "deferrable": False},
                ]
            return []

    catalog = core.load_catalog(Connection())

    assert catalog.foreign_keys == (
        core.ForeignKey("1", "2", deferrable=True),
        core.ForeignKey("2", "1"),
    )


def test_sort_tables_breaks_deferred_cycle_and_preserves_immediate_dependencies() -> None:
    question = table("1", "lingocafe", "questionnaire_questions")
    revision = table("2", "lingocafe", "questionnaire_question_revisions")
    answer = table("3", "lingocafe", "questionnaire_answers")

    ordered = core.sort_tables_by_dependency(
        [answer, revision, question],
        [
            core.ForeignKey(question.oid, revision.oid, deferrable=True),
            core.ForeignKey(revision.oid, question.oid),
            core.ForeignKey(answer.oid, revision.oid),
        ],
    )

    assert ordered == [question, revision, answer]


def test_sort_tables_still_rejects_immediate_cycles() -> None:
    parent = table("1", "test", "parents")
    child = table("2", "test", "children")

    with pytest.raises(RuntimeError, match="Cycle or unresolved dependency"):
        core.sort_tables_by_dependency(
            [parent, child],
            [core.ForeignKey(parent.oid, child.oid), core.ForeignKey(child.oid, parent.oid)],
        )


def test_light_exclusion_propagates_through_deferred_foreign_keys() -> None:
    books = table("1", "lingocafe", "books")
    child = table("2", "lingocafe", "book_refs")
    catalog = core.Catalog(
        tables=(books, child),
        foreign_keys=(core.ForeignKey(child.oid, books.oid, deferrable=True),),
    )

    selected, excluded = core.select_tables(catalog, "light")

    assert selected == []
    assert {item.name for item in excluded} == {"lingocafe.books", "lingocafe.book_refs"}


@pytest.mark.parametrize("mode", ["full", "light"])
def test_dump_defers_constraints_before_inserting_rows(monkeypatch, mode) -> None:
    question = table("1", "lingocafe", "questionnaire_questions")
    insert = 'INSERT INTO "lingocafe"."questionnaire_questions" ("id") VALUES (\'1\');'
    monkeypatch.setattr(core, "build_insert_statements", lambda connection, table: [insert])

    dump = core.render_dump(None, mode, [question], [])

    assert dump.index("BEGIN;") < dump.index("SET CONSTRAINTS ALL DEFERRED;") < dump.index(insert)
    assert dump.index(insert) < dump.index("COMMIT;")


def test_resolve_dump_path_uses_bare_filename_from_dumps_dir(tmp_path: Path) -> None:
    dumps_dir = tmp_path / "backups"
    dumps_dir.mkdir()
    dump = dumps_dir / "20260610T120000Z.dump.light.sql"
    dump.write_text("-- dump")

    assert core.resolve_dump_path(dump.name, dumps_dir) == dump


def test_resolve_dump_path_reports_bare_filename_lookup(tmp_path: Path) -> None:
    with pytest.raises(RuntimeError, match="Also tried"):
        core.resolve_dump_path("missing.dump.light.sql", tmp_path)


def test_list_available_backups_sorts_newest_first(tmp_path: Path) -> None:
    older = tmp_path / "20260609T120000Z.dump.full.sql"
    newer = tmp_path / "20260610T120000Z.dump.light.sql"
    ignored = tmp_path / "notes.txt"
    older.write_text("-- old")
    newer.write_text("-- new")
    ignored.write_text("no")

    assert core.list_available_backups(tmp_path) == [newer, older]


def test_anonymize_connection_string_masks_password() -> None:
    value = "postgres://dbuser:super-secret@localhost:5432/app?sslmode=require"

    masked = core.anonymize_connection_string(value)

    assert masked == "postgres://dbuser:***@localhost:5432/app?sslmode=require"
    assert "super-secret" not in masked


def test_strip_dynamic_notes_tables_and_injects_event_partitions(tmp_path: Path) -> None:
    dump = tmp_path / "dump.sql"
    dump.write_text(
        "\n".join(
            [
                "BEGIN;",
                "TRUNCATE TABLE",
                '  "notes"."notes_123",',
                '  "auth"."users"',
                "RESTART IDENTITY CASCADE;",
                "",
                "-- data: notes.notes_123",
                'INSERT INTO "notes"."notes_123" ("id") VALUES (\'1\');',
                "",
                "-- data: events.events",
                'INSERT INTO "events"."events" ("created_at", "id") VALUES (\'2026-06-10 12:00:00+00\', \'1\');',
                "COMMIT;",
                "",
            ]
        )
    )

    prepared = core.strip_dynamic_notes_tables(dump)
    try:
        content = prepared.dump_path.read_text()
    finally:
        if prepared.cleanup_dir:
            shutil.rmtree(prepared.cleanup_dir, ignore_errors=True)

    assert prepared.stripped_tables == 1
    assert prepared.stripped_data_sections == 1
    assert prepared.event_partitions == 1
    assert '"notes"."notes_123"' not in content
    assert 'CREATE TABLE IF NOT EXISTS "events"."events_202606"' in content
