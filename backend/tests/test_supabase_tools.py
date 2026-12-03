import base64

import httpx
import pytest

from tools import supabase
from tools.vercel import collect_files

KEYS = {
    "VITE_SUPABASE_URL": "https://abc.supabase.co",
    "VITE_SUPABASE_ANON_KEY": "anon",
    "POSTGRES_URL_NON_POOLING": "postgres://u:p@h/db",
    "SUPABASE_SERVICE_ROLE_KEY": "service",
}


class FakeVercel:
    """Answers the Vercel calls the provisioning makes and records them."""

    def __init__(self, project_exists=False, statuses=("available",), keys=KEYS):
        self.calls = []
        self.project_exists = project_exists
        self.statuses = list(statuses)
        self.keys = keys

    def __call__(self, method, url, **kwargs):
        path = url.replace(supabase.API, "")
        self.calls.append((method, path, kwargs.get("json")))
        request = httpx.Request(method, url)

        def reply(status, body):
            return httpx.Response(status, json=body, request=request)

        if method == "POST" and path == "/v11/projects":
            return reply(409, {}) if self.project_exists else reply(200, {"id": "prj_new"})
        if method == "GET" and path.startswith("/v9/projects/"):
            return reply(200, {"id": "prj_old"})
        if path == "/v1/storage/stores/integration/direct":
            return reply(200, {"store": {"id": "store_1", "status": self.statuses.pop(0)}})
        if path == "/storage/stores/store_1":
            return reply(200, {"store": {"id": "store_1", "status": self.statuses.pop(0)}})
        if path.endswith("/connections"):
            return reply(200, {})
        if path.endswith("/env"):
            return reply(200, {"envs": [{"id": f"env_{k}", "key": k} for k in self.keys]})
        if "/env/env_" in path:
            key = path.rsplit("env_", 1)[1]
            return reply(200, {"key": key, "value": self.keys[key]})
        return reply(404, {"error": "unexpected call"})


@pytest.fixture
def vercel(monkeypatch):
    fake = FakeVercel()
    install(monkeypatch, fake)
    return fake


def install(monkeypatch, fake):
    monkeypatch.setattr(supabase.httpx, "post", lambda url, **kw: fake("POST", url, **kw))
    monkeypatch.setattr(supabase.httpx, "get", lambda url, **kw: fake("GET", url, **kw))
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)


def test_provision_creates_connects_and_returns_the_keys(vercel):
    env = supabase.provision("tok", "guestbook-abc123", "icfg_1")

    assert env == KEYS
    project = next(body for m, p, body in vercel.calls if p == "/v11/projects")
    assert project["name"] == "vyskar-guestbook-abc123"  # the project deploy_app uses
    create = next(body for m, p, body in vercel.calls if p.endswith("/integration/direct"))
    assert create["name"] == "guestbook-abc123"
    assert create["integrationConfigurationId"] == "icfg_1"
    assert create["metadata"] == {"region": "bom1", "publicEnvVarPrefix": "VITE_"}
    connect = next(body for m, p, body in vercel.calls if p.endswith("/connections"))
    assert connect == {
        "projectId": "prj_new",
        "envVarEnvironments": ["production", "preview", "development"],
        "makeEnvVarsSensitive": False,
    }


def test_an_existing_project_is_reused(monkeypatch):
    fake = FakeVercel(project_exists=True)
    install(monkeypatch, fake)
    supabase.provision("tok", "guestbook-abc123", "icfg_1")
    connect = next(body for m, p, body in fake.calls if p.endswith("/connections"))
    assert connect["projectId"] == "prj_old"


def test_waits_until_the_database_is_available(monkeypatch):
    fake = FakeVercel(statuses=("initializing", "initializing", "available"))
    install(monkeypatch, fake)
    assert supabase.create_database("tok", "x", "icfg_1") == "store_1"


def test_a_database_in_error_raises(monkeypatch):
    install(monkeypatch, FakeVercel(statuses=("initializing", "error")))
    with pytest.raises(RuntimeError, match="is error"):
        supabase.create_database("tok", "x", "icfg_1")


def test_missing_keys_raise(monkeypatch):
    install(monkeypatch, FakeVercel(keys={"VITE_SUPABASE_URL": "https://abc.supabase.co"}))
    with pytest.raises(RuntimeError, match="VITE_SUPABASE_ANON_KEY"):
        supabase.provision("tok", "x", "icfg_1")


def test_env_file_has_only_the_browser_keys(tmp_path):
    supabase.write_env_file(tmp_path, KEYS)
    text = (tmp_path / ".env.local").read_text()
    assert "VITE_SUPABASE_URL=https://abc.supabase.co" in text
    assert "VITE_SUPABASE_ANON_KEY=anon" in text
    assert "service" not in text and "postgres" not in text


def test_env_files_are_never_deployed(tmp_path):
    (tmp_path / "index.html").write_text("<div></div>")
    (tmp_path / ".env.local").write_text("VITE_SUPABASE_ANON_KEY=anon\n")
    files = [f["file"] for f in collect_files(tmp_path)]
    assert files == ["index.html"]
    assert base64.b64decode(collect_files(tmp_path)[0]["data"]) == b"<div></div>"


class FakeConnection:
    def __init__(self, log, fail_on=None):
        self.log = log
        self.fail_on = fail_on

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.log.append("rollback" if exc[0] else "commit")

    def execute(self, sql):
        if self.fail_on and self.fail_on in sql:
            raise ValueError("syntax error at or near")
        self.log.append(sql)


def migrations(tmp_path, files):
    folder = tmp_path / "supabase" / "migrations"
    folder.mkdir(parents=True)
    for name, sql in files.items():
        (folder / name).write_text(sql)


def test_migrations_run_in_name_order_each_committed(tmp_path):
    migrations(tmp_path, {"002_policies.sql": "create policy", "001_tables.sql": "create table"})
    log = []
    applied = supabase.apply_migrations(
        "postgres://x", tmp_path, connect=lambda url, autocommit: FakeConnection(log)
    )
    assert applied == ["001_tables.sql", "002_policies.sql"]
    assert log == ["create table", "commit", "create policy", "commit"]


def test_a_failing_migration_names_its_file_and_stops(tmp_path):
    migrations(tmp_path, {"001_ok.sql": "create table", "002_bad.sql": "creat policy", "003.sql": "x"})
    log = []
    with pytest.raises(RuntimeError, match="002_bad.sql: syntax error"):
        supabase.apply_migrations(
            "postgres://x",
            tmp_path,
            connect=lambda url, autocommit: FakeConnection(log, fail_on="creat policy"),
        )
    assert log == ["create table", "commit", "rollback"]


def test_no_migrations_folder_applies_nothing(tmp_path):
    assert supabase.apply_migrations("postgres://x", tmp_path) == []


def test_connecting_is_retried_while_the_new_database_starts(tmp_path, monkeypatch):
    import psycopg

    migrations(tmp_path, {"001_tables.sql": "create table"})
    log, attempts = [], []
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)

    def connect(url, autocommit):
        attempts.append(url)
        if len(attempts) < 3:
            raise psycopg.OperationalError("failed to check out a connection")
        return FakeConnection(log)

    assert supabase.apply_migrations("postgres://x", tmp_path, connect=connect) == ["001_tables.sql"]
    assert len(attempts) == 3


def test_connecting_gives_up_after_the_timeout(monkeypatch):
    import psycopg

    clock = iter(range(0, 1000, 30))
    monkeypatch.setattr(supabase.time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)

    def connect(url, autocommit):
        raise psycopg.OperationalError("still starting")

    with pytest.raises(psycopg.OperationalError):
        supabase.wait_for_connection("postgres://x", connect, timeout=120)


class DroppingConnection(FakeConnection):
    """The first `drops` executions are cut off, as when Postgres restarts."""

    def __init__(self, log, state):
        super().__init__(log)
        self.state = state

    def execute(self, sql):
        if self.state["drops"] > 0:
            self.state["drops"] -= 1
            import psycopg

            raise psycopg.errors.AdminShutdown("terminating connection due to administrator command")
        self.log.append(sql)


def test_a_migration_cut_off_by_a_restart_is_run_again(tmp_path, monkeypatch):
    migrations(tmp_path, {"001_tables.sql": "create table"})
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)
    log, state = [], {"drops": 2}

    applied = supabase.apply_migrations(
        "postgres://x", tmp_path, connect=lambda url, autocommit: DroppingConnection(log, state)
    )
    assert applied == ["001_tables.sql"]
    assert log == ["rollback", "rollback", "create table", "commit"]


def test_a_connection_that_keeps_dropping_gives_up(tmp_path, monkeypatch):
    migrations(tmp_path, {"001_tables.sql": "create table"})
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)
    state = {"drops": 99}
    with pytest.raises(RuntimeError, match="001_tables.sql: terminating connection"):
        supabase.apply_migrations(
            "postgres://x", tmp_path, connect=lambda url, autocommit: DroppingConnection([], state)
        )
    assert state["drops"] == 99 - supabase.MIGRATION_ATTEMPTS


def test_a_mistake_in_the_sql_is_not_retried(tmp_path, monkeypatch):
    migrations(tmp_path, {"001_bad.sql": "creat table"})
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)
    attempts = []

    def connect(url, autocommit):
        attempts.append(1)
        return FakeConnection([], fail_on="creat table")

    with pytest.raises(RuntimeError, match="001_bad.sql"):
        supabase.apply_migrations("postgres://x", tmp_path, connect=connect)
    assert len(attempts) == 1


def test_the_database_and_the_deploy_use_the_same_project(vercel, monkeypatch, tmp_path):
    from tools import vercel as vercel_tools

    deployed = []
    monkeypatch.setattr(vercel_tools, "create_deployment", lambda t, project, files: deployed.append(project) or {"id": "d1"})
    monkeypatch.setattr(vercel_tools, "wait_until_ready", lambda t, i: {"readyState": "READY"})
    monkeypatch.setattr(vercel_tools, "add_domain", lambda t, p, d: {})

    supabase.provision("tok", "guestbook-abc123", "icfg_1")
    vercel_tools.deploy_app("tok", tmp_path, "guestbook-abc123")

    connected_to = next(b["name"] for m, p, b in vercel.calls if p == "/v11/projects")
    assert deployed == [connected_to]


def test_project_ref_comes_from_the_url():
    assert supabase.project_ref("https://abcdefghijkl.supabase.co") == "abcdefghijkl"


def test_signups_without_confirmation_patch_the_auth_config(monkeypatch):
    calls = []
    request = httpx.Request("PATCH", "https://api.supabase.com")
    replies = iter([httpx.Response(404, request=request), httpx.Response(200, json={}, request=request)])

    def patch(url, **kw):
        calls.append((url, kw["json"], kw["headers"]["Authorization"]))
        return next(replies)

    monkeypatch.setattr(supabase.httpx, "patch", patch)
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)
    supabase.allow_signups_without_confirmation("sbp_x", "https://abcdefghijkl.supabase.co")
    assert calls[-1] == (
        "https://api.supabase.com/v1/projects/abcdefghijkl/config/auth",
        {"mailer_autoconfirm": True},
        "Bearer sbp_x",
    )
    assert len(calls) == 2  # a new project's 404 is retried


def test_a_refused_access_token_is_not_retried(monkeypatch):
    request = httpx.Request("PATCH", "https://api.supabase.com")
    calls = []
    monkeypatch.setattr(
        supabase.httpx,
        "patch",
        lambda url, **kw: calls.append(1) or httpx.Response(401, text="unauthorized", request=request),
    )
    with pytest.raises(RuntimeError, match="refused the access token"):
        supabase.allow_signups_without_confirmation("bad", "https://abcdefghijkl.supabase.co")
    assert len(calls) == 1


def test_delete_database_disconnects_then_deletes_by_name(monkeypatch):
    calls = []
    request = httpx.Request("GET", supabase.API)

    def get(url, **kw):
        calls.append(("GET", url.replace(supabase.API, "")))
        stores = [{"id": "s1", "name": "notes-abc"}, {"id": "s2", "name": "keep-me"}]
        return httpx.Response(200, json={"stores": stores}, request=request)

    def delete(url, **kw):
        calls.append(("DELETE", url.replace(supabase.API, "")))
        return httpx.Response(204, request=request)

    monkeypatch.setattr(supabase.httpx, "get", get)
    monkeypatch.setattr(supabase.httpx, "delete", delete)
    assert supabase.delete_database("tok", "notes-abc") is True
    assert calls[1:] == [
        ("DELETE", "/v1/storage/stores/s1/connections"),
        ("DELETE", "/v1/storage/stores/integration/s1"),
    ]
    assert supabase.delete_database("tok", "missing") is False


def test_migrations_that_already_ran_are_not_run_again(tmp_path):
    folder = tmp_path / "supabase" / "migrations"
    folder.mkdir(parents=True)
    (folder / "001_tables.sql").write_text("create table a ();")
    (folder / "002_more.sql").write_text("create table b ();")
    ran = []
    real = supabase.run_migration
    supabase.run_migration = lambda url, sql, connect=None: ran.append(sql)
    try:
        applied = supabase.apply_migrations("postgres://x", tmp_path, skip={"001_tables.sql"})
    finally:
        supabase.run_migration = real
    assert applied == ["002_more.sql"]
    assert ran == ["create table b ();"]


def _patch_replies(monkeypatch, *replies):
    """Answers the auth config PATCH with each reply in turn; an exception in
    the list is raised instead. Returns the list of calls made."""
    request = httpx.Request("PATCH", "https://api.supabase.com")
    queue = list(replies)
    calls = []

    def patch(url, **kw):
        calls.append(url)
        reply = queue.pop(0)
        if isinstance(reply, Exception):
            raise reply
        status, text = reply
        return httpx.Response(status, text=text, request=request)

    monkeypatch.setattr(supabase.httpx, "patch", patch)
    monkeypatch.setattr(supabase.time, "sleep", lambda s: None)
    return calls


def test_a_bad_request_stops_at_once_instead_of_waiting_out_the_timeout(monkeypatch):
    calls = _patch_replies(monkeypatch, (400, "mailer_autoconfirm is not a valid field"))
    with pytest.raises(RuntimeError, match="Supabase 400: mailer_autoconfirm"):
        supabase.allow_signups_without_confirmation("sbp_x", "https://abcdefghijkl.supabase.co")
    assert len(calls) == 1


@pytest.mark.parametrize("status", [404, 429, 500, 503])
def test_a_starting_project_or_rate_limit_is_retried(monkeypatch, status):
    calls = _patch_replies(monkeypatch, (status, "not yet"), (200, "{}"))
    supabase.allow_signups_without_confirmation("sbp_x", "https://abcdefghijkl.supabase.co")
    assert len(calls) == 2


def test_a_dropped_connection_is_retried(monkeypatch):
    calls = _patch_replies(monkeypatch, httpx.ConnectError("reset"), (200, "{}"))
    supabase.allow_signups_without_confirmation("sbp_x", "https://abcdefghijkl.supabase.co")
    assert len(calls) == 2


def test_retries_stop_with_the_last_answer_after_the_timeout(monkeypatch):
    calls = _patch_replies(monkeypatch, (503, "starting"), (503, "still starting"))
    clock = iter([0, 0, 200])
    monkeypatch.setattr(supabase.time, "monotonic", lambda: next(clock))
    with pytest.raises(RuntimeError, match="Supabase 503: still starting"):
        supabase.allow_signups_without_confirmation(
            "sbp_x", "https://abcdefghijkl.supabase.co", timeout=120
        )
    assert len(calls) == 2
