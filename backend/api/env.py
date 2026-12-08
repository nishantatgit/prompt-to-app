"""Whole-number settings read from the environment, without crashing on a typo.

A blank or mistyped value (FREE_TRIAL_BUILDS="" or "five") used to raise
ValueError: at import for module-level settings, which kept the API from
starting, and on every request for the rest, which turned /api/trial,
/api/build and /api/feedback into 500s. Now such a value falls back to the
default and a "bad_setting" event is logged once, with the setting's name,
never its value. Other settings with their own format (CREDIT_PACKS) report
through report_bad_setting the same way.

Secrets (env_secret) are read without the spaces and line breaks around them.
"""

import os
import threading

from api.events import log_event

_reported: set[tuple[str, str]] = set()
_lock = threading.Lock()


def report_bad_setting(name: str, raw: str, **fields) -> None:
    # Some settings are read on every request: say it once per bad value.
    with _lock:
        if (name, raw) in _reported:
            return
        _reported.add((name, raw))
    log_event("bad_setting", "", name=name, **fields)


def env_int(name: str, default: int, minimum: int = 0) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = int(raw.strip())
    except ValueError:
        report_bad_setting(name, raw, problem="not_a_whole_number", using=default)
        return default
    if value < minimum:
        report_bad_setting(name, raw, problem="below_minimum", minimum=minimum, using=default)
        return default
    return value


def env_secret(name: str) -> str:
    """A secret setting without spaces or line breaks around it, or "" when
    unset. A secret set from a file or with echo often ends in a newline,
    and kept as is it never matches: every admin token is refused, and every
    Razorpay call and payment signature fails, so bought builds are never
    added. A secret that is only whitespace counts as unset."""
    return (os.getenv(name) or "").strip()
