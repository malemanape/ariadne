from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"

# A key or token, sent in a header. A line break pasted along with it is dropped; anything else a header can't hold stops
# the start, because httpx would refuse every request and quote the whole key in its error, which ends up in the log.
Key = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[!-~]+$")]


class Settings(BaseSettings):
    # Empty values (copied from .env.example) mean "use the default". Spaces and line breaks around a value are pasted ones.
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore", env_ignore_empty=True, str_strip_whitespace=True)

    llm_provider: Literal["gemini", "groq", "ollama"]
    llm_model: str
    llm_max_retries: int = Field(3, ge=0)  # on 429/503; small, since a user is waiting on /ask
    llm_fallback_model: str | None = None  # same provider; tried when LLM_MODEL stays overloaded (503) after its retries
    # How long Gemini 3 and later think before answering; unset uses the model's own default. Gemini 2.5 refuses it.
    llm_thinking_level: Literal["minimal", "low", "medium", "high"] | None = None
    llm_timeout: float = Field(90, gt=0)  # seconds for one LLM call, retries included (to the first piece when streamed)
    supabase_url: str
    supabase_key: Key

    # Groq has no embeddings API, so embeddings pick their own provider.
    embedding_provider: Literal["gemini", "ollama"] = "gemini"
    embedding_model: str = "gemini-embedding-001"  # ollama: nomic-embed-text
    # Free tiers rate-limit hard: smaller batches, a pause between requests, retries on 429.
    embedding_batch_size: int = Field(100, ge=1, le=100)  # Gemini batchEmbedContents max is 100
    # Text per request too: Gemini free tier allows ~30k tokens a minute, so one 100 x 4000-char batch never fits.
    embedding_batch_chars: int = Field(60_000, ge=1)  # ~15k tokens
    embedding_batch_delay: float = Field(0, ge=0)  # min seconds between embedding requests
    embedding_max_retries: int = Field(5, ge=0)

    gemini_api_key: Key | None = None
    groq_api_key: Key | None = None
    github_token: Key | None = None
    ollama_url: str = "http://localhost:11434"

    # Production (docs/deploy.md). The one browser origin allowed to call the API; unset in dev, where Vite proxies.
    frontend_origin: str | None = Field(None, pattern=r"^https?://[^/*\s]+$")
    # Open to strangers: indexing and non-example repos need the visitor's own Gemini key. Off locally: your key, no limits.
    public_site: bool = False
    # What the owner's key pays for on the public site, per day (UTC); questions are on the examples only.
    free_questions_per_day: int = Field(5, ge=0)  # per visitor without a key
    daily_question_cap: int = Field(100, ge=0)  # all visitors together
    daily_extras_cap: int = Field(200, ge=0)  # summaries, tours and blast radius reasons, all visitors together
    # Behind a proxy, the header it puts the visitor's IP in. Only set one the proxy overwrites: visitors can send any header.
    client_ip_header: str | None = None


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
