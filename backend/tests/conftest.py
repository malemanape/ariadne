import os

# Dummy required settings so `app` imports without a real .env.
for key, value in {
    "LLM_PROVIDER": "ollama",
    "LLM_MODEL": "test-model",
    "SUPABASE_URL": "http://localhost",
    "SUPABASE_KEY": "test-key",
}.items():
    os.environ.setdefault(key, value)
