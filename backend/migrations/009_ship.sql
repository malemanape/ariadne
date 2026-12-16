-- Getting ready to deploy (docs/ship.md). Run in Supabase -> SQL Editor, after 008_inherits.sql. Safe to run again.

-- Live indexing progress, so it outlives the process: {"stage": "embedding", "done": 20, "total": 80, "files": 12}.
alter table repos add column if not exists progress jsonb;

-- The Start screen's example repos: free to ask about without a key, never cleaned up.
alter table repos add column if not exists is_example boolean not null default false;
-- Other repos not opened in 30 days are deleted. Existing ones count as opened today.
alter table repos add column if not exists opened_at timestamptz not null default now();
-- Deleting a repo looks up each node's incoming edges; without this it reads the whole table per node.
create index if not exists edges_target_id_idx on edges (target_id);

-- Answers, tours and hotspots, so a repeated question costs nothing and survives a restart.
create table if not exists repo_cache (
  repo_id uuid not null references repos (id) on delete cascade,
  key text not null,
  value jsonb not null,
  primary key (repo_id, key)
);
alter table repo_cache enable row level security;

-- What the owner's key paid for, per UTC day. visitor: a keyed hash of the IP that changes daily, or '' for the whole site.
create table if not exists daily_usage (
  day date not null default (now() at time zone 'utc')::date,
  bucket text not null,
  visitor text not null default '',
  used int not null,
  primary key (day, bucket, visitor)
);
alter table daily_usage enable row level security;

-- Take one from today's allowance: true, or false once p_limit is reached. One statement, so two requests can't both
-- take the last one.
create or replace function take_quota(p_bucket text, p_visitor text, p_limit int) returns boolean
language sql
as $$
  with taken as (
    insert into daily_usage as d (bucket, visitor, used)
    select p_bucket, p_visitor, 1 where p_limit > 0
    on conflict (day, bucket, visitor) do update set used = d.used + 1 where d.used < p_limit
    returning 1
  )
  select exists (select 1 from taken);
$$;

notify pgrst, 'reload schema';
