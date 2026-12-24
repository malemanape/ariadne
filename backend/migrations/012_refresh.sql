-- 10.2 Refresh: re-index only what changed. Run in Supabase -> SQL Editor, after 011_exact_search.sql. Safe to run again.
-- No re-index needed. Without it everything else still works; the app just doesn't offer Refresh.

-- The commit a city was built from. Empty for older cities: their first refresh compares every file.
alter table repos add column if not exists commit_sha text;

-- The last step of a refresh, all or nothing. The nodes of new and changed files wait under a repo row of their own
-- (p_staging_id, null if there are none), where nobody sees them. This moves them into the city, drops the nodes of
-- changed and deleted files, and replaces every edge.
create or replace function public.finish_refresh(
  p_repo_id uuid, p_staging_id uuid, p_commit text, p_drop uuid[], p_edges jsonb
) returns void
language sql
set search_path = public, extensions
as $$
  -- Answers and tours point at nodes, so they go when any node did. Hotspots count commits, so they always go.
  delete from repo_cache where repo_id = p_repo_id
    and (key = 'hotspots' or cardinality(p_drop) > 0 or exists (select 1 from nodes where repo_id = p_staging_id));
  delete from edges where repo_id = p_repo_id;
  delete from nodes where repo_id = p_repo_id and id = any(p_drop);
  update nodes set repo_id = p_repo_id where repo_id = p_staging_id;
  insert into edges (repo_id, source_id, target_id, kind)
    select p_repo_id, e.source_id, e.target_id, e.kind
    from jsonb_to_recordset(p_edges) as e(source_id uuid, target_id uuid, kind text);
  update repos set commit_sha = p_commit where id = p_repo_id;
$$;

-- Only the backend may call it.
revoke execute on function public.finish_refresh(uuid, uuid, text, uuid[], jsonb) from public, anon, authenticated;
grant execute on function public.finish_refresh(uuid, uuid, text, uuid[], jsonb) to service_role;

notify pgrst, 'reload schema';
