"""Waiting for a Vercel deployment: a failed poll is asked again, so a moment's
trouble at Vercel does not fail a build that was already built and tested."""

import httpx
import pytest

from tools import vercel

URL = f"{vercel.API}/v13/deployments/dpl_1"


def polls(*answers):
    """A fake httpx.get that gives these answers in turn: a status code with
    a readyState, a bare status code, or an exception to raise."""
    calls = []

    def get(url, **kwargs):
        assert url == URL
        answer = answers[len(calls)]
        calls.append(answer)
        if isinstance(answer, Exception):
            raise answer
        request = httpx.Request("GET", url)
        status, state = answer if isinstance(answer, tuple) else (answer, None)
        body = {"readyState": state} if state else {"error": {"message": "busy"}}
        return httpx.Response(status, json=body, request=request)

    get.calls = calls
    return get


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    monkeypatch.setattr(vercel.time, "sleep", lambda seconds: None)


def dropped():
    return httpx.ConnectError("connection reset", request=httpx.Request("GET", URL))


def test_returns_once_the_deployment_is_ready(monkeypatch):
    get = polls((200, "BUILDING"), (200, "READY"))
    monkeypatch.setattr(vercel.httpx, "get", get)
    assert vercel.wait_until_ready("t", "dpl_1")["readyState"] == "READY"
    assert len(get.calls) == 2


def test_a_dropped_connection_or_5xx_is_asked_again(monkeypatch):
    get = polls((200, "BUILDING"), dropped(), 502, 503, 429, (200, "READY"))
    monkeypatch.setattr(vercel.httpx, "get", get)
    assert vercel.wait_until_ready("t", "dpl_1")["readyState"] == "READY"
    assert len(get.calls) == 6


def test_a_failed_deployment_is_still_reported(monkeypatch):
    monkeypatch.setattr(vercel.httpx, "get", polls(500, (200, "ERROR")))
    assert vercel.wait_until_ready("t", "dpl_1")["readyState"] == "ERROR"


def test_gives_up_after_too_many_failures_in_a_row(monkeypatch):
    failures = [500] * (vercel.MAX_POLL_FAILURES - 1) + [dropped()]
    monkeypatch.setattr(vercel.httpx, "get", polls(*failures))
    with pytest.raises(RuntimeError, match="Vercel could not be reached"):
        vercel.wait_until_ready("t", "dpl_1")


def test_failures_count_only_in_a_row(monkeypatch):
    # Four failures, a good answer, four more: never five in a row.
    some = [500] * (vercel.MAX_POLL_FAILURES - 1)
    get = polls(*some, (200, "BUILDING"), *some, (200, "READY"))
    monkeypatch.setattr(vercel.httpx, "get", get)
    assert vercel.wait_until_ready("t", "dpl_1")["readyState"] == "READY"


def test_a_4xx_ends_the_wait_at_once(monkeypatch):
    get = polls(403, (200, "READY"))
    monkeypatch.setattr(vercel.httpx, "get", get)
    with pytest.raises(RuntimeError, match="Vercel 403"):
        vercel.wait_until_ready("t", "dpl_1")
    assert len(get.calls) == 1


def test_still_times_out(monkeypatch):
    clock = iter([0, 0, 400])
    monkeypatch.setattr(vercel.time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(vercel.httpx, "get", polls((200, "BUILDING")))
    with pytest.raises(TimeoutError):
        vercel.wait_until_ready("t", "dpl_1", timeout=300)
