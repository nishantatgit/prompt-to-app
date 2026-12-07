from tools.test_report import parse_results, summarize, trace_path


def _raw(attachments):
    return {
        "suites": [
            {
                "specs": [
                    {
                        "file": "tests/F1-AC1-E1.spec.js",
                        "title": "adds a task",
                        "ok": True,
                        "tests": [{"results": [{"attachments": attachments}]}],
                    }
                ]
            }
        ]
    }


def test_trace_path_finds_the_trace():
    result = {
        "attachments": [
            {"name": "screenshot", "path": "/x/shot.png"},
            {"name": "trace", "path": "/x/trace.zip"},
        ]
    }
    assert trace_path(result) == "/x/trace.zip"


def test_trace_path_none_without_a_trace():
    assert trace_path({}) is None
    assert trace_path({"attachments": [{"name": "trace"}]}) is None


def test_reading_results_writes_nothing_to_the_logs(capsys):
    # Fly's logs are one JSON event per line; a stray print per attachment
    # breaks grep and jq over them.
    cases = parse_results(_raw([{"name": "trace", "path": "/x/trace.zip"}, {"name": "video"}]))
    assert capsys.readouterr().out == ""
    assert cases[0]["criterion_id"] == "F1-AC1"
    assert cases[0]["trace"] == "/x/trace.zip"


def test_summarize_counts_passed_tests():
    cases = parse_results(_raw([]))
    assert summarize(cases, []).splitlines()[0] == "1/1 tests passed."
