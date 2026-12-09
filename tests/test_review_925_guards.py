"""Review fixes on PR 925: action_command type check, users lookup fails closed."""

import sqlite3

import pytest

import services.tenant as tenant_mod
from routes.alerts_routes import _valid_action


@pytest.mark.parametrize("bad", [["restart"], {"restart": 1}, None, 3])
def test_valid_action_rejects_non_strings(bad):
    assert _valid_action(bad) is False


def test_valid_action_accepts_known_command():
    assert _valid_action("restart") is True


class _Conn:
    def __init__(self, err):
        self.err = err

    def execute(self, *_):
        raise self.err

    def close(self):
        pass


def test_users_lookup_error_fails_closed(monkeypatch):
    monkeypatch.setattr(
        tenant_mod, "_db_conn", lambda: _Conn(sqlite3.DatabaseError("disk I/O error"))
    )
    assert tenant_mod.registered_users_exist() is True


def test_missing_users_table_is_open_mode(monkeypatch):
    monkeypatch.setattr(
        tenant_mod,
        "_db_conn",
        lambda: _Conn(sqlite3.OperationalError("no such table: users")),
    )
    assert tenant_mod.registered_users_exist() is False
