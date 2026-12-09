"""Vercel and Supabase tokens are used without the whitespace a secret may carry."""

import os

import h11
import pytest
from fastapi import HTTPException
from pydantic import SecretStr

from api import routes
from tools import edit_key

KEY = "k" * 43


@pytest.mark.parametrize("raw", ["tok\n", "  tok", "tok\r\n", "\ttok "])
def test_token_loses_surrounding_whitespace(monkeypatch, raw):
    monkeypatch.setenv("VERCEL_TOKEN", raw)
    assert routes.env_token("VERCEL_TOKEN") == "tok"


@pytest.mark.parametrize("raw", [None, "", "  \n"])
def test_unset_or_blank_token_is_none(monkeypatch, raw):
    if raw is None:
        monkeypatch.delenv("SUPABASE_ACCESS_TOKEN", raising=False)
    else:
        monkeypatch.setenv("SUPABASE_ACCESS_TOKEN", raw)
    assert routes.env_token("SUPABASE_ACCESS_TOKEN") is None


def request_with(auth: str) -> h11.Request:
    # h11 is what httpx sends HTTP/1.1 requests with; it checks every header.
    return h11.Request(method="GET", target="/", headers=[("Host", "x"), ("Authorization", auth)])


def test_stripped_token_is_a_valid_header(monkeypatch):
    """The bug this guards against: httpx refuses a header value with a line
    break, so a token kept with its newline failed every Vercel call."""
    monkeypatch.setenv("VERCEL_TOKEN", "tok\n")
    with pytest.raises(h11.LocalProtocolError):
        request_with(f"Bearer {os.environ['VERCEL_TOKEN']}")
    request_with(f"Bearer {routes.env_token('VERCEL_TOKEN')}")


def test_edit_key_check_reads_vercel_with_the_stripped_token(monkeypatch):
    monkeypatch.setenv("VERCEL_TOKEN", "tok\n")
    seen = []

    def read(token, app, name):
        seen.append(token)
        return edit_key.hash_key(KEY)

    routes.check_edit_key("notes-abc123", SecretStr(KEY), read=read)
    assert seen == ["tok"]


def test_blank_vercel_token_means_changes_are_unavailable(monkeypatch):
    monkeypatch.setenv("VERCEL_TOKEN", " \n")
    with pytest.raises(HTTPException) as refused:
        routes.check_edit_key("notes-abc123", SecretStr(KEY), read=lambda *a: None)
    assert refused.value.status_code == 503


def test_trial_database_sweep_uses_the_stripped_token(monkeypatch):
    monkeypatch.setenv("VERCEL_TOKEN", "tok\r\n")
    deleted = []
    monkeypatch.setattr(
        routes, "delete_database", lambda token, name: deleted.append((token, name))
    )
    monkeypatch.setattr(routes, "sweep_databases", lambda ledger, delete: delete("db-1"))
    routes._sweep_trial_databases(ledger=None)
    assert deleted == [("tok", "db-1")]


def test_build_gets_stripped_vercel_and_supabase_settings(tmp_path, monkeypatch):
    from types import SimpleNamespace

    from fastapi.testclient import TestClient

    from api.main import app

    monkeypatch.setenv("VERCEL_TOKEN", "tok\n")
    monkeypatch.setenv("VERCEL_SUPABASE_CONFIG_ID", " icfg_abc\n")
    monkeypatch.setenv("SUPABASE_ACCESS_TOKEN", "sbp_xyz\r\n")
    graphs = []
    monkeypatch.setattr(routes, "check_key", lambda provider, key: None)
    monkeypatch.setattr(routes, "check_rate_limit", lambda request: None)
    monkeypatch.setattr(routes, "has_capacity", lambda: True)
    monkeypatch.setattr(routes, "make_models", lambda *a: None)
    monkeypatch.setattr(routes, "build_graph", lambda *a, **kw: graphs.append(kw))
    monkeypatch.setattr(routes, "submit", lambda *a: None)
    settings = SimpleNamespace(
        workspaces_dir=tmp_path, builder_mode="loop", graph_recursion_limit=50
    )
    app.dependency_overrides[routes.get_settings] = lambda: settings
    app.dependency_overrides[routes.get_agent_limits] = lambda: None
    try:
        response = TestClient(app).post(
            "/api/build",
            json={"prompt": "A notes app", "provider": "anthropic", "api_key": "sk-ant-x"},
        )
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 202
    assert graphs[0]["vercel_token"] == "tok"
    assert graphs[0]["supabase_config_id"] == "icfg_abc"
    assert graphs[0]["supabase_access_token"] == "sbp_xyz"
