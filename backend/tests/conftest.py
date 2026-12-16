import os

# Dummy required settings so `app` imports without a real .env.
for key, value in {
    "LLM_PROVIDER": "ollama",
    "LLM_MODEL": "test-model",
    "SUPABASE_URL": "http://localhost",
    "SUPABASE_KEY": "test-key",
    "FRONTEND_ORIGIN": "https://ariadne.test",
}.items():
    os.environ.setdefault(key, value)

from app.config import Settings, settings

# Ignore the developer's real .env so local runs match CI (which has none).
# Done in place because app modules already hold a reference to `settings`.
_clean = Settings(_env_file=None)
for _name in Settings.model_fields:
    setattr(settings, _name, getattr(_clean, _name))
