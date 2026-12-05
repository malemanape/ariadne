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
