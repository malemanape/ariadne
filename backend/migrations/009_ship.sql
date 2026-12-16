-- Getting ready to deploy (docs/ship.md). Run in Supabase -> SQL Editor, after 008_inherits.sql. Safe to run again.

-- Live indexing progress, so it outlives the process: {"stage": "embedding", "done": 20, "total": 80, "files": 12}.
alter table repos add column if not exists progress jsonb;

-- The Start screen's example repos: free to ask about without a key.
alter table repos add column if not exists is_example boolean not null default false;

notify pgrst, 'reload schema';
