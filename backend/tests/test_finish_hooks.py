"""Hooks run after a build: a failing one is logged and never stops the rest."""

import pytest

from api import jobs
from tests.test_build_events import events
from tests.test_step_timings import Clock, TimedGraph


@pytest.fixture
def hooks(monkeypatch):
    """Empty hook lists for the test, so the app's own hooks don't run."""
    finished, trial = [], []
    monkeypatch.setattr(jobs, "JOB_FINISHED_HOOKS", finished)
    monkeypatch.setattr(jobs, "TRIAL_FINISHED_HOOKS", trial)
    return finished, trial


def run(job_id: str, trial: bool = False) -> None:
    jobs.create_job(job_id, "p", trial=trial)
    jobs._run(TimedGraph(Clock(), []), job_id, "p", 50)


def test_a_failing_hook_is_logged_and_the_next_one_still_runs(hooks, capsys):
    finished, _ = hooks
    ran = []

    def send_push(job):
        raise ConnectionError("push service timed out")

    finished.extend([send_push, lambda job: ran.append(job["job_id"])])
    run("hk-1")

    assert ran == ["hk-1"]
    logged = events(capsys.readouterr().out)
    assert [e["event"] for e in logged][-2:] == ["build_finish", "hook_failed"]
    failed = [e for e in logged if e["event"] == "hook_failed"]
    assert len(failed) == 1
    assert failed[0]["job_id"] == "hk-1"
    assert failed[0]["hook"].endswith("send_push")
    assert failed[0]["error"] == "ConnectionError"
    assert failed[0]["detail"] == "push service timed out"


def test_a_failing_trial_hook_is_logged_and_job_hooks_still_run(hooks, capsys):
    finished, trial = hooks
    ran = []

    def record_database(job):
        raise OSError("disk full")

    trial.append(record_database)
    finished.append(lambda job: ran.append(job["job_id"]))
    run("hk-2", trial=True)

    assert ran == ["hk-2"]
    failed = [e for e in events(capsys.readouterr().out) if e["event"] == "hook_failed"]
    assert [(e["hook"].rsplit(".", 1)[-1], e["error"]) for e in failed] == [
        ("record_database", "OSError")
    ]


def test_a_long_hook_error_is_cut_short(hooks, capsys):
    finished, _ = hooks

    def noisy(job):
        raise RuntimeError("x" * 1000)

    finished.append(noisy)
    run("hk-3")

    failed = [e for e in events(capsys.readouterr().out) if e["event"] == "hook_failed"]
    assert len(failed[0]["detail"]) == jobs.MAX_LOGGED_REASON


def test_hooks_that_work_log_nothing_extra(hooks, capsys):
    finished, _ = hooks
    finished.append(lambda job: None)
    run("hk-4")
    assert "hook_failed" not in capsys.readouterr().out
