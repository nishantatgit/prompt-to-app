"""A Supabase database for each app, created through the Vercel Marketplace.

Order of calls, all with the deploy token:
1. create the Vercel project the app will later deploy to
2. create a Supabase database through the installed Supabase integration
3. connect the database to the project, which puts its keys on the project
   as environment variables for production, preview and development
4. read the keys back, one variable at a time (the list call only returns
   encrypted values)

The keys go into the job's workspace so the local build and tests can use
the database. Deploys get them from the project itself.
"""

import time
from pathlib import Path
from urllib.parse import urlparse

import httpx
import psycopg

from tools.vercel import API, _check, _headers, _params, project_name

# Mumbai: close to Vyskar's users and to Vercel's bom1 functions.
REGION = "bom1"
ENVIRONMENTS = ["production", "preview", "development"]

# Keys the browser may see. Vite only exposes variables with this prefix.
PUBLIC_KEYS = ("VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY")
# The connection string used to apply migrations, bypassing the pooler.
MIGRATION_URL_KEY = "POSTGRES_URL_NON_POOLING"


def create_project(token: str, name: str) -> str:
    """The project's id, creating it when it does not exist yet."""
    response = httpx.post(
        f"{API}/v11/projects",
        params=_params(),
        headers=_headers(token),
        json={"name": name, "framework": "vite"},
        timeout=30,
    )
    if response.status_code == 409:
        response = httpx.get(
            f"{API}/v9/projects/{name}", params=_params(), headers=_headers(token), timeout=30
        )
    _check(response)
    return response.json()["id"]


def create_database(token: str, name: str, config_id: str, timeout: int = 120) -> str:
    """Create a free Supabase database and wait until it is available."""
    response = httpx.post(
        f"{API}/v1/storage/stores/integration/direct",
        params=_params(),
        headers=_headers(token),
        json={
            "name": name,
            "integrationConfigurationId": config_id,
            "integrationProductIdOrSlug": "supabase",
            "metadata": {"region": REGION, "publicEnvVarPrefix": "VITE_"},
        },
        timeout=120,
    )
    _check(response)
    store = response.json()["store"]
    deadline = time.monotonic() + timeout
    while store.get("status") != "available":
        if store.get("status") == "error" or time.monotonic() > deadline:
            raise RuntimeError(f"Supabase database {name} is {store.get('status')}")
        time.sleep(5)
        response = httpx.get(
            f"{API}/storage/stores/{store['id']}",
            params=_params(),
            headers=_headers(token),
            timeout=30,
        )
        _check(response)
        store = response.json().get("store") or response.json()
    return store["id"]


def connect_database(token: str, config_id: str, store_id: str, project_id: str) -> None:
    """Put the database's keys on the project. Not sensitive, so they can be
    read back for the local tests."""
    response = httpx.post(
        f"{API}/v1/integrations/installations/{config_id}/resources/{store_id}/connections",
        params=_params(),
        headers=_headers(token),
        json={
            "projectId": project_id,
            "envVarEnvironments": ENVIRONMENTS,
            "makeEnvVarsSensitive": False,
        },
        timeout=60,
    )
    _check(response)


def read_env(token: str, project_id: str) -> dict[str, str]:
    """Every environment variable on the project, decrypted."""
    response = httpx.get(
        f"{API}/v10/projects/{project_id}/env",
        params=_params(),
        headers=_headers(token),
        timeout=30,
    )
    _check(response)
    env = {}
    for item in response.json().get("envs", []):
        one = httpx.get(
            f"{API}/v1/projects/{project_id}/env/{item['id']}",
            params=_params(),
            headers=_headers(token),
            timeout=30,
        )
        _check(one)
        env[item["key"]] = one.json().get("value", "")
    return env


def provision(token: str, name: str, config_id: str) -> dict[str, str]:
    """A new database named `name`, connected to the Vercel project the app
    will deploy to, and its keys."""
    project_id = create_project(token, project_name(name))
    store_id = create_database(token, name, config_id)
    connect_database(token, config_id, store_id, project_id)
    env = read_env(token, project_id)
    missing = [key for key in (*PUBLIC_KEYS, MIGRATION_URL_KEY) if not env.get(key)]
    if missing:
        raise RuntimeError(f"The new database has no {', '.join(missing)}")
    return env


def existing_database(token: str, name: str) -> dict[str, str] | None:
    """The keys of the database already connected to an app's project, or
    None when the app has none yet."""
    env = read_env(token, create_project(token, project_name(name)))
    if all(env.get(key) for key in (*PUBLIC_KEYS, MIGRATION_URL_KEY)):
        return env
    return None


def write_env_file(job_dir: Path, env: dict[str, str]) -> None:
    """Only the browser keys go into the workspace, for the local build. The
    deploy step never uploads .env files."""
    lines = [f"{key}={env[key]}" for key in PUBLIC_KEYS]
    (Path(job_dir) / ".env.local").write_text("\n".join(lines) + "\n")


def migration_files(job_dir: Path) -> list[Path]:
    return sorted((Path(job_dir) / "supabase" / "migrations").glob("*.sql"))


def wait_for_connection(database_url: str, connect=psycopg.connect, timeout: int = 120):
    """A new database is reported available a little before Postgres accepts
    connections, so connecting is retried. Errors in the SQL itself are not."""
    deadline = time.monotonic() + timeout
    delay = 2
    while True:
        try:
            return connect(database_url, autocommit=False)
        except psycopg.OperationalError:
            if time.monotonic() + delay > deadline:
                raise
            time.sleep(delay)
            delay = min(delay * 2, 15)


# A new database restarts Postgres once soon after it is created, which cuts
# off a running migration ("terminating connection due to administrator
# command"). The file's transaction is then rolled back, so it is run again.
MIGRATION_ATTEMPTS = 4
RETRY_PAUSE = 5


def run_migration(database_url: str, sql: str, connect=psycopg.connect) -> None:
    """Run one migration file in one transaction, again when the connection
    drops. A mistake in the SQL is raised at once."""
    for attempt in range(1, MIGRATION_ATTEMPTS + 1):
        try:
            with wait_for_connection(database_url, connect) as conn:
                conn.execute(sql)
            return
        except psycopg.OperationalError:
            if attempt == MIGRATION_ATTEMPTS:
                raise
            time.sleep(RETRY_PAUSE)


def apply_migrations(
    database_url: str, job_dir: Path, connect=psycopg.connect, skip=()
) -> list[str]:
    """Run each migration in its own transaction, in file name order, except
    those named in skip, which already ran. Raises with the file's name when
    one fails, and stops there."""
    applied = []
    for path in migration_files(job_dir):
        if path.name in skip:
            continue
        try:
            run_migration(database_url, path.read_text(), connect)
        except Exception as error:
            raise RuntimeError(f"{path.name}: {error}") from error
        applied.append(path.name)
    return applied


# Supabase's own API, for settings Vercel does not expose.
MANAGEMENT_API = "https://api.supabase.com"
# Answers a brand new project gives while it is still starting up, timeouts
# and rate limits: worth asking again, as is any 5xx. Every other 4xx is final.
RETRY_STATUSES = {404, 408, 425, 429}


def _worth_retrying(status: int) -> bool:
    return status in RETRY_STATUSES or status >= 500


def project_ref(supabase_url: str) -> str:
    """The project's id, the first part of https://<ref>.supabase.co."""
    return urlparse(supabase_url).hostname.split(".")[0]


def allow_signups_without_confirmation(
    access_token: str, supabase_url: str, timeout: int = 120
) -> None:
    """Let new users log in right after signing up.

    By default Supabase makes users confirm their email first, and its
    built-in email only reaches the project's own team, so nobody else who
    signs up to a generated app could ever log in. A brand new project can
    answer 404 or 5xx for a short while, or drop the connection, so those are
    retried, as is a 429. Any other answer, such as a 400 for a setting
    Supabase does not take, would be the same the next time, so it stops the
    step at once instead of holding the build for the whole timeout.
    """
    url = f"{MANAGEMENT_API}/v1/projects/{project_ref(supabase_url)}/config/auth"
    deadline = time.monotonic() + timeout
    while True:
        try:
            response = httpx.patch(
                url,
                headers={"Authorization": f"Bearer {access_token}"},
                json={"mailer_autoconfirm": True},
                timeout=30,
            )
        except httpx.TransportError as error:
            if time.monotonic() > deadline:
                raise RuntimeError(f"Supabase could not be reached: {error}") from error
            time.sleep(5)
            continue
        if response.is_success:
            return
        if response.status_code in (401, 403):
            raise RuntimeError(
                f"Supabase refused the access token ({response.status_code}): {response.text[:300]}"
            )
        if not _worth_retrying(response.status_code) or time.monotonic() > deadline:
            raise RuntimeError(f"Supabase {response.status_code}: {response.text[:300]}")
        time.sleep(5)


def delete_database(token: str, name: str) -> bool:
    """Disconnect and delete the database called `name`. Returns False when
    there is none by that name. These are the calls the Vercel CLI makes for
    `integration resource remove`."""
    response = httpx.get(f"{API}/v1/storage/stores", params=_params(), headers=_headers(token), timeout=30)
    _check(response)
    store = next((s for s in response.json().get("stores", []) if s.get("name") == name), None)
    if store is None:
        return False
    for path in (f"/v1/storage/stores/{store['id']}/connections", f"/v1/storage/stores/integration/{store['id']}"):
        deleted = httpx.delete(f"{API}{path}", params=_params(), headers=_headers(token), timeout=60)
        if deleted.status_code != 404:
            _check(deleted)
    return True
