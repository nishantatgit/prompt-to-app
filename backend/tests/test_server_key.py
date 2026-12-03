import threading

import pytest

from agents.keys import KeyRejected
from api.server_key import CHECK_SECONDS, ServerKeyStatus


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def test_a_missing_key_is_paused_without_calling_anthropic():
    status = ServerKeyStatus(check=lambda p, k: (_ for _ in ()).throw(AssertionError()))
    assert status.paused_reason("anthropic", None) == "key_missing"
    assert status.paused_reason("anthropic", "") == "key_missing"


def test_the_answer_is_remembered_then_checked_again():
    clock, answers, calls = Clock(), ["rejected", None], []

    def check(provider, key):
        calls.append(key)
        reason = answers.pop(0)
        if reason:
            raise KeyRejected("x", reason=reason)

    status = ServerKeyStatus(check=check, clock=clock)
    assert status.paused_reason("anthropic", "k") == "rejected"
    clock.now += CHECK_SECONDS - 1
    assert status.paused_reason("anthropic", "k") == "rejected"
    assert len(calls) == 1
    clock.now += 2
    assert status.paused_reason("anthropic", "k") is None  # the key was fixed
    assert len(calls) == 2


def test_an_outage_is_not_a_pause():
    # check_key returns quietly on timeouts and outages: builds go ahead.
    status = ServerKeyStatus(check=lambda p, k: None)
    assert status.paused_reason("anthropic", "k") is None


def test_a_recorded_build_result_counts_as_a_check():
    calls = []
    status = ServerKeyStatus(check=lambda p, k: calls.append(k))
    status.record("no_credit")
    assert status.paused_reason("anthropic", "k") == "no_credit"
    assert calls == []


def _slow_check(started, release, calls, reason=None):
    def check(provider, key):
        calls.append(key)
        started.set()
        assert release.wait(5)
        if reason:
            raise KeyRejected("x", reason=reason)

    return check


def test_a_stale_answer_is_checked_once_while_others_get_the_last_answer():
    clock, calls = Clock(), []
    started, release = threading.Event(), threading.Event()
    status = ServerKeyStatus(check=_slow_check(started, release, calls), clock=clock)
    status.record("no_credit")
    clock.now += CHECK_SECONDS + 1  # stale

    first = {}
    checker = threading.Thread(
        target=lambda: first.update(r=status.paused_reason("anthropic", "k"))
    )
    checker.start()
    assert started.wait(5)
    # Everyone else opening Vyskar meanwhile: no second check, no waiting.
    assert [status.paused_reason("anthropic", "k") for _ in range(5)] == ["no_credit"] * 5
    release.set()
    checker.join(5)
    assert first["r"] is None  # credit was added
    assert calls == ["k"]
    assert status.paused_reason("anthropic", "k") is None
    assert calls == ["k"]


def test_callers_with_no_answer_yet_wait_for_the_running_check():
    calls = []
    started, release = threading.Event(), threading.Event()
    status = ServerKeyStatus(check=_slow_check(started, release, calls, reason="rejected"))

    results = []
    threads = [
        threading.Thread(target=lambda: results.append(status.paused_reason("anthropic", "k")))
        for _ in range(4)
    ]
    for thread in threads:
        thread.start()
    assert started.wait(5)
    release.set()
    for thread in threads:
        thread.join(5)
    assert results == ["rejected"] * 4
    assert calls == ["k"]


def test_a_check_that_fails_unexpectedly_lets_the_next_caller_check():
    calls = []

    def check(provider, key):
        calls.append(key)
        if len(calls) == 1:
            raise RuntimeError("boom")

    status = ServerKeyStatus(check=check)
    with pytest.raises(RuntimeError):
        status.paused_reason("anthropic", "k")
    assert status.paused_reason("anthropic", "k") is None
    assert calls == ["k", "k"]
