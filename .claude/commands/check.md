---
description: Run every backend and frontend check and report pass or fail
---
Run each check below in order. Don't fix anything unless asked; just report.

1. `cd backend && uv run pytest -q`
2. `cd backend && uv run ruff check`
3. `cd frontend && npm run lint`
4. `cd frontend && npm test`
5. `cd frontend && npm run build`

Reply with a short table: check, pass or fail, and for each failure its first error line.
