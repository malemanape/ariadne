import pytest

from app.config import load_settings


def test_missing_and_invalid_settings_fail_clearly(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.setenv("LLM_PROVIDER", "openai")
    with pytest.raises(SystemExit) as exc:
        load_settings(_env_file=None)
    msg = str(exc.value)
    assert "missing SUPABASE_URL" in msg
    assert "invalid LLM_PROVIDER" in msg


def test_empty_values_fall_back_to_defaults(monkeypatch):
    monkeypatch.setenv("EMBEDDING_BATCH_SIZE", "")
    monkeypatch.setenv("EMBEDDING_BATCH_DELAY", "")
    s = load_settings(_env_file=None)
    assert s.embedding_batch_size == 100 and s.embedding_batch_delay == 0


@pytest.mark.parametrize("origin", ["*", "https://*.vercel.app", "ariadne.vercel.app", "https://ariadne.vercel.app/"])
def test_frontend_origin_must_be_one_exact_origin(monkeypatch, origin):
    monkeypatch.setenv("FRONTEND_ORIGIN", origin)
    with pytest.raises(SystemExit, match="invalid FRONTEND_ORIGIN"):
        load_settings(_env_file=None)


def test_batch_size_over_gemini_max_is_rejected(monkeypatch):
    monkeypatch.setenv("EMBEDDING_BATCH_SIZE", "101")
    with pytest.raises(SystemExit, match="invalid EMBEDDING_BATCH_SIZE"):
        load_settings(_env_file=None)
