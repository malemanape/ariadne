-- Run once in Supabase -> SQL Editor, after 003_node_summaries.sql.
-- Task 5.5: web routes as `route` nodes (e.g. "GET /users") linked to their handler function by `handles` edges.
-- Repos indexed before this have no routes: delete their `repos` row and index them again.
-- Without this migration indexing still works; routes are just skipped.

alter table nodes drop constraint nodes_kind_check;
alter table nodes add constraint nodes_kind_check check (kind in ('file', 'class', 'function', 'route'));

alter table edges drop constraint edges_kind_check;
alter table edges add constraint edges_kind_check check (kind in ('contains', 'imports', 'calls', 'handles'));

notify pgrst, 'reload schema';
