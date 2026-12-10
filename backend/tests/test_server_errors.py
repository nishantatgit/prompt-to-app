"""An unexpected error reaches the browser as a readable 500 with CORS headers."""

import json

import pytest
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from api.server_errors import SERVER_ERROR, ServerErrors

ORIGIN = "https://app.vyskar.com"


def make_app(with_fix: bool = True) -> FastAPI:
    """Middleware in the same order as api/main.py."""
    app = FastAPI()
    router = APIRouter(prefix="/api")

    @router.get("/boom")
    def boom():
        raise RuntimeError("secret detail that stays in the logs")

    @router.post("/refused")
    def refused():
        raise HTTPException(status_code=400, detail="Not like that.")

    @router.get("/fine")
    def fine():
        return {"ok": True}

    app.include_router(router)
    if with_fix:
        app.add_middleware(ServerErrors)
    app.add_middleware(CORSMiddleware, allow_origins=[ORIGIN], allow_methods=["GET", "POST"])
    return app


@pytest.fixture
def client():
    return TestClient(make_app(), raise_server_exceptions=False)


def test_without_it_the_browser_cannot_read_the_500():
    """The bug: Starlette's own 500 skips CORS, so a browser sees a network error."""
    res = TestClient(make_app(with_fix=False), raise_server_exceptions=False).get(
        "/api/boom", headers={"Origin": ORIGIN}
    )
    assert res.status_code == 500
    assert "access-control-allow-origin" not in res.headers


def test_unexpected_error_is_a_readable_500(client):
    res = client.get("/api/boom", headers={"Origin": ORIGIN})
    assert res.status_code == 500
    assert res.headers["access-control-allow-origin"] == ORIGIN
    assert res.json() == {"detail": SERVER_ERROR}
    assert "secret" not in res.text


def test_error_is_logged_with_method_and_path_only(client, capsys):
    client.get("/api/boom?key=sk-123", headers={"Origin": ORIGIN})
    out, err = capsys.readouterr()
    events = [json.loads(line) for line in out.splitlines() if line.startswith("{")]
    assert events[-1]["event"] == "server_error"
    assert events[-1]["method"] == "GET"
    assert events[-1]["path"] == "/api/boom"
    assert events[-1]["error"] == "RuntimeError"
    assert "sk-123" not in out
    # The full traceback still goes to the logs.
    assert "RuntimeError: secret detail that stays in the logs" in err


def test_refusals_and_answers_are_unchanged(client):
    res = client.post("/api/refused", headers={"Origin": ORIGIN})
    assert res.status_code == 400
    assert res.json() == {"detail": "Not like that."}
    assert client.get("/api/fine", headers={"Origin": ORIGIN}).json() == {"ok": True}


def test_the_real_app_puts_it_inside_cors():
    from api.main import app

    names = [m.cls.__name__ for m in app.user_middleware]
    # The first in the list is the outermost.
    assert names.index("CORSMiddleware") < names.index("ServerErrors")
