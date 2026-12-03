"""Whether Vyskar's own AI key works, so the app can say free builds are
paused before someone taps Build, instead of offering a build the server is
about to refuse.

The key is checked with check_key (one token on the cheapest model) at most
once every CHECK_SECONDS, and every build that runs on Vyskar's key reports
what it found, so a fixed or broken key shows within minutes.

Only one check runs at a time. GET /api/trial runs on a thread pool, so when
the last answer goes stale, every visitor opening Vyskar in that moment would
otherwise start a check of their own: each one a paid model call on Vyskar's
key and a second or so of waiting. While a check runs, other callers get the
last answer at once, or wait for the running check when there is none yet.
"""

import threading
import time

from agents.keys import KeyRejected, check_key

CHECK_SECONDS = 600
# How long a caller with no earlier answer waits for someone else's check.
# check_key gives up after 10 seconds per call, and makes at most two.
WAIT_SECONDS = 25


class ServerKeyStatus:
    def __init__(self, check=check_key, clock=time.time):
        self._check = check
        self._clock = clock
        self._lock = threading.Lock()
        self._checked_at: float | None = None
        self._reason: str | None = None
        # Set while a check runs; set() when it ends, so waiters can go on.
        self._running: threading.Event | None = None

    def record(self, reason: str | None) -> None:
        """What a check or a build found: None when the key worked, else
        key_missing, rejected or no_credit."""
        with self._lock:
            self._reason = reason
            self._checked_at = self._clock()

    def paused_reason(self, provider: str, key: str | None) -> str | None:
        """Why builds on Vyskar's key are paused, or None when they are not.
        Checks the key again once the last answer is older than CHECK_SECONDS."""
        if not key:
            self.record("key_missing")
            return "key_missing"
        with self._lock:
            known = self._checked_at is not None
            if known and self._clock() - self._checked_at < CHECK_SECONDS:
                return self._reason
            running = self._running
            if running is None:
                self._running = threading.Event()
            elif known:
                return self._reason  # stale, but someone is already checking
        if running is not None:
            # The first answer is being found by another caller: wait for it.
            running.wait(WAIT_SECONDS)
            with self._lock:
                return self._reason
        # Outside the lock: the check is a network call.
        try:
            try:
                self._check(provider, key)
                reason = None
            except KeyRejected as error:
                reason = error.reason
            self.record(reason)
            return reason
        finally:
            with self._lock:
                done, self._running = self._running, None
            done.set()


server_key_status = ServerKeyStatus()
