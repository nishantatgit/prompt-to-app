"""Bought builds cut off by a deploy or restart are given back.

Jobs live in the API's memory, so a restart ends every queued or running
build without a result. A bought build spent on one used to stay spent.
"""

import sqlite3
import time

from api import credits, jobs, routes
from api.credits_store import CreditStore
from tests.test_credits import buy, client  # noqa: F401  (the client fixture)


def bought(tmp_path, builds=5):
    store = CreditStore(tmp_path / "credits.db")
    store.add_order("order_1", "v", "starter", builds, 49900)
    store.record_payment("pay_1", "order_1")
    return store


# The store


def test_a_build_that_never_finished_is_given_back(tmp_path):
    store = bought(tmp_path)
    store.use("v", "job-cut-off")
    store.use("v", "job-done")
    store.finish("job-done")
    assert store.balance("v") == 3
    assert store.give_back_unfinished() == ["job-cut-off"]
    assert store.balance("v") == 4
    assert store.give_back_unfinished() == []  # once only


def test_finishing_twice_or_an_unknown_job_changes_nothing(tmp_path):
    store = bought(tmp_path)
    store.use("v", "job-1")
    store.finish("job-1")
    store.finish("job-1")
    store.finish("job-unknown")
    assert store.give_back_unfinished() == []
    assert store.balance("v") == 4


def test_builds_spent_before_this_change_stay_spent(tmp_path):
    # A store made before builds were marked finished: no `finished` column.
    path = tmp_path / "credits.db"
    db = sqlite3.connect(path)
    db.executescript(
        """
        create table orders (
          order_id text primary key, visitor text not null, pack text not null,
          builds integer not null, amount integer not null, created real not null
        );
        create table payments (
          payment_id text primary key, order_id text not null references orders,
          visitor text not null, builds integer not null, created real not null
        );
        create table uses (job_id text primary key, visitor text not null, created real not null);
        """
    )
    now = time.time()
    db.execute("insert into orders values ('order_1', 'v', 'starter', 5, 49900, ?)", (now,))
    db.execute("insert into payments values ('pay_1', 'order_1', 'v', 5, ?)", (now,))
    db.execute("insert into uses values ('old-job', 'v', ?)", (now,))
    db.commit()
    db.close()

    store = CreditStore(path)
    assert store.give_back_unfinished() == []
    assert store.balance("v") == 4
    # New builds work as before, and opening it again changes nothing.
    assert store.use("v", "new-job") is True
    assert CreditStore(path).balance("v") == 3


# The API


def restart(monkeypatch):
    """What a deploy does to this process: jobs and the open store are gone."""
    monkeypatch.setattr(credits, "_store", None)
    with jobs._lock:
        jobs._jobs.clear()


def start_bought_build(client):  # noqa: F811
    response = client.post("/api/build", json={"prompt": "A timer", "provider": "openai"})
    assert response.status_code == 202
    return response.json()["job_id"]


def test_a_bought_build_cut_off_by_a_restart_is_given_back(client, monkeypatch, capsys):  # noqa: F811
    _, proof = buy(client, monkeypatch)
    client.post("/api/credits/verify", json=proof)
    job_id = start_bought_build(client)
    jobs._update(job_id, status="running")
    assert client.get("/api/credits").json()["builds_left"] == 4

    restart(monkeypatch)
    assert client.get(f"/api/jobs/{job_id}").status_code == 404
    assert client.get("/api/credits").json()["builds_left"] == 5
    assert '"event": "credit_refunded"' in capsys.readouterr().out


def test_a_bought_build_that_finished_stays_spent_after_a_restart(client, monkeypatch):  # noqa: F811
    _, proof = buy(client, monkeypatch)
    client.post("/api/credits/verify", json=proof)
    job_id = start_bought_build(client)
    jobs._update(job_id, status="failed")
    routes._finish_bought_build(jobs.get_job(job_id))  # what the job's finish hooks do

    restart(monkeypatch)
    assert client.get("/api/credits").json()["builds_left"] == 4


def test_the_finish_hook_is_registered():
    assert routes._finish_bought_build in jobs.JOB_FINISHED_HOOKS


def test_a_bought_build_cancelled_while_running_stays_spent_after_a_restart(client, monkeypatch):  # noqa: F811
    _, proof = buy(client, monkeypatch)
    client.post("/api/credits/verify", json=proof)
    job_id = start_bought_build(client)
    jobs._update(job_id, status="running")
    # The restart comes before the build reaches its next step and ends.
    client.post(f"/api/jobs/{job_id}/cancel")

    restart(monkeypatch)
    assert client.get("/api/credits").json()["builds_left"] == 4
