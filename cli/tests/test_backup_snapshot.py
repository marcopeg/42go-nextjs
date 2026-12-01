from pathlib import Path

import pytest

from fortytwogo_cli.backup import core


def test_backup_uses_consistent_read_only_snapshot_and_never_overwrites(tmp_path: Path, monkeypatch):
    calls = []

    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def execute(self, query):
            calls.append(query)

    monkeypatch.setattr(core.psycopg, "connect", lambda *_a, **_k: Connection())
    monkeypatch.setattr(core, "get_backup_database_url", lambda: "fixture-only")

    def catalog(_connection):
        assert calls == ["SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"]
        return core.Catalog(tables=(), foreign_keys=())

    monkeypatch.setattr(core, "load_catalog", catalog)
    monkeypatch.setattr(core, "render_dump", lambda *_: "BEGIN;\nCOMMIT;\n")
    monkeypatch.setattr(core, "get_utc_timestamp", lambda: "20261027T200000Z")
    result = core.run_backup("full", tmp_path)
    assert result.output_path.stat().st_mode & 0o777 == 0o600
    assert result.output_path.read_text() == "BEGIN;\nCOMMIT;\n"
    calls.clear()
    with pytest.raises(FileExistsError):
        core.run_backup("full", tmp_path)
    assert result.output_path.read_text() == "BEGIN;\nCOMMIT;\n"
