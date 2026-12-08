import json

from agents.database import (
    DATABASE_ENV,
    LOGINS_FAILED,
    NOT_SET_UP,
    PROVISION_FAILED,
    after_database,
    after_migrations,
    make_database,
    make_migrations,
)

KEYS = {
    "VITE_SUPABASE_URL": "https://abc.supabase.co",
    "VITE_SUPABASE_ANON_KEY": "anon",
    "POSTGRES_URL_NON_POOLING": "postgres://u:p@h/db",
    "SUPABASE_SERVICE_ROLE_KEY": "service",
}


def job(tmp_path, storage="supabase"):
    return {
        "job_id": "26-11-13-1794-abcdef1234",
        "workspace_dir": str(tmp_path),
        "requirements": {"app_summary": "A guestbook for visitors"},
        "architecture": {"storage": storage},
    }


def test_apps_without_supabase_pass_through(tmp_path):
    def never(*args):
        raise AssertionError("no database for this app")

    for storage in ("none", "local_storage"):
        state = job(tmp_path, storage)
        assert make_database("tok", "icfg", provision=never)(state) == {}
        assert make_migrations(apply=never)(state) == {}
    assert not (tmp_path / ".env.local").exists()


def test_creates_the_database_and_keeps_keys_out_of_state(tmp_path):
    names = []

    def provision(token, name, config_id):
        names.append((token, name, config_id))
        return KEYS

    out = make_database("tok", "icfg_1", provision=provision)(job(tmp_path))

    assert names == [("tok", "guestbook-visitors-abcdef", "icfg_1")]
    assert out == {"database_name": "guestbook-visitors-abcdef"}
    assert "anon" not in str(out) and "postgres" not in str(out)
    assert "VITE_SUPABASE_ANON_KEY=anon" in (tmp_path / ".env.local").read_text()
    assert (tmp_path / DATABASE_ENV).read_text().strip() == "postgres://u:p@h/db"
    assert after_database(out) == "builder"


def logged(capsys, event="database_failed"):
    """The JSON events of that kind written to stdout."""
    out = capsys.readouterr().out.splitlines()
    lines = [json.loads(line) for line in out if line.startswith("{")]
    return [line for line in lines if line["event"] == event]


def test_missing_setup_ends_the_job_with_a_clear_reason(tmp_path, capsys):
    out = make_database(None, "icfg_1")(job(tmp_path))
    assert out["database_error"] == NOT_SET_UP
    assert "errors" not in out  # runs alongside the test planner
    assert after_database(out) == "__end__"
    # The visitor isn't told about Vyskar's settings; the logs are.
    assert "VERCEL" not in out["database_error"]
    [event] = logged(capsys)
    assert event["job_id"] == "26-11-13-1794-abcdef1234"
    assert event["reason"] == "not_set_up"
    assert "VERCEL_SUPABASE_CONFIG_ID" in event["detail"]


def test_a_failed_provision_ends_the_job(tmp_path, capsys):
    def provision(*args):
        raise RuntimeError("Vercel 402: payment required")

    out = make_database("tok", "icfg_1", provision=provision)(job(tmp_path))
    assert out["database_error"] == PROVISION_FAILED
    assert "Vercel" not in out["database_error"]
    assert after_database(out) == "__end__"
    [event] = logged(capsys)
    assert event["reason"] == "provision_failed"
    assert event["detail"] == "Vercel 402: payment required"


def test_a_long_provider_reply_is_cut_in_the_logs(tmp_path, capsys):
    def provision(*args):
        raise RuntimeError("Vercel 500: " + "x" * 5000)

    make_database("tok", "icfg_1", provision=provision)(job(tmp_path))
    [event] = logged(capsys)
    assert len(event["detail"]) == 500


def test_migrations_use_the_saved_connection_string(tmp_path):
    (tmp_path / DATABASE_ENV).write_text("postgres://u:p@h/db\n")
    seen = []

    def apply(url, job_dir, skip=()):
        seen.append((url, str(job_dir)))
        return ["001_tables.sql"]

    out = make_migrations(apply=apply)(job(tmp_path))
    assert seen == [("postgres://u:p@h/db", str(tmp_path))]
    assert out == {"migrations_applied": ["001_tables.sql"]}
    assert after_migrations(out) == "build_done"


def test_a_failed_migration_ends_the_job(tmp_path):
    (tmp_path / DATABASE_ENV).write_text("postgres://u:p@h/db\n")

    def apply(url, job_dir, skip=()):
        raise RuntimeError("002_policies.sql: syntax error")

    out = make_migrations(apply=apply)(job(tmp_path))
    assert out["database_error"] == "A database migration failed: 002_policies.sql: syntax error"
    assert after_migrations(out) == "__end__"


def test_a_database_failure_is_the_jobs_reason():
    from api.jobs import _outcome

    status, reason = _outcome({"database_error": PROVISION_FAILED})
    assert status == "failed"
    assert reason == PROVISION_FAILED


def test_the_job_view_names_the_database_but_holds_no_keys():
    from api import jobs

    jobs.create_job("db-1", "a guestbook", "loop")
    jobs._update("db-1", state={"database_name": "guestbook-abc123", "deploy_url": "https://x"})
    view = jobs.public_view(jobs.get_job("db-1"))
    assert view["database_name"] == "guestbook-abc123"
    assert not any("KEY" in k or "POSTGRES" in k for k in view)


def test_the_free_database_limit_gets_a_clear_message(tmp_path, capsys):
    from agents.database import LIMIT_REACHED

    def provision(*args):
        raise RuntimeError(
            'Vercel 400: {"error":{"code":"validation_error","message":"The following organization '
            "members have reached their maximum limits for the number of active free projects within "
            'organizations where they are an administrator or owner: nishantatgit (2 project limit)."}}'
        )

    out = make_database("tok", "icfg_1", provision=provision)(job(tmp_path))
    assert out["database_error"] == LIMIT_REACHED
    assert "Vercel 400" not in out["database_error"]
    # Vyskar's own accounts are full: nothing the visitor can delete or pause.
    assert "Delete" not in LIMIT_REACHED and "dashboard" not in LIMIT_REACHED
    assert "nishantatgit" not in out["database_error"]
    [event] = logged(capsys)
    assert event["reason"] == "limit_reached"
    assert "2 project limit" in event["detail"]


def auth_job(tmp_path):
    state = job(tmp_path)
    state["architecture"]["needs_auth"] = True
    return state


def test_apps_with_logins_turn_off_email_confirmation(tmp_path):
    calls = []
    step = make_database(
        "tok",
        "icfg_1",
        provision=lambda *a: KEYS,
        access_token="sbp_token",
        allow_signups=lambda token, url: calls.append((token, url)),
    )
    out = step(auth_job(tmp_path))
    assert out == {"database_name": "guestbook-visitors-abcdef"}
    assert calls == [("sbp_token", "https://abc.supabase.co")]


def test_apps_without_logins_leave_confirmation_alone(tmp_path):
    def never(*args):
        raise AssertionError("only apps with logins change the auth settings")

    step = make_database(
        "tok", "icfg_1", provision=lambda *a: KEYS, access_token="x", allow_signups=never
    )
    assert step(job(tmp_path)) == {"database_name": "guestbook-visitors-abcdef"}


def test_logins_without_an_access_token_end_the_job_before_creating_anything(tmp_path, capsys):
    from agents.database import NO_ACCESS_TOKEN

    def never(*args):
        raise AssertionError("no database without a way to set up logins")

    out = make_database("tok", "icfg_1", provision=never)(auth_job(tmp_path))
    assert out["database_error"] == NO_ACCESS_TOKEN
    assert "SUPABASE_ACCESS_TOKEN" not in out["database_error"]
    [event] = logged(capsys)
    assert event["reason"] == "no_access_token"
    assert "SUPABASE_ACCESS_TOKEN" in event["detail"]


def test_a_failed_login_setup_ends_the_job(tmp_path, capsys):
    def refuse(token, url):
        raise RuntimeError("Supabase refused the access token (401)")

    step = make_database(
        "tok", "icfg_1", provision=lambda *a: KEYS, access_token="bad", allow_signups=refuse
    )
    out = step(auth_job(tmp_path))
    assert out["database_error"] == LOGINS_FAILED
    [event] = logged(capsys)
    assert event["reason"] == "logins_failed"
    assert event["detail"] == "Supabase refused the access token (401)"


def test_messages_tell_the_visitor_what_they_can_do():
    from agents import database

    for message in (
        database.NOT_SET_UP,
        database.LIMIT_REACHED,
        database.NO_ACCESS_TOKEN,
        database.PROVISION_FAILED,
        database.LOGINS_FAILED,
    ):
        assert "Try" in message
        assert "_" not in message  # no setting names
        assert "\u2014" not in message


def test_a_changed_app_keeps_its_database(tmp_path):
    def never(*args):
        raise AssertionError("a changed app must not get a second database")

    state = {**job(tmp_path), "app_name": "guestbook-visitors-311a1a"}
    out = make_database("tok", "icfg_1", provision=never, existing=lambda t, n: KEYS)(state)
    assert out == {"database_name": "guestbook-visitors-311a1a"}
    assert (tmp_path / DATABASE_ENV).read_text().strip() == "postgres://u:p@h/db"


def test_a_changed_app_that_had_no_database_gets_one(tmp_path):
    state = {**job(tmp_path), "app_name": "timer-311a1a"}
    out = make_database("tok", "icfg_1", provision=lambda *a: KEYS, existing=lambda t, n: None)(
        state
    )
    assert out == {"database_name": "timer-311a1a"}


def test_migrations_that_already_ran_are_skipped(tmp_path):
    seen = []

    def apply(url, job_dir, skip=()):
        seen.append(skip)
        return []

    (tmp_path / DATABASE_ENV).write_text("postgres://x\n")
    state = {**job(tmp_path), "applied_migrations": ["001_tables.sql"]}
    make_migrations(apply=apply)(state)
    assert seen == [{"001_tables.sql"}]
