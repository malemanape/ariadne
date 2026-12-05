from pathlib import Path
from typing import Literal

from pydantic import ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    llm_provider: Literal["gemini", "groq", "ollama"]
    llm_model: str
    supabase_url: str
    supabase_key: str

    # Groq has no embeddings API, so embeddings pick their own provider.
    embedding_provider: Literal["gemini", "ollama"] = "gemini"
    embedding_model: str = "gemini-embedding-001"  # ollama: nomic-embed-text

    gemini_api_key: str | None = None
    groq_api_key: str | None = None
    github_token: str | None = None
    ollama_url: str = "http://localhost:11434"


def load_settings(**kwargs) -> Settings:
    try:
        return Settings(**kwargs)
    except ValidationError as e:
        problems = [
            f"{'missing' if err['type'] == 'missing' else 'invalid'} {str(err['loc'][0]).upper()}"
            + ("" if err["type"] == "missing" else f" ({err['msg']})")
            for err in e.errors()
        ]
        raise SystemExit(f"Config error (see {ENV_FILE}): " + "; ".join(problems)) from None


settings = load_settings()
