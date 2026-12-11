"""What happens after the build check in pipeline mode: deploy steps when the
app builds, another try for the builder when its code broke the build, and a
stop when packages could not be installed, since a new App.jsx can't fix that.

The stop depends on build_check starting its log with "yarn install failed",
so these tests run the real build_check with yarn stubbed out, to keep the two
files in step.
"""

from pathlib import Path

import pytest
from langgraph.graph import END

from agents import build_check as check_module
from agents.after_build_check import make_after_build_check
from agents.build_check import build_check
from tools.commands import CommandResult

MAX_ATTEMPTS = 3


@pytest.fixture
def yarn(monkeypatch):
    """Stubs yarn: each command gets the result set for it, and the calls
    are recorded. Nothing is installed or built."""
    results = {
        "install": CommandResult(ok=True, log="installed"),
        "build": CommandResult(ok=True, log="built"),
    }
    calls = []

    def run_command(cwd: Path, args: list[str], **kwargs) -> CommandResult:
        calls.append(args[1])
        return results[args[1]]

    monkeypatch.setattr(check_module, "run_command", run_command)
    return results, calls


def route(state: dict) -> str:
    return make_after_build_check(MAX_ATTEMPTS)(state)


def checked(tmp_path, attempts: int = 1) -> dict:
    state = {"workspace_dir": str(tmp_path), "builder_attempts": attempts}
    return {**state, **build_check(state)}


def test_an_app_that_builds_goes_on_to_migrations(tmp_path, yarn):
    _, calls = yarn
    state = checked(tmp_path)
    assert state["build_ok"] is True
    assert route(state) == "migrations"
    assert calls == ["install", "build"]


def test_packages_already_installed_are_not_installed_again(tmp_path, yarn):
    _, calls = yarn
    (tmp_path / "node_modules").mkdir()
    assert route(checked(tmp_path)) == "migrations"
    assert calls == ["build"]


def test_a_broken_build_goes_back_to_the_builder(tmp_path, yarn):
    results, _ = yarn
    results["build"] = CommandResult(ok=False, log="src/App.jsx: Unexpected token")
    state = checked(tmp_path)
    assert state["build_ok"] is False
    assert route(state) == "builder"


def test_a_python_syntax_error_goes_back_to_the_builder(tmp_path, yarn):
    (tmp_path / "api").mkdir()
    (tmp_path / "api" / "index.py").write_text("def broken(:\n    pass\n")
    state = checked(tmp_path)
    assert state["build_ok"] is False
    assert "api/index.py:1" in state["build_log"]
    assert route(state) == "builder"


def test_the_builder_gets_max_attempts_and_no_more(tmp_path, yarn):
    results, _ = yarn
    results["build"] = CommandResult(ok=False, log="still broken")
    for attempt in range(1, MAX_ATTEMPTS):
        assert route(checked(tmp_path, attempts=attempt)) == "builder"
    assert route(checked(tmp_path, attempts=MAX_ATTEMPTS)) == END


def test_a_failed_install_stops_without_asking_the_builder_again(tmp_path, yarn):
    results, calls = yarn
    results["install"] = CommandResult(ok=False, log="ENOTFOUND registry.yarnpkg.com")
    state = checked(tmp_path)
    assert state["build_ok"] is False
    assert "ENOTFOUND" in state["build_log"]
    # On the first try, with attempts to spare: still a stop.
    assert route(state) == END
    assert calls == ["install"]  # no build after a failed install


def test_a_build_log_that_only_mentions_yarn_install_is_not_an_install_failure(tmp_path, yarn):
    results, _ = yarn
    results["build"] = CommandResult(
        ok=False, log="vite build failed\nHint: if yarn install failed earlier, run it again"
    )
    assert route(checked(tmp_path)) == "builder"


def test_a_state_without_a_build_log_still_routes(tmp_path):
    assert route({"build_ok": False}) == "builder"
    assert route({"build_ok": False, "builder_attempts": MAX_ATTEMPTS}) == END
