"""Browsers may keep a CORS preflight answer for 2 hours, not 10 minutes."""

import os

from fastapi.testclient import TestClient

from api.main import PREFLIGHT_MAX_AGE, app


def _allowed_origin() -> str:
    # The middleware reads CORS_ORIGINS when api.main is imported.
    return os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(",")[0]


def _preflight(path: str, method: str, headers: str):
    return TestClient(app).options(
        path,
        headers={
            "Origin": _allowed_origin(),
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
        },
    )


def test_preflight_is_kept_for_two_hours():
    assert PREFLIGHT_MAX_AGE == 7200
    res = _preflight("/api/build", "POST", "content-type,x-vyskar-visitor")
    assert res.status_code == 200
    assert res.headers["access-control-max-age"] == "7200"


def test_voice_and_trial_preflights_are_kept_too():
    for path, method, headers in [
        ("/api/transcribe", "POST", "content-type"),
        ("/api/trial", "GET", "x-vyskar-visitor"),
    ]:
        res = _preflight(path, method, headers)
        assert res.status_code == 200
        assert res.headers["access-control-max-age"] == "7200"


def test_other_origins_still_get_no_cors_answer():
    res = TestClient(app).options(
        "/api/build",
        headers={
            "Origin": "https://not-vyskar.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert res.status_code == 400
    assert "access-control-allow-origin" not in res.headers
