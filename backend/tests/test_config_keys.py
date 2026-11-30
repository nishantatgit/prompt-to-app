"""Vyskar's own AI keys are sent without the whitespace a secret may carry."""

import pytest
from pydantic import SecretStr

from config import Settings


def settings(**keys) -> Settings:
    # model_construct skips .env and the required model settings.
    return Settings.model_construct(**{"anthropic_api_key": None, "openai_api_key": None, **keys})


@pytest.mark.parametrize("raw", ["sk-ant-abc\n", "  sk-ant-abc", "sk-ant-abc\r\n", "\tsk-ant-abc "])
def test_server_key_loses_surrounding_whitespace(raw):
    s = settings(anthropic_api_key=SecretStr(raw))
    assert s.api_key_for("anthropic") == "sk-ant-abc"


def test_openai_key_is_stripped_too():
    s = settings(openai_api_key=SecretStr("sk-proj-xyz\n"))
    assert s.api_key_for("openai") == "sk-proj-xyz"


@pytest.mark.parametrize("raw", [None, "", "  \n"])
def test_missing_or_blank_key_is_refused(raw):
    s = settings(anthropic_api_key=None if raw is None else SecretStr(raw))
    with pytest.raises(ValueError, match="No API key set for provider 'anthropic'"):
        s.api_key_for("anthropic")


def test_stripped_key_is_a_valid_header():
    """The bug this guards against: httpx refuses a header value with a
    newline, which the SDKs report only as a connection error."""
    import httpx

    key = settings(anthropic_api_key=SecretStr("sk-ant-abc\n")).api_key_for("anthropic")
    request = httpx.Request("GET", "https://example.invalid", headers={"x-api-key": key})
    assert request.headers["x-api-key"] == "sk-ant-abc"
