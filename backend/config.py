from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).parent / ".env"

Provider = Literal["anthropic", "openai"]

PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    anthropic_api_key: SecretStr | None = None
    openai_api_key: SecretStr | None = None

    guard_provider: Provider
    guard_model: str
    architect_provider: Provider
    architect_model: str
    test_planner_provider: Provider
    test_planner_model: str
    builder_provider: Provider
    builder_model: str
    validator_provider: Provider
    validator_model: str

    analyst_max_attempts: int
    architect_max_attempts: int
    test_planner_max_attempts: int
    builder_max_attempts: int
    validator_max_attempts: int
    graph_recursion_limit: int

    workspaces_dir: Path

    # How the app is built: "pipeline" (one model call, then the build, retried
    # through the graph) or "loop" (a model working on files with tools until
    # the build passes). Set with BUILDER_MODE.
    builder_mode: Literal["pipeline", "loop"] = "pipeline"

    def api_key_for(self, provider: Provider) -> str:
        """Vyskar's own key for provider, without spaces or line breaks around
        it. A secret set from a file or with echo often ends in a newline, and
        a key sent with one fails every call as a vague "Connection error."."""
        key = self.anthropic_api_key if provider == "anthropic" else self.openai_api_key
        value = key.get_secret_value().strip() if key is not None else ""
        if not value:
            raise ValueError(f"No API key set for provider '{provider}'")
        return value

    @field_validator("workspaces_dir")
    @classmethod
    def resolve_workspaces_dir(cls, value: Path) -> Path:
        if value.is_absolute():
            return value
        return (PROJECT_ROOT / value).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
