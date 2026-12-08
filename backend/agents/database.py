"""Graph steps for apps that store data in Supabase.

database:   after the workspace is set up and before the build, because Vite
            bakes VITE_ keys into the bundle at build time. Creates the
            app's database and writes its keys into the workspace.
migrations: after the build and before the tests. Applies the migrations the
            builder wrote.

Keys never go into the graph state, which is traced and kept in memory: the
browser keys go into .env.local for the build, and the migration connection
string into .env.database. Deploys skip every .env file and take the keys
from the Vercel project the database is connected to.

Apps with any other storage pass through both steps unchanged.
"""

from pathlib import Path

from agents.deploy import app_name
from api.events import log_event
from tools import supabase

DATABASE_ENV = ".env.database"

# What the person building the app reads when Vyskar's own database setup
# fails. The databases live in Vyskar's Vercel and Supabase accounts, so
# nothing here is theirs to fix: they hear what they can do instead, and the
# details go to the logs as a database_failed event (see api/events.py).
ON_DEVICE = "or ask for a version that saves its data on this device only."

NOT_SET_UP = (
    "This app needs a database, and Vyskar can't create databases right now. "
    f"Try again later, {ON_DEVICE}"
)

LIMIT_REACHED = (
    "This app needs a database, and Vyskar has no room for a new one right now. "
    f"Try again later, {ON_DEVICE}"
)

NO_ACCESS_TOKEN = (
    "This app has logins, and Vyskar can't set up logins right now. "
    "Try again later, or ask for a version without logins that saves its data "
    "on this device only."
)

PROVISION_FAILED = (
    "Vyskar couldn't create this app's database. Try building it again in a few minutes."
)

LOGINS_FAILED = (
    "Vyskar couldn't set up logins for this app's database. Try building it again in a few minutes."
)

# Long provider replies are cut, like the reasons in build_finish.
MAX_LOGGED_DETAIL = 500


def _is_limit(error: Exception) -> bool:
    text = str(error)
    return (
        "project limit" in text or "maximum limits for the number of active free projects" in text
    )


def needs_auth(state: dict) -> bool:
    return bool((state.get("architecture") or {}).get("needs_auth"))


def needs_database(state: dict) -> bool:
    return (state.get("architecture") or {}).get("storage") == "supabase"


def _fail(message: str) -> dict:
    # Only database_error: the database step runs in the same graph step as
    # the test planner, and two nodes may not both write "errors" at once.
    return {"database_error": message[:2000]}


def _setup_failed(state: dict, message: str, reason: str, detail: str) -> dict:
    """End the job with a plain message for the visitor, and log what went
    wrong in Vyskar's setup for whoever runs it."""
    log_event(
        "database_failed",
        state.get("job_id", ""),
        reason=reason,
        detail=detail[:MAX_LOGGED_DETAIL],
    )
    return _fail(message)


def make_database(
    token: str | None,
    config_id: str | None,
    provision=supabase.provision,
    access_token: str | None = None,
    allow_signups=supabase.allow_signups_without_confirmation,
    existing=supabase.existing_database,
):
    def database(state: dict) -> dict:
        if not needs_database(state):
            return {}
        if not token or not config_id:
            return _setup_failed(
                state,
                NOT_SET_UP,
                "not_set_up",
                "VERCEL_TOKEN and VERCEL_SUPABASE_CONFIG_ID must both be set.",
            )
        if needs_auth(state) and not access_token:
            return _setup_failed(
                state,
                NO_ACCESS_TOKEN,
                "no_access_token",
                "SUPABASE_ACCESS_TOKEN must be set so new users can log in "
                "without confirming their email.",
            )
        name = app_name(state)
        try:
            # A changed app keeps its database and data; others get a new one.
            env = existing(token, name) if state.get("app_name") else None
            env = env or provision(token, name, config_id)
        except Exception as error:
            if _is_limit(error):
                # Free Supabase allows two active databases; trial ones are
                # deleted after a day (api/trial.py), or delete one by hand.
                return _setup_failed(state, LIMIT_REACHED, "limit_reached", str(error))
            return _setup_failed(state, PROVISION_FAILED, "provision_failed", str(error))
        if needs_auth(state):
            try:
                allow_signups(access_token, env[supabase.PUBLIC_KEYS[0]])
            except Exception as error:
                return _setup_failed(state, LOGINS_FAILED, "logins_failed", str(error))
        job_dir = Path(state["workspace_dir"])
        supabase.write_env_file(job_dir, env)
        (job_dir / DATABASE_ENV).write_text(env[supabase.MIGRATION_URL_KEY] + "\n")
        return {"database_name": name}

    return database


def make_migrations(apply=supabase.apply_migrations):
    def migrations(state: dict) -> dict:
        url_file = Path(state["workspace_dir"]) / DATABASE_ENV
        if not needs_database(state) or not url_file.exists():
            return {}
        try:
            applied = apply(
                url_file.read_text().strip(),
                Path(state["workspace_dir"]),
                skip=set(state.get("applied_migrations") or []),
            )
        except Exception as error:
            return _fail(f"A database migration failed: {error}")
        return {"migrations_applied": applied}

    return migrations


def after_database(state: dict) -> str:
    return "__end__" if state.get("database_error") else "builder"


def after_migrations(state: dict) -> str:
    # build_done joins the test plan before the tests; a failed migration
    # ends the job instead.
    return "__end__" if state.get("database_error") else "build_done"
