"""run_tests when Playwright's report is missing, cut short or unexpected."""

import json

import pytest

from agents.qa import test_executor as executor
from tools.commands import CommandResult

STATE_EXTRAS = {
    "architecture": {
        "features": [
            {
                "requirement_ids": ["R1"],
                "acceptance_criteria": [{"id": "F1-AC1", "statement": "adds a task"}],
            }
        ]
    },
    "requirements": {"requirements": [{"id": "R1", "statement": "Tasks can be added"}]},
}

PASSING_REPORT = {
    "suites": [
        {
            "specs": [
                {
                    "title": "adds a task",
                    "ok": True,
                    "file": "F1-AC1-E1.spec.js",
                    "tests": [{"status": "expected", "results": [{"status": "passed"}]}],
                }
            ],
            "suites": [],
        }
    ],
    "errors": [],
}


def run_writing(monkeypatch, tmp_path, report_text):
    """Stand in for `yarn playwright test`, leaving report_text as its report."""

    def fake_run(cwd, args, timeout=300, env=None):
        if report_text is not None:
            (tmp_path / executor.RESULTS_FILE).write_text(report_text)
        return CommandResult(ok=False, log="yarn playwright test timed out after 600s")

    monkeypatch.setattr(executor, "run_command", fake_run)
    return executor.run_tests({"workspace_dir": str(tmp_path), **STATE_EXTRAS})


@pytest.mark.parametrize(
    "report_text",
    [
        '{"suites": [{"specs": [{"title": "adds a ta',  # cut off mid-write
        "",  # created but never written
        "null",  # JSON, but not a report
        json.dumps({"suites": [{"specs": [{"title": "no ok or file"}]}]}),
    ],
)
def test_an_unreadable_report_marks_the_app_untested_instead_of_failing(
    monkeypatch, tmp_path, report_text
):
    out = run_writing(monkeypatch, tmp_path, report_text)
    assert out["tests_ok"] is False
    assert out["test_summary"].startswith(executor.UNREADABLE_REPORT)
    assert "timed out after 600s" in out["test_summary"]
    assert out["test_report_path"] == ""
    assert "confidence" not in out  # no score from tests that can't be read


def test_a_missing_report_still_says_the_tests_did_not_run(monkeypatch, tmp_path):
    out = run_writing(monkeypatch, tmp_path, None)
    assert out["tests_ok"] is False
    assert out["test_summary"].startswith("Tests did not run.")


def test_a_readable_report_is_scored(monkeypatch, tmp_path):
    out = run_writing(monkeypatch, tmp_path, json.dumps(PASSING_REPORT))
    assert out["tests_ok"] is True
    assert out["confidence"] == 100.0
    assert out["test_summary"].startswith("1/1 tests passed.")
