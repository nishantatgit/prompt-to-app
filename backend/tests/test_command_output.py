import os

import pytest

from tools.commands import run_command

posix_only = pytest.mark.skipif(os.name != "posix", reason="uses a sh script")


def script(tmp_path, body: str) -> str:
    path = tmp_path / "run.sh"
    path.write_text("#!/bin/sh\n" + body)
    path.chmod(0o755)
    return str(path)


@posix_only
def test_bytes_that_are_not_utf8_are_kept_as_a_log(tmp_path):
    # \377 is never valid UTF-8; it used to raise UnicodeDecodeError.
    body = 'printf "before \\377 after\\n"\nprintf "err \\300\\n" >&2\nexit 1\n'
    result = run_command(tmp_path, [script(tmp_path, body)])
    assert not result.ok
    assert "before � after" in result.log
    assert "err �" in result.log


@posix_only
def test_utf8_output_is_read_as_is(tmp_path):
    result = run_command(tmp_path, [script(tmp_path, "echo 'नमस्ते ok'\n")])
    assert result.ok
    assert "नमस्ते ok" in result.log
