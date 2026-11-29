"""A changed app deploys to the project that already has its domain.

The domain was attached on the app's first deploy. Adding it again is refused
by Vercel, which used to fail the whole change after the new version had
already gone live.
"""

import httpx
import pytest

from tools import vercel


def fake_vercel(monkeypatch, domain_post_status: int, project_domains: set[str]):
    seen: list[tuple[str, str]] = []

    def record(method):
        def call(url, **kwargs):
            path = url.replace(vercel.API, "")
            seen.append((method, path))
            request = httpx.Request(method, url)
            if method == "POST" and path == "/v13/deployments":
                return httpx.Response(200, json={"id": "dpl_1"}, request=request)
            if method == "GET" and path == "/v13/deployments/dpl_1":
                return httpx.Response(200, json={"readyState": "READY"}, request=request)
            if method == "POST" and path.endswith("/domains"):
                if domain_post_status == 200:
                    name = kwargs["json"]["name"]
                    return httpx.Response(200, json={"name": name}, request=request)
                return httpx.Response(
                    domain_post_status,
                    json={"error": {"code": "domain_already_in_use", "message": "in use"}},
                    request=request,
                )
            if method == "GET" and "/domains/" in path:
                name = path.rsplit("/", 1)[-1]
                if name in project_domains:
                    return httpx.Response(200, json={"name": name}, request=request)
                return httpx.Response(404, json={"error": {"code": "not_found"}}, request=request)
            return httpx.Response(200, json={}, request=request)

        return call

    monkeypatch.setattr(vercel.httpx, "get", record("GET"))
    monkeypatch.setattr(vercel.httpx, "post", record("POST"))
    return seen


def test_a_new_app_gets_its_domain(monkeypatch, tmp_path):
    seen = fake_vercel(monkeypatch, 200, set())
    (tmp_path / "index.html").write_text("<h1>hi</h1>")

    assert vercel.deploy_app("t", tmp_path, "notes") == "https://notes.vyskar.app"
    assert ("POST", "/v10/projects/vyskar-notes/domains") in seen
    assert not any("/domains/" in path for _, path in seen)  # no extra lookup


@pytest.mark.parametrize("status", [400, 409])
def test_a_changed_app_keeps_the_domain_it_already_has(monkeypatch, tmp_path, status):
    seen = fake_vercel(monkeypatch, status, {"notes.vyskar.app"})
    (tmp_path / "index.html").write_text("<h1>hi</h1>")

    assert vercel.deploy_app("t", tmp_path, "notes") == "https://notes.vyskar.app"
    assert ("GET", "/v9/projects/vyskar-notes/domains/notes.vyskar.app") in seen


def test_a_domain_held_elsewhere_still_fails_the_deploy(monkeypatch, tmp_path):
    fake_vercel(monkeypatch, 409, set())
    (tmp_path / "index.html").write_text("<h1>hi</h1>")

    with pytest.raises(RuntimeError, match="Vercel 409"):
        vercel.deploy_app("t", tmp_path, "notes")
